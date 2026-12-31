import { randomUUID } from 'node:crypto';
import { Body, Controller, Delete, Get, Header, HttpCode, Injectable, Logger, Module, type OnApplicationBootstrap, type OnModuleInit, Param, ParseUUIDPipe, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ApiConsumes, ApiTags, OmitType, PartialType } from '@nestjs/swagger';
import { type Actor, RequestContext } from '../../common/context/request-context';
import { RequirePermissions } from '../../common/decorators/access.decorators';
import { conflict, forbidden, invalid, notFound } from '../../common/errors';
import { contains, ListQueryDto, orderBy, paginate } from '../../common/pagination';
import { Choice, Day, Flag, Id, Text, Whole } from '../../common/validation/fields';
import { dayOrNull, isoDay, nameOf } from '../../common/values';
import { type Db, PrismaService } from '../../database/prisma.service';
import { DocumentClass, DocumentStatus, type Prisma } from '../../generated/prisma/client';
import { EventBus } from '../../infrastructure/events/event-bus';
import { JobRunner } from '../../infrastructure/jobs/job-runner';
import { FileStore } from '../../infrastructure/storage/file-store';
import { FileInPieces } from '../../infrastructure/uploads/upload-pieces';
import { ApprovalsService } from '../approvals/approvals.service';
import { AuditService } from '../audit-logs/audit.service';
import { employeesWithin } from '../employees/employee-scope';
import { inspectFile, MAX_DOCUMENT, type Upload, VIEWABLE } from '../files/file-kinds';
import { fileOf } from '../files/files.module';
import { NotificationsService } from '../notifications/notifications.service';
import { chooseFromList } from '../organisation/structure';

export class FolderDto {
  @Text({ max: 80 }) name: string;
  @Id({ optional: true }) parentId?: string | null;
  @Id({ optional: true, description: 'Limits the folder to one department.' }) departmentId?: string | null;
}
export class RenameFolderDto {
  @Text({ max: 80 }) name: string;
}
export class DocumentQueryDto extends ListQueryDto {
  @Id({ optional: true }) folderId?: string | null;
  @Id({ optional: true, description: 'One employee’s folder.' }) employeeId?: string | null;
  @Choice(DocumentStatus, { optional: true }) status?: DocumentStatus | null;
  @Choice(DocumentClass, { optional: true }) classification?: DocumentClass | null;
  @Flag({ optional: true, description: 'Only those that expire within 60 days.' }) expiring?: boolean;
}
export class AddDocumentDto {
  @Id({ optional: true }) folderId?: string | null;
  @Id({ optional: true, description: 'Puts it in this employee’s folder.' }) employeeId?: string | null;
  @Text({ max: 150 }) title: string;
  @Text({ optional: true, max: 60 }) category?: string | null;
  @Choice(DocumentClass) classification: DocumentClass;
  @Day({ optional: true }) expiresOn?: string | null;
}
export class EditDocumentDto extends PartialType(OmitType(AddDocumentDto, ['employeeId'])) {}
export class VersionDto {
  @Text({ optional: true, max: 300 }) note?: string | null;
}
export class OpenQueryDto {
  @Whole({ min: 1, max: 10_000, optional: true }) version?: number | null;
  @Flag({ optional: true }) view?: boolean;
}
export class ShareDto {
  @Id({ optional: true }) userId?: string | null;
  @Id({ optional: true }) departmentId?: string | null;
}

const NOBODY = '00000000-0000-0000-0000-000000000000';
const VIEW = { folder: { include: { employee: { select: { id: true, userId: true, firstName: true, lastName: true } } } }, versions: { orderBy: { number: 'desc' } } } satisfies Prisma.DocumentInclude;
type Row = Prisma.DocumentGetPayload<{ include: typeof VIEW }>;
const LEVEL: Record<DocumentClass, string> = { PUBLIC: 'Public', INTERNAL: 'Internal', CONFIDENTIAL: 'Confidential', RESTRICTED: 'Restricted' };

/**
 * Who can open what:
 * - Public and internal: everyone, unless the folder belongs to one department or one employee.
 * - Confidential: its owner, people it was shared with, its own department's folder, and document managers.
 * - Restricted: its owner, people it was shared with, and those allowed to open every restricted document.
 */
