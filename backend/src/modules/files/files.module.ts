import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { Body, Controller, Delete, Get, Global, Header, HttpCode, Injectable, Logger, Module, Param, ParseUUIDPipe, Post, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { type Actor, RequestContext } from '../../common/context/request-context';
import { AnyUser } from '../../common/decorators/access.decorators';
import { forbidden, invalid, notFound } from '../../common/errors';
import { Id, Text } from '../../common/validation/fields';
import { PrismaService } from '../../database/prisma.service';
import { FileStore } from '../../infrastructure/storage/file-store';
import { FileInPieces } from '../../infrastructure/uploads/upload-pieces';
import { AuditService } from '../audit-logs/audit.service';
import { inspectFile, MAX_FILE, type Upload, VIEWABLE } from './file-kinds';

/** What a module says about one of its records: may this person open its files, may they change them, and what is it called. */
export interface FileAccess { change: boolean; label: string }
/** Null means they can't see the record at all. */
type Rule = (actor: Actor, id: string) => Promise<FileAccess | null>;

export class SubjectDto {
  @Text({ max: 30 }) subject: string;
  @Id() subjectId: string;
}
export class AddFileDto extends SubjectDto {
  @Text({ optional: true, max: 60 }) label?: string | null;
}

/** Vercel only passes on a larger answer that is sent bit by bit, so its size isn't given first. */
const SENT_WHOLE = 4 * 1024 * 1024;
function* slices(b: Buffer) {
  for (let i = 0; i < b.length; i += 65_536) yield b.subarray(i, i + 65_536);
}

export const fileOf = (body: Buffer, f: { name: string; type: string }, inline = false) =>
  new StreamableFile(Readable.from(slices(body)), { type: f.type, length: body.length > SENT_WHOLE ? undefined : body.length, disposition: `${inline && VIEWABLE.has(f.type) ? 'inline' : 'attachment'}; filename="${f.name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(f.name)}` });

/** Files attached to other records. Each module registers who may open its own. */
@Injectable()
export class Attachments {
  private readonly log = new Logger('Files');
  private readonly rules = new Map<string, Rule>();
  constructor(private readonly prisma: PrismaService, private readonly files: FileStore, private readonly audit: AuditService) {}

  register(subject: string, rule: Rule) {
    this.rules.set(subject, rule);
  }

  private async access(subject: string, id: string) {
    const rule = this.rules.get(subject);
    if (!rule) throw invalid('Files can’t be added to that.');
    const access = await rule(RequestContext.actor(), id);
    if (!access) throw notFound('file');
    return access;
  }

  async list(subject: string, subjectId: string) {
    const { change } = await this.access(subject, subjectId);
    const rows = await this.prisma.attachment.findMany({ where: { subject, subjectId, organisationId: RequestContext.actor().organisationId }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, label: true, type: true, size: true, byName: true, createdAt: true } });
    return { canChange: change, files: rows.map((r) => ({ ...r, viewable: VIEWABLE.has(r.type) })) };
  }

  async add(dto: AddFileDto, upload: Upload | undefined) {
    const { change, label } = await this.access(dto.subject, dto.subjectId);
    if (!change) throw forbidden('You can’t add files here.');
    const f = inspectFile(upload);
    const actor = RequestContext.actor();
    if ((await this.prisma.attachment.count({ where: { subject: dto.subject, subjectId: dto.subjectId } })) >= 30) throw invalid('There are already 30 files here.', { file: 'Remove one first.' });
    const key = `attachments/${dto.subject}/${dto.subjectId}/${randomUUID()}.${f.ending}`;
    await this.files.put(key, f.body, f.type);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.attachment.create({ data: { ...dto, organisationId: actor.organisationId, name: f.name, type: f.type, size: f.size, key, byId: actor.userId, byName: actor.name }, select: { id: true } });
      await this.audit.record(tx, { action: 'file.added', targetType: dto.subject, targetId: dto.subjectId, targetLabel: label, summary: `Added the file ${f.name} to ${label}` });
      return row;
    });
  }

  private async one(id: string) {
    const row = await this.prisma.attachment.findFirst({ where: { id, organisationId: RequestContext.actor().organisationId } });
    if (!row) throw notFound('file');
    return { row, access: await this.access(row.subject, row.subjectId) };
  }

  async open(id: string, inline: boolean) {
    const { row } = await this.one(id);
    const body = await this.files.get(row.key);
    if (!body) throw notFound('file');
    return fileOf(body, row, inline);
  }

  async remove(id: string) {
    const { row, access } = await this.one(id);
    if (!access.change) throw forbidden('You can’t remove files here.');
    await this.prisma.$transaction(async (tx) => {
      await tx.attachment.delete({ where: { id } });
      await this.audit.record(tx, { action: 'file.removed', targetType: row.subject, targetId: row.subjectId, targetLabel: access.label, summary: `Removed the file ${row.name} from ${access.label}` });
    });
    await this.files.remove(row.key).catch((e: Error) => this.log.warn(`A removed file is still in storage: ${e.message}`));
  }
}

@ApiTags('Files')
@Controller('files')
@AnyUser()
export class FilesController {
  constructor(private readonly attachments: Attachments) {}

  @Get()
  list(@Query() q: SubjectDto) {
    return this.attachments.list(q.subject, q.subjectId);
  }

  @Post()
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInPieces('file', { limits: { fileSize: MAX_FILE, files: 1, fields: 5 } }))
  add(@Body() dto: AddFileDto, @UploadedFile() file: Upload | undefined) {
    return this.attachments.add(dto, file);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  open(@Param('id', ParseUUIDPipe) id: string, @Query('view') view?: string) {
    return this.attachments.open(id, view === 'true');
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.attachments.remove(id);
  }
}

@Global()
@Module({ controllers: [FilesController], providers: [Attachments], exports: [Attachments] })
export class FilesModule {}
