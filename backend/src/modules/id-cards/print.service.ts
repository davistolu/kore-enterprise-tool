import { createHash } from 'node:crypto';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { type EventData, MAX_PRINT_BYTES } from '@kore/contracts';
import { RequestContext } from '../../common/context/request-context';
import { conflict, invalid, notFound } from '../../common/errors';
import { contains, paginate } from '../../common/pagination';
import { type Db, PrismaService } from '../../database/prisma.service';
import type { Prisma, PrintStatus } from '../../generated/prisma/client';
import { EventBus } from '../../infrastructure/events/event-bus';
import { FileStore } from '../../infrastructure/storage/file-store';
import { AuditService } from '../audit-logs/audit.service';
import { employeesWithin } from '../employees/employee-scope';
import { NotificationsService } from '../notifications/notifications.service';
import { OfficeFeed } from '../offices/office-feed';
import { type EventContext, OfficeInbox, SyncProblem } from '../offices/office-inbox';
import { printFile } from '../offices/print-files';
import type { Side } from './card-art';
import type { PrintDto, PrintQueryDto } from './id-cards.dto';
import { IdCardsService } from './id-cards.service';

const SIDES: Side[] = ['FRONT', 'BACK'];
const DONE: PrintStatus[] = ['COMPLETED', 'FAILED', 'CANCELLED'];
const INCLUDE = { idCard: { select: { id: true, name: true, staffNumber: true, employeeId: true, status: true } }, device: { select: { id: true, name: true, state: true, server: { select: { id: true, name: true, branch: { select: { id: true, name: true } } } } } } } satisfies Prisma.PrintJobInclude;