@Injectable()
export class DocumentsService implements OnModuleInit, OnApplicationBootstrap {
  private readonly log = new Logger('Documents');
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FileStore,
    private readonly approvals: ApprovalsService,
    private readonly notifications: NotificationsService,
    private readonly events: EventBus,
    private readonly jobs: JobRunner,
  ) {}

  onModuleInit() {
    this.approvals.on('DOCUMENT', async (tx, a) => void (await tx.document.update({ where: { id: a.subjectId }, data: { status: 'ACTIVE' } })), async (tx, a) => void (await tx.document.update({ where: { id: a.subjectId }, data: { status: 'REJECTED' } })));
    this.events.on('employee.added', 'make-document-folder', async ({ employeeId }, _e, tx) => void (await this.employeeFolder(tx, employeeId)));
  }
  onApplicationBootstrap() {
    this.jobs.every('document-expiry', 6 * 3_600_000, () => this.remind());
  }

  static folders(actor: Actor): Prisma.FolderWhereInput {
    if (actor.permissions.has('documents.manage')) return { organisationId: actor.organisationId };
    return { organisationId: actor.organisationId, OR: [{ departmentId: null, employeeId: null }, { departmentId: actor.departmentId ?? NOBODY }, { employee: { userId: actor.userId } }] };
  }
  static seen(actor: Actor): Prisma.DocumentWhereInput {
    const has = (k: Parameters<typeof actor.permissions.has>[0]) => actor.permissions.has(k);
    const live = { in: ['ACTIVE', 'ARCHIVED'] satisfies DocumentStatus[] };
    return {
      organisationId: actor.organisationId,
      OR: [
        { ownerId: actor.userId },
        { status: live, shares: { some: { OR: [{ userId: actor.userId }, { departmentId: actor.departmentId ?? NOBODY }] } } },
        { status: live, classification: { in: ['PUBLIC', 'INTERNAL'] }, folder: DocumentsService.folders(actor) },
        { status: live, classification: 'CONFIDENTIAL', folder: { OR: [{ departmentId: actor.departmentId ?? NOBODY }, { employee: { userId: actor.userId } }] } },
        ...(has('documents.manage') ? [{ classification: { not: 'RESTRICTED' as const } }] : []),
        ...(has('documents.restricted') ? [{ classification: 'RESTRICTED' as const }] : []),
      ],
    };
  }
  private mayEdit = (actor: Actor, d: { ownerId: string | null; classification: DocumentClass }) => d.ownerId === actor.userId || (actor.permissions.has('documents.manage') && (d.classification !== 'RESTRICTED' || actor.permissions.has('documents.restricted')));

  // ---- Folders

  /** Other people's folders are reached from their own page, so this list stays short. */
  async listFolders() {
    const actor = RequestContext.actor();
    const rows = await this.prisma.folder.findMany({ where: { AND: [DocumentsService.folders(actor), { OR: [{ employeeId: null }, { employee: { userId: actor.userId } }] }] }, include: { department: { select: { id: true, name: true } } }, orderBy: { name: 'asc' }, take: 2000 });
    const counts = await this.prisma.document.groupBy({ by: ['folderId'], where: { AND: [DocumentsService.seen(actor), { folderId: { in: rows.map((r) => r.id) }, status: 'ACTIVE' }] }, _count: true });
    return rows.map((f) => ({ id: f.id, parentId: f.parentId, name: f.employeeId ? 'My documents' : f.name, department: f.department, mine: !!f.employeeId, count: counts.find((c) => c.folderId === f.id)?._count ?? 0 }));
  }

  private async findFolder(id: string, db: Db = this.prisma) {
    const f = await db.folder.findFirst({ where: { AND: [{ id }, DocumentsService.folders(RequestContext.actor())] }, include: { employee: { select: { userId: true } } } });
    if (!f) throw notFound('folder');
    return f;
  }

  createFolder(dto: FolderDto) {
    const { organisationId } = RequestContext.actor();
    return this.prisma.$transaction(async (tx) => {
      const parent = dto.parentId ? await this.findFolder(dto.parentId, tx) : null;
      if (parent?.employeeId) throw invalid('Employee folders don’t have folders inside them.', { parentId: 'Choose another folder.' });
      // A folder inside a department's folder can never be open to more people than its parent.
      if (parent?.departmentId && dto.departmentId && dto.departmentId !== parent.departmentId) throw invalid('This has to belong to the same department as the folder it is in.', { departmentId: 'Choose the same department.' });
      if (dto.departmentId && !(await tx.department.count({ where: { id: dto.departmentId, organisationId, status: 'ACTIVE' } }))) throw chooseFromList('departmentId', 'department');
      const f = await tx.folder.create({ data: { organisationId, name: dto.name, parentId: parent?.id, departmentId: dto.departmentId ?? parent?.departmentId } });
      await this.audit.record(tx, { action: 'folder.created', targetType: 'folder', targetId: f.id, targetLabel: f.name, summary: `Added the folder ${f.name}` });
      return { id: f.id };
    });
  }

  async renameFolder(id: string, name: string) {
    await this.prisma.$transaction(async (tx) => {
      const f = await this.findFolder(id, tx);
      if (f.employeeId) throw conflict('Employee folders can’t be renamed.');
      await tx.folder.update({ where: { id }, data: { name } });
      await this.audit.record(tx, { action: 'folder.renamed', targetType: 'folder', targetId: id, targetLabel: name, summary: `Renamed the folder ${f.name} to ${name}` });
    });
  }

  async removeFolder(id: string) {
    await this.prisma.$transaction(async (tx) => {
      const f = await this.findFolder(id, tx);
      if (f.employeeId) throw conflict('Employee folders can’t be removed.');
      if ((await tx.document.count({ where: { folderId: id } })) || (await tx.folder.count({ where: { parentId: id } }))) throw conflict('Only an empty folder can be removed. Archived documents count too.');
      await tx.folder.delete({ where: { id } });
      await this.audit.record(tx, { action: 'folder.removed', targetType: 'folder', targetId: id, targetLabel: f.name, summary: `Removed the empty folder ${f.name}` });
    });
  }

  private async employeeFolder(tx: Db, employeeId: string) {
    const e = await tx.employee.findUniqueOrThrow({ where: { id: employeeId } });
    return tx.folder.upsert({ where: { employeeId }, create: { organisationId: e.organisationId, employeeId, name: `${nameOf(e)} (${e.staffNumber})` }, update: {} });
  }

  // ---- Documents

  async list(q: DocumentQueryDto) {
    const actor = RequestContext.actor();
    const soon = new Date(Date.now() + 60 * 86_400_000);
    const where: Prisma.DocumentWhereInput = {
      AND: [
        DocumentsService.seen(actor), { folderId: q.folderId ?? undefined, classification: q.classification ?? undefined, status: q.status ?? { not: 'ARCHIVED' } },
        q.employeeId ? { folder: { employee: { AND: [{ id: q.employeeId }, employeesWithin(actor, 'employees.view')] } } } : {},
        q.expiring ? { status: 'ACTIVE', expiresOn: { lte: soon } } : {}, q.search ? { OR: [{ title: contains(q.search) }, { category: contains(q.search) }] } : {},
      ],
    };
    const page = await paginate(q, (p) => this.prisma.document.findMany({ where, include: VIEW, orderBy: orderBy<Prisma.DocumentOrderByWithRelationInput>(q.sort, { title: (d) => ({ title: d }), createdAt: (d) => ({ createdAt: d }), expiresOn: (d) => ({ expiresOn: { sort: d as 'asc', nulls: 'last' } }) }, 'title:asc'), ...p }), () => this.prisma.document.count({ where }));
    return { ...page, data: page.data.map(this.view) };
  }

  private view = (d: Row) => ({
    id: d.id, title: d.title, category: d.category, classification: d.classification, status: d.status, expiresOn: isoDay(d.expiresOn), ownerName: d.ownerName, createdAt: d.createdAt, folder: { id: d.folder.id, name: d.folder.name, employeeId: d.folder.employeeId },
    version: d.versions[0].number, fileName: d.versions[0].name, type: d.versions[0].type, size: d.versions[0].size, viewable: VIEWABLE.has(d.versions[0].type), changedAt: d.versions[0].createdAt,
  });

  private async find(id: string, db: Db = this.prisma): Promise<Row> {
    const actor = RequestContext.actor();
    const d = (await db.document.findFirst({ where: { AND: [{ id }, DocumentsService.seen(actor)] }, include: VIEW })) ?? ((await this.approvals.involves(id, db)) ? await db.document.findFirst({ where: { id, organisationId: actor.organisationId }, include: VIEW }) : null);
    if (!d) throw notFound('document');
    return d;
  }

  async get(id: string) {
    const actor = RequestContext.actor();
    const d = await this.find(id);
    const canEdit = this.mayEdit(actor, d);
    const [shares, opened] = canEdit
      ? await Promise.all([this.prisma.documentShare.findMany({ where: { documentId: id }, include: { user: { select: { id: true, firstName: true, lastName: true } }, department: { select: { id: true, name: true } } } }), this.prisma.documentOpen.findMany({ where: { documentId: id }, orderBy: { createdAt: 'desc' }, take: 100 })])
      : [[], []];
    return {
      ...this.view(d), canEdit, approvals: await this.approvals.trail(id), versions: d.versions.map((v) => ({ number: v.number, name: v.name, size: v.size, note: v.note, byName: v.byName, createdAt: v.createdAt, viewable: VIEWABLE.has(v.type) })),
      shares: shares.map((s) => ({ id: s.id, name: s.user ? nameOf(s.user) : `Everyone in ${s.department?.name}`, byName: s.byName })), opened: opened.map((o) => ({ id: o.id, version: o.version, byName: o.byName, createdAt: o.createdAt })),
    };
  }

  async add(dto: AddDocumentDto, upload: Upload | undefined) {
    const actor = RequestContext.actor();
    const f = inspectFile(upload, { compressed: true, max: MAX_DOCUMENT });
    const manage = actor.permissions.has('documents.manage');
    let folderId = dto.folderId;
    if (dto.employeeId) {
      const e = await this.prisma.employee.findFirst({ where: { AND: [{ id: dto.employeeId }, employeesWithin(actor, 'employees.view')] } });
      if (!e || (!manage && e.userId !== actor.userId)) throw forbidden('You can’t add to that person’s documents.');
      folderId = (await this.employeeFolder(this.prisma, e.id)).id;
    }
    if (!folderId) throw invalid('Choose a folder.', { folderId: 'Choose a folder.' });
    const folder = await this.findFolder(folderId);
    // Anyone may offer a document for the whole company, but a second person checks it before everybody sees it.
    const check = !manage && !folder.departmentId && !folder.employeeId;
    const key = `documents/${randomUUID()}.${f.ending}`;
    await this.files.put(key, f.body, f.type);
    return this.prisma.$transaction(async (tx) => {
      const { employeeId: _, ...rest } = dto;
      const d = await tx.document.create({ data: { ...rest, folderId: folder.id, expiresOn: dayOrNull(dto.expiresOn), organisationId: actor.organisationId, ownerId: actor.userId, ownerName: actor.name, status: check ? 'WAITING' : 'ACTIVE', versions: { create: { number: 1, name: f.name, type: f.type, size: f.size, key, byName: actor.name } } } });
      if (check) await this.approvals.start(tx, { kind: 'DOCUMENT', subjectId: d.id, title: `Document: ${d.title}`, detail: `${folder.name}, ${LEVEL[d.classification].toLowerCase()}`, link: `/documents/${d.id}`, departmentId: actor.departmentId });
      await this.audit.record(tx, { action: 'document.added', targetType: 'document', targetId: d.id, targetLabel: d.title, summary: `Added the document ${d.title} to ${folder.name}` });
      if (folder.employee?.userId && folder.employee.userId !== actor.userId && d.classification !== 'RESTRICTED') await this.notifications.notify(tx, [folder.employee.userId], { category: 'documents', title: 'A document was added to your file', body: d.title, link: `/documents/${d.id}`, dedupeKey: `${d.id}:added` });
      return { id: d.id, status: d.status };
    });
  }

  private async edit<T>(id: string, work: (tx: Db, d: Row) => Promise<T>) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM documents WHERE id = ${id}::uuid FOR UPDATE`;
      const d = await this.find(id, tx);
      if (!this.mayEdit(RequestContext.actor(), d)) throw forbidden('Only the owner or a document manager can change this.');
      return work(tx, d);
    });
  }

  async update(id: string, dto: EditDocumentDto) {
    await this.edit(id, async (tx, d) => {
      const actor = RequestContext.actor();
      if (dto.folderId && dto.folderId !== d.folderId) {
        const to = await this.findFolder(dto.folderId, tx);
        if (d.folder.employeeId || to.employeeId) throw conflict('Employee documents stay in that person’s folder.');
        if (!actor.permissions.has('documents.manage')) throw forbidden('Only a document manager can move documents.');
      }
      // Opening something up needs the same trust as publishing it.
      const order = ['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED'];
      if (dto.classification && order.indexOf(dto.classification) < order.indexOf(d.classification) && !actor.permissions.has('documents.manage')) throw forbidden('Only a document manager can open this to more people.');
      const row = await tx.document.update({ where: { id }, data: { ...dto, folderId: dto.folderId ?? undefined, expiresOn: dayOrNull(dto.expiresOn) }, include: VIEW });
      const say = (x: Row) => ({ Title: x.title, Category: x.category, Privacy: LEVEL[x.classification], Expires: isoDay(x.expiresOn), Folder: x.folder.name });
      const changes = this.audit.diff(say(d), say(row));
      if (changes.length) await this.audit.record(tx, { action: 'document.updated', targetType: 'document', targetId: id, targetLabel: row.title, summary: `Edited the document ${row.title}`, changes });
    });
  }

  async addVersion(id: string, dto: VersionDto, upload: Upload | undefined) {
    const f = inspectFile(upload, { compressed: true, max: MAX_DOCUMENT });
    // Checked before storing, so a refused upload leaves nothing behind.
    if (!this.mayEdit(RequestContext.actor(), await this.find(id))) throw forbidden('Only the owner or a document manager can change this.');
    const key = `documents/${randomUUID()}.${f.ending}`;
    await this.files.put(key, f.body, f.type);
    await this.edit(id, async (tx, d) => {
      if (d.status !== 'ACTIVE') throw conflict('New versions can only be added to a document in use.');
      const actor = RequestContext.actor();
      if (!actor.permissions.has('documents.manage') && !d.folder.departmentId && !d.folder.employeeId) throw forbidden('A document manager has to add new versions of company documents.');
      const number = d.versions[0].number + 1;
      await tx.documentVersion.create({ data: { documentId: id, number, name: f.name, type: f.type, size: f.size, key, note: dto.note, byName: actor.name } });
      await this.audit.record(tx, { action: 'document.new_version', targetType: 'document', targetId: id, targetLabel: d.title, summary: `Added version ${number} of ${d.title}` });
    });
  }

  async open(id: string, q: OpenQueryDto) {
    const actor = RequestContext.actor();
    const d = await this.find(id);
    const v = q.version ? d.versions.find((x) => x.number === q.version) : d.versions[0];
    const body = v && (await this.files.get(v.key));
    if (!v || !body) throw notFound('file');
    await this.prisma.$transaction(async (tx) => {
      await tx.documentOpen.create({ data: { documentId: id, version: v.number, userId: actor.userId, byName: actor.name } });
      if (d.classification === 'CONFIDENTIAL' || d.classification === 'RESTRICTED') await this.audit.record(tx, { action: 'document.opened', targetType: 'document', targetId: id, targetLabel: d.title, summary: `Opened the ${LEVEL[d.classification].toLowerCase()} document ${d.title}` });
    });
    return fileOf(body, v, !!q.view);
  }

  async share(id: string, dto: ShareDto) {
    if (!!dto.userId === !!dto.departmentId) throw invalid('Choose one person or one department.', { userId: 'Choose one.' });
    await this.edit(id, async (tx, d) => {
      const actor = RequestContext.actor();
      const u = dto.userId ? await tx.user.findFirst({ where: { id: dto.userId, organisationId: actor.organisationId, status: 'ACTIVE' } }) : null;
      const dep = dto.departmentId ? await tx.department.findFirst({ where: { id: dto.departmentId, organisationId: actor.organisationId, status: 'ACTIVE' } }) : null;
      if (!u && !dep) throw chooseFromList(dto.userId ? 'userId' : 'departmentId', dto.userId ? 'person' : 'department');
      if (await tx.documentShare.count({ where: { documentId: id, userId: u?.id ?? null, departmentId: dep?.id ?? null } })) throw conflict('Already shared with them.');
      const s = await tx.documentShare.create({ data: { documentId: id, userId: u?.id, departmentId: dep?.id, byName: actor.name } });
      await this.audit.record(tx, { action: 'document.shared', targetType: 'document', targetId: id, targetLabel: d.title, summary: `Shared ${d.title} with ${u ? nameOf(u) : `everyone in ${dep!.name}`}` });
      if (u) await this.notifications.notify(tx, [u.id], { category: 'documents', title: `${actor.name} shared a document with you`, body: d.title, link: `/documents/${id}`, dedupeKey: `${s.id}:shared` });
    });
  }

  async unshare(id: string, shareId: string) {
    await this.edit(id, async (tx, d) => {
      const { count } = await tx.documentShare.deleteMany({ where: { id: shareId, documentId: id } });
      if (!count) throw notFound('share');
      await this.audit.record(tx, { action: 'document.unshared', targetType: 'document', targetId: id, targetLabel: d.title, summary: `Stopped sharing ${d.title} with someone` });
    });
  }

  async setArchived(id: string, archived: boolean) {
    await this.edit(id, async (tx, d) => {
      if (d.status === 'WAITING') await this.approvals.cancel(tx, id);
      if (!archived && d.status !== 'ARCHIVED') throw conflict('This document isn’t archived.');
      if (!archived && !RequestContext.actor().permissions.has('documents.manage')) throw forbidden('Ask a document manager to bring it back.');
      await tx.document.update({ where: { id }, data: { status: archived ? 'ARCHIVED' : 'ACTIVE' } });
      await this.audit.record(tx, { action: archived ? 'document.archived' : 'document.restored', targetType: 'document', targetId: id, targetLabel: d.title, summary: `${archived ? 'Archived' : 'Restored'} the document ${d.title}` });
    });
  }

  /** Tells the owner a month before a document runs out. Changing the date starts it again. */
  async remind(now = new Date()) {
    const due = await this.prisma.document.findMany({ where: { status: 'ACTIVE', expiresOn: { lte: new Date(now.getTime() + 30 * 86_400_000) }, ownerId: { not: null } }, take: 1000 });
    for (const d of due.filter((x) => x.remindedFor?.getTime() !== x.expiresOn!.getTime())) {
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.document.updateMany({ where: { id: d.id, expiresOn: d.expiresOn, remindedFor: d.remindedFor }, data: { remindedFor: d.expiresOn } });
        const past = d.expiresOn! < now;
        if (count) await this.notifications.notify(tx, [d.ownerId!], { category: 'documents', title: past ? `${d.title} has expired` : `${d.title} expires soon`, body: `${past ? 'It ran out' : 'It runs out'} on ${isoDay(d.expiresOn)}.`, link: `/documents/${d.id}`, dedupeKey: `${d.id}:${isoDay(d.expiresOn)}` });
      }).catch((e: Error) => this.log.warn(e.message));
    }
  }
}

const Upload_ = () => UseInterceptors(FileInPieces('file', { limits: { fileSize: MAX_DOCUMENT, files: 1, fields: 10 } }));

@ApiTags('Folders')
@Controller('folders')
export class FoldersController {
  constructor(private readonly documents: DocumentsService) {}

  @Get()
  @RequirePermissions('documents.view')
  list() {
    return this.documents.listFolders();
  }
  @Post()
  @RequirePermissions('documents.manage')
  create(@Body() dto: FolderDto) {
    return this.documents.createFolder(dto);
  }
  @Patch(':id')
  @HttpCode(204)
  @RequirePermissions('documents.manage')
  rename(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RenameFolderDto) {
    return this.documents.renameFolder(id, dto.name);
  }
  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('documents.manage')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.documents.removeFolder(id);
  }
}

@ApiTags('Documents')
@Controller('documents')
@RequirePermissions('documents.view')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get()
  list(@Query() q: DocumentQueryDto) {
    return this.documents.list(q);
  }
  @Post()
  @RequirePermissions('documents.add')
  @ApiConsumes('multipart/form-data')
  @Upload_()
  add(@Body() dto: AddDocumentDto, @UploadedFile() file: Upload | undefined) {
    return this.documents.add(dto, file);
  }
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.documents.get(id);
  }
  @Patch(':id')
  @HttpCode(204)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EditDocumentDto) {
    return this.documents.update(id, dto);
  }
  @Get(':id/file')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  open(@Param('id', ParseUUIDPipe) id: string, @Query() q: OpenQueryDto) {
    return this.documents.open(id, q);
  }
  @Post(':id/versions')
  @HttpCode(204)
  @ApiConsumes('multipart/form-data')
  @Upload_()
  version(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VersionDto, @UploadedFile() file: Upload | undefined) {
    return this.documents.addVersion(id, dto, file);
  }
  @Post(':id/shares')
  @HttpCode(204)
  share(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ShareDto) {
    return this.documents.share(id, dto);
  }
  @Delete(':id/shares/:shareId')
  @HttpCode(204)
  unshare(@Param('id', ParseUUIDPipe) id: string, @Param('shareId', ParseUUIDPipe) shareId: string) {
    return this.documents.unshare(id, shareId);
  }
  @Post(':id/archive')
  @HttpCode(204)
  archive(@Param('id', ParseUUIDPipe) id: string) {
    return this.documents.setArchived(id, true);
  }
  @Post(':id/restore')
  @HttpCode(204)
  restore(@Param('id', ParseUUIDPipe) id: string) {
    return this.documents.setArchived(id, false);
  }
}

@Module({ controllers: [FoldersController, DocumentsController], providers: [DocumentsService] })
export class DocumentsModule {}
