import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { OfficeHealth } from '@kore/contracts';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { JobRunner } from '../../infrastructure/jobs/job-runner';
import { NotificationsService } from '../notifications/notifications.service';

export interface OfficeAlert { key: string; text: string; since: string }

const MINUTE = 60_000;
/** Long enough that a restart or a short break in the internet bothers nobody. */
const QUIET_MS = 10 * MINUTE;
const DEVICE_MS = 5 * MINUTE;
const UNSENT_MS = 60 * MINUTE;
const DISK_FULL = 90;

type Watched = { lastSeenAt: Date | null; health: Prisma.JsonValue; devices: { id: string; name: string; state: string; stateAt: Date; purpose: string }[] };

/** Everything about an office that someone should look at now. When it can't be reached, that is the only thing worth saying. */
export function alertsOf(s: Watched, now: number): Omit<OfficeAlert, 'since'>[] {
  if (!s.lastSeenAt || now - s.lastSeenAt.getTime() > QUIET_MS) return [{ key: 'offline', text: 'can’t be reached' }];
  const h = s.health as unknown as OfficeHealth | null;
  const found: Omit<OfficeAlert, 'since'>[] = [];
  if (h && !h.bridgeOnline) found.push({ key: 'bridge', text: 'has its Device Bridge stopped, so cards and doors aren’t being read' });
  if ((h?.diskPercent ?? 0) >= DISK_FULL) found.push({ key: 'disk', text: `has a disk that is ${h!.diskPercent}% full` });
  if (h?.oldestWaitingAt && now - Date.parse(h.oldestWaitingAt) > UNSENT_MS) found.push({ key: 'unsent', text: 'has events it couldn’t send for over an hour' });
  // Without the bridge every device looks lost, and that has been said already.
  if (h?.bridgeOnline) for (const d of s.devices) if (d.purpose !== 'NONE' && (d.state === 'OFFLINE' || d.state === 'ERROR') && now - d.stateAt.getTime() > DEVICE_MS) found.push({ key: `device:${d.id}`, text: `has a problem with ${d.name}: ${d.state === 'OFFLINE' ? 'it isn’t connected' : 'it reported a fault'}` });
  return found;
}

/** Tells the people who look after offices when one needs them, once for each problem, and again when a lost office returns. */
@Injectable()
export class OfficeWatch implements OnModuleInit {
  private readonly log = new Logger('Offices');
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobRunner,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    this.jobs.every('offices.watch', MINUTE, () => this.look());
  }

  async look(now = Date.now()) {
    for (const { id } of await this.prisma.officeServer.findMany({ where: { status: 'ACTIVE' }, select: { id: true } }))
      await this.check(id, now).catch((e: Error) => this.log.error(`Office ${id} could not be checked: ${e.message}`));
  }

  private check(id: string, now: number) {
    return this.prisma.$transaction(async (tx) => {
      // One look at a time, so two servers running this can't both send the news.
      await tx.$queryRaw`SELECT 1 FROM office_servers WHERE id = ${id}::uuid FOR UPDATE`;
      const s = await tx.officeServer.findUniqueOrThrow({ where: { id }, include: { devices: { where: { enabled: true } } } });
      const before = s.alerts as unknown as OfficeAlert[];
      const since = new Date(now).toISOString();
      const after = alertsOf(s, now).map((a) => ({ ...a, since: before.find((b) => b.key === a.key)?.since ?? since }));
      const same = (l: OfficeAlert[]) => l.map((a) => `${a.key} ${a.text}`).join('\n');
      if (same(before) === same(after)) return;
      await tx.officeServer.update({ where: { id }, data: { alerts: after as unknown as Prisma.InputJsonValue } });

      const fresh = after.filter((a) => !before.some((b) => b.key === a.key));
      const back = before.find((b) => b.key === 'offline' && !after.some((a) => a.key === 'offline'));
      if (!fresh.length && !back) return;
      const people = (await tx.user.findMany({ where: { organisationId: s.organisationId, status: 'ACTIVE', roles: { some: { role: { permissions: { some: { permissionKey: 'offices.manage' } } } } } }, select: { id: true } })).map((u) => u.id);
      const tell = (title: string, body: string, key: string) => this.notifications.notify(tx, people, { category: 'offices', title, body, link: `/offices/${id}`, dedupeKey: `${id}:${key}` });
      if (back) await tell(`${s.name} is back`, `It couldn’t be reached for ${Math.max(1, Math.round((now - Date.parse(back.since)) / MINUTE))} minutes. Everything it recorded is being sent now.`, `back:${back.since}`);
      for (const a of fresh) await tell(`${s.name} ${a.text}`, a.key === 'offline' ? 'Attendance and doors carry on there. Check that the office computer is on and has internet.' : 'Open the office server to see more.', `${a.key}:${a.since}`);
    });
  }
}