/** The queue of cards to print. The office server does the printing; this holds the pictures until it has them. */
@Injectable()
export class PrintService implements OnModuleInit {
  private readonly log = new Logger('Printing');
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventBus,
    private readonly files: FileStore,
    private readonly inbox: OfficeInbox,
    private readonly feed: OfficeFeed,
    private readonly cards: IdCardsService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    this.inbox.on('print.changed', (tx, d, ctx) => this.changed(tx, d, ctx));
  }

  private visible = (): Prisma.PrintJobWhereInput => ({ organisationId: RequestContext.actor().organisationId, idCard: { employee: employeesWithin(RequestContext.actor(), 'cards.view') } });

  list(q: PrintQueryDto) {
    const where: Prisma.PrintJobWhereInput = { AND: [this.visible(), { status: q.status ?? undefined, idCardId: q.idCardId ?? undefined }, q.search ? { idCard: { OR: [{ name: contains(q.search) }, { staffNumber: contains(q.search) }] } } : {}] };
    return paginate(q, (p) => this.prisma.printJob.findMany({ where, include: INCLUDE, omit: { sides: true, requestedById: true }, orderBy: { createdAt: 'desc' }, ...p }), () => this.prisma.printJob.count({ where }));
  }

  async printers() {
    const rows = await this.prisma.device.findMany({ where: { kind: 'PRINTER', enabled: true, server: { organisationId: RequestContext.actor().organisationId, status: 'ACTIVE' } }, include: { server: { include: { branch: true } } }, orderBy: { name: 'asc' } });
    return rows.map((r) => ({ id: r.id, name: r.name, branch: { id: r.server.branch.id, name: r.server.branch.name }, state: r.state, simulated: r.simulated }));
  }

  /** The pictures are drawn and stored first, so what prints is exactly what was on the screen when it was sent. */
  async print(idCardId: string, dto: PrintDto) {
    const actor = RequestContext.actor();
    const card = await this.cards.find(this.prisma, idCardId);
    if (card.status !== 'ACTIVE') throw conflict('This card was cancelled. Make a new one first.');
    const printer = (await this.printers()).find((p) => p.id === dto.deviceId);
    if (!printer) throw invalid('Choose a printer.', { deviceId: 'Choose a printer from the list.' });
    if (await this.prisma.printJob.count({ where: { idCardId, status: { in: ['PENDING', 'PROCESSING'] } } })) throw conflict('This card is already waiting to be printed.');
    const pictures = await Promise.all(SIDES.map(async (side) => ({ side, png: await this.cards.render(card, side) })));
    const tooLarge = pictures.find((p) => p.png.length > MAX_PRINT_BYTES);
    if (tooLarge) throw conflict('The finished card is too large to send to the printer. Use a smaller photo.');
    const job = await this.prisma.$transaction(async (tx) => {
      const row = await tx.printJob.create({ data: { organisationId: actor.organisationId, idCardId, deviceId: printer.id, copies: dto.copies, simulated: printer.simulated, requestedBy: actor.name, requestedById: actor.userId, sides: pictures.map((p) => ({ side: p.side, size: p.png.length, sha256: createHash('sha256').update(p.png).digest('hex') })) }, include: INCLUDE });
      await this.audit.record(tx, { action: 'id_card.print_requested', targetType: 'id_card', targetId: idCardId, targetLabel: card.name, summary: `Sent ${card.name}’s ID card to ${printer.name} at ${printer.branch.name}`, changes: this.audit.diff({}, { Copies: String(dto.copies) }) });
      // Stored before the job is saved for good: the office may ask for them the moment it is.
      for (const p of pictures) await this.files.put(printFile(row.id, p.side), p.png, 'image/png');
      await this.refresh(tx, actor.organisationId, row.id);
      return row;
    }, { timeout: 20_000 });
    return { id: job.id, status: job.status };
  }

  /** Only stops a card that hasn't started. If the office started it in the same moment, what it reports is what counts. */
  async cancel(id: string) {
    const job = await this.prisma.$transaction(async (tx) => {
      const found = await tx.printJob.findFirst({ where: { AND: [{ id }, this.visible()] }, include: INCLUDE });
      if (!found) throw notFound('print job');
      const { count } = await tx.printJob.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'CANCELLED', finishedAt: new Date(), detail: `Cancelled by ${RequestContext.actor().name}` } });
      if (!count) throw conflict(found.status === 'PROCESSING' ? 'It’s already printing, so it can’t be stopped from here.' : 'This one is already finished.');
      await this.audit.record(tx, { action: 'id_card.print_cancelled', targetType: 'id_card', targetId: found.idCardId, targetLabel: found.idCard.name, summary: `Cancelled printing ${found.idCard.name}’s ID card` });
      await this.refresh(tx, found.organisationId, id);
      return found;
    });
    this.tidySoon(job.id);
  }

  async get(id: string) {
    const job = await this.prisma.printJob.findFirst({ where: { AND: [{ id }, this.visible()] }, include: INCLUDE, omit: { sides: true, requestedById: true } });
    if (!job) throw notFound('print job');
    return { ...job, offices: await this.feed.delivery(this.prisma, 'printJob', id) };
  }

  private async changed(tx: Db, d: EventData<'print.changed'>, { at, server }: EventContext) {
    const job = await tx.printJob.findFirst({ where: { id: d.jobId, device: { serverId: server.id } }, include: INCLUDE });
    if (!job) throw new SyncProblem('The office reported on a print job the cloud doesn’t have.');
    if (d.status === 'PROCESSING') {
      // The card is in the printer now, even if someone cancelled it here a moment ago.
      if (job.status === 'PENDING' || job.status === 'CANCELLED') await tx.printJob.update({ where: { id: job.id }, data: { status: 'PROCESSING', startedAt: at, finishedAt: null, detail: null } });
      return;
    }
    if (job.status === 'COMPLETED' || job.status === 'FAILED') return;
    await tx.printJob.update({ where: { id: job.id }, data: { status: d.status, detail: d.detail, simulated: d.simulated, finishedAt: at } });
    await this.refresh(tx, server.organisationId, job.id);
    if (d.status === 'FAILED' && job.requestedById) await this.notifications.notify(tx, [job.requestedById], { category: 'cards', title: `${job.idCard.name}’s ID card didn’t print`, body: d.detail ?? 'Check the printer, then try again.', link: '/id-cards/printing', dedupeKey: job.id });
    this.tidySoon(job.id);
  }

  private refresh = (tx: Db, organisationId: string, id: string) => this.events.publish(tx, 'office.refresh', organisationId, { kind: 'printJob', ids: [id] });

  /** A finished card's pictures show a face and a name, so they aren't kept. Checked again first, in case the change was undone. */
  private tidySoon(id: string) {
    setTimeout(() => {
      void (async () => {
        const job = await this.prisma.printJob.findUnique({ where: { id }, select: { status: true } });
        if (job && DONE.includes(job.status)) for (const side of SIDES) await this.files.remove(printFile(id, side));
      })().catch((e: Error) => this.log.warn(`Finished pictures could not be removed: ${e.message}`));
    }, 5_000).unref();
  }
}
