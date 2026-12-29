import { HttpStatus, Injectable } from '@nestjs/common';
import { CARD_SCAN_MS, type OfficeAnswer, officeAnswerSchema, type OfficeAsk } from '@kore/contracts';
import { RequestContext } from '../../common/context/request-context';
import { AppError, conflict, notFound } from '../../common/errors';
import { PrismaService } from '../../database/prisma.service';
import { employeesWithin } from '../employees/employee-scope';
import { OfficeAway, OfficeSessions } from '../offices/office-sessions';
import type { GiveCardDto, ScanCardDto } from './cards.dto';

const AWAY = 'The office server isn’t connected right now. Check that its computer is on and has internet, or give the card at the office’s own screens.';

/** Giving out a card from here, using a reader at the person's office. The office does the work and keeps the record. */
@Injectable()
export class CardScanService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: OfficeSessions,
  ) {}

  /** The readers at someone's office. Real ones come first, then those meant for registering cards. */
  async readers(employeeId: string) {
    const { branch, server } = await this.officeOf(employeeId);
    const devices = server ? await this.prisma.device.findMany({ where: { serverId: server.id, kind: 'READER', enabled: true }, orderBy: { name: 'asc' } }) : [];
    const rank = (d: { simulated: boolean; purpose: string }) => (d.simulated ? 2 : 0) + (d.purpose === 'REGISTRATION' ? 0 : 1);
    const connected = !!server && (await this.sessions.connected(server.id));
    return {
      branch: branch.name, server: server && { id: server.id, name: server.name, connected },
      readers: devices.sort((a, b) => rank(a) - rank(b)).map((d) => ({ id: d.key, name: d.name, simulated: d.simulated, ready: connected && d.state === 'READY' })),
    };
  }

  /** Answers once a card is held to the reader, or after a while without one. `left` is called if the person gives up. */
  async scan({ employeeId, reader }: ScanCardDto, onLeave: (stop: () => void) => void) {
    const serverId = await this.connected(employeeId);
    onLeave(() => void this.ask(serverId, 'card.scan-stop', { deviceKey: reader }).catch(() => undefined));
    const { read } = await this.ask(serverId, 'card.scan', { deviceKey: reader }, CARD_SCAN_MS + 10_000);
    return read;
  }

  async give({ employeeId, readId, replace }: GiveCardDto) {
    const serverId = await this.connected(employeeId);
    const { userId, name } = RequestContext.actor();
    const { cardId } = await this.ask(serverId, 'card.give', { employeeId, readId, replace: replace ?? false, by: { id: userId, name } });
    // The office sends the new card here within a moment. Waiting for it means the page shows it straight away.
    for (let i = 0; i < 25; i++) {
      if (await this.prisma.card.findUnique({ where: { id: cardId }, select: { id: true } })) return { id: cardId, saved: true };
      await new Promise((r) => setTimeout(r, 200));
    }
    return { id: cardId, saved: false };
  }

  private async officeOf(employeeId: string) {
    const actor = RequestContext.actor();
    const employee = await this.prisma.employee.findFirst({ where: { id: employeeId, AND: [employeesWithin(actor, 'cards.manage')] }, select: { branch: { select: { id: true, name: true } } } });
    if (!employee) throw notFound('employee');
    const servers = await this.prisma.officeServer.findMany({ where: { organisationId: actor.organisationId, branchId: employee.branch.id, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } });
    const up = servers.length > 1 ? await Promise.all(servers.map((s) => this.sessions.connected(s.id))) : [];
    return { branch: employee.branch, server: servers[up.indexOf(true)] ?? servers[0] ?? null };
  }

  private async connected(employeeId: string) {
    const { branch, server } = await this.officeOf(employeeId);
    if (!server) throw conflict(`${branch.name} has no office server yet, so there is no reader to use.`);
    return server.id;
  }

  private async ask(serverId: string, type: OfficeAsk, body: object, timeoutMs?: number) {
    let answer: OfficeAnswer;
    try {
      answer = officeAnswerSchema.parse(await this.sessions.ask(serverId, type, body, timeoutMs));
    } catch (e) {
      throw new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'office_away', e instanceof OfficeAway ? AWAY : 'The office server didn’t answer. It may have lost its connection or need an update. Try again in a moment.');
    }
    if (!answer.ok) throw new AppError(HttpStatus.CONFLICT, answer.code, answer.detail);
    return answer;
  }
}
