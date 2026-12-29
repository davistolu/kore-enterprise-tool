import { randomBytes, randomUUID } from 'node:crypto';
import { type BridgeEvent, CARD_SCAN_MS, type CardTechnology, type DeviceInfo, interpretTap, localDay, type Punch, type ScannedCard } from '@kore/contracts';
import type { Database } from '../db/database';
import { type Attendance, type Cards, type Events, type LocalCard, type Logs, officeRules, type Records } from '../db/stores';
import { UserError } from '../errors';

export interface Person { id: string; name: string }

/** A card someone is holding on the registration reader. */
export interface CardOnReader {
  readId: string;
  uid: string;
  technology: CardTechnology | null;
  simulated: boolean;
  device: string;
  at: string;
  detail: string | null;
}

export type TapResult =
  | { kind: 'recorded'; employee: string; staffNumber: string; punch: Punch; at: string; device: string; simulated: boolean }
  | { kind: 'refused'; reason: string; employee: string | null; at: string; device: string; simulated: boolean };

const READ_LASTS_MS = 2 * 60_000;
const MANUAL_WINDOW_MS = 24 * 3_600_000;

/** Everything about cards and attendance at this office. None of it waits for the internet. */
export class CardDesk {
  private readonly reads = new Map<string, CardOnReader>();
  latestRead: CardOnReader | null = null;
  private scan: { key: string; since: number; done: (r: CardOnReader | UserError) => void } | null = null;

  constructor(
    private readonly d: { db: Database; records: Records; cards: Cards; attendance: Attendance; events: Events; logs: Logs; onTap: (t: TapResult) => void; onRead: (r: CardOnReader) => void; reader: (key: string) => DeviceInfo | undefined; pretend: (key: string, uid: string) => Promise<{ ok: boolean; detail: string | null }> },
  ) {}

  /**
   * Waits for the next card on one reader, whatever that reader is normally used for. That one card is only
   * read: it checks nobody in. A simulated reader is handed a new pretend card, so the steps are the same.
   */
  async startScan(key: string): Promise<ScannedCard> {
    const device = this.d.reader(key);
    if (!device || device.kind !== 'READER') throw new UserError(404, 'That card reader isn’t connected to this office’s server.');
    if (device.state !== 'READY') throw new UserError(409, 'That card reader isn’t ready. Check its cable and try again.');
    this.scan?.done(new UserError(409, 'Someone started another scan.', 'stopped'));
    const read = await new Promise<CardOnReader>((resolve, reject) => {
      const timer = setTimeout(() => scan.done(new UserError(408, 'No card was held to the reader. Start the scan again when the card is ready.', 'no_card')), CARD_SCAN_MS);
      const scan = {
        key, since: Date.now(),
        done: (r: CardOnReader | UserError) => {
          clearTimeout(timer);
          if (this.scan === scan) this.scan = null;
          if (r instanceof UserError) reject(r);
          else resolve(r);
        },
      };
      this.scan = scan;
      if (!device.simulated) return;
      const uid = `04${randomBytes(6).toString('hex').toUpperCase()}`;
      setTimeout(() => {
        if (this.scan === scan) this.d.pretend(key, uid).then((r) => { if (!r.ok) scan.done(new UserError(409, r.detail ?? 'The simulated reader didn’t answer.')); }, (e: Error) => scan.done(new UserError(409, e.message)));
      }, 900);
    });
    return { readId: read.readId, uid: read.uid, technology: read.technology, simulated: read.simulated, device: read.device, holder: this.holderOf(read.uid) };
  }

  stopScan(key?: string) {
    if (this.scan && (!key || this.scan.key === key)) this.scan.done(new UserError(409, 'The scan was stopped.', 'stopped'));
  }

  holderOf(uid: string): string | null {
    const card = this.d.cards.byUid(uid);
    return card?.employeeId ? (this.d.records.get('employee', card.employeeId)?.name ?? 'someone at another office') : null;
  }

  /** Called for each card held to a reader, inside the transaction that marks it as received. */
  presented(e: BridgeEvent, device: DeviceInfo) {
    const data = e.data as { uid: string; technology: CardTechnology | null; detail: string | null };
    const set = this.d.records.device(device.key);
    const name = set?.name ?? device.name;
    const { scan } = this;
    if (scan?.key === device.key && Date.parse(e.at) >= scan.since) {
      const read: CardOnReader = { readId: e.id, uid: data.uid, technology: data.technology, simulated: device.simulated, device: name, at: e.at, detail: data.detail };
      return this.d.db.afterCommit(() => {
        this.remember(read);
        scan.done(read);
      });
    }
    if (set && !set.enabled) return;
    if (set?.purpose === 'REGISTRATION') {
      const read: CardOnReader = { readId: e.id, uid: data.uid, technology: data.technology, simulated: device.simulated, device: name, at: e.at, detail: data.detail };
      return this.d.db.afterCommit(() => this.remember(read));
    }
    const tell = (t: TapResult) => this.d.db.afterCommit(() => this.d.onTap(t));
    const refuse = (reason: string, employee: string | null = null) => tell({ kind: 'refused', reason, employee, at: e.at, device: name, simulated: device.simulated });
    // Saying nothing here once left people waiting for a reader that was never going to answer.
    if (set?.purpose !== 'ATTENDANCE' && set?.purpose !== 'BREAK') return refuse('This reader hasn’t been set up. Choose what it is used for in Korè Enterprise, under Office servers.');
    const card = this.d.cards.byUid(data.uid);
    if (!card?.employeeId) return refuse('This card isn’t registered.');
    const person = this.d.records.get('employee', card.employeeId);
    if (!person) return refuse('This card belongs to someone at another office.');
    const why = this.whyNot(card, new Date(e.at));
    if (why) return refuse(why, person.name);
    if (person.status !== 'ACTIVE') return refuse('This person isn’t active.', person.name);
    const { timeZone, ...rules } = officeRules(this.d.records);
    if (localDay(new Date(e.at), timeZone) < person.startsOn) return refuse('This person hasn’t started work yet.', person.name);
    const tap = interpretTap(this.d.attendance.lastOf(person.id), new Date(e.at), set.purpose, rules, timeZone);
    if (tap.kind === 'repeat') return refuse('Already recorded a moment ago.', person.name);
    if (tap.kind === 'not-checked-in') return refuse('Check in before starting a break.', person.name);
    this.save({ employeeId: person.id, cardId: card.id, punch: tap.punch, workDay: tap.workDay, method: 'CARD', device: name, by: null, note: null, simulated: device.simulated }, e.at, e.id);
    tell({ kind: 'recorded', employee: person.name, staffNumber: person.staffNumber, punch: tap.punch, at: e.at, device: name, simulated: device.simulated });
  }

  whyNot(card: LocalCard, at: Date): string | null {
    if (card.state === 'BLOCKED_HERE') return 'This card is blocked.';
    if (card.state !== 'ACTIVE') return 'This card is suspended.';
    if (card.validUntil && card.validUntil <= at.toISOString()) return 'This card has expired.';
    return null;
  }

  private save(a: { employeeId: string; cardId: string | null; punch: Punch; workDay: string; method: 'CARD' | 'OPERATOR'; device: string | null; by: Person | null; note: string | null; simulated: boolean }, at: string, id: string = randomUUID()) {
    this.d.db.transaction(() => {
      this.d.events.add('attendance.recorded', a, at, id);
      this.d.attendance.add({ id, employeeId: a.employeeId, punch: a.punch, at, workDay: a.workDay, method: a.method, device: a.device, by: a.by?.name ?? null, note: a.note, simulated: a.simulated });
    });
  }

  private remember(read: CardOnReader) {
    for (const [id, r] of this.reads) if (Date.parse(r.at) < Date.now() - READ_LASTS_MS) this.reads.delete(id);
    this.reads.set(read.readId, read);
    this.latestRead = read;
    this.d.onRead(read);
  }

  /** For when someone forgot their card. Always names who recorded it and why. */
  recordByHand(by: Person, o: { employeeId: string; punch: Punch; at: string; note: string }) {
    const person = this.d.records.get('employee', o.employeeId);
    if (!person || person.status !== 'ACTIVE') throw new UserError(404, 'That person isn’t active at this office.');
    const at = new Date(o.at);
    if (at.getTime() > Date.now() + 60_000) throw new UserError(400, 'That time hasn’t happened yet.');
    if (at.getTime() < Date.now() - MANUAL_WINDOW_MS) throw new UserError(400, 'That was more than a day ago. Ask for a correction in Korè Enterprise instead.');
    const { timeZone, forgottenAfterHours } = officeRules(this.d.records);
    if (localDay(at, timeZone) < person.startsOn) throw new UserError(409, `${person.name} hasn’t started work yet.`);
    const last = this.d.attendance.lastOf(person.id);
    if (last && last.at > at) throw new UserError(409, `${person.name} already has a later entry. Ask for a correction in Korè Enterprise instead.`);
    const inside = last && last.punch !== 'OUT' && at.getTime() - last.at.getTime() < forgottenAfterHours * 3_600_000;
    if (o.punch === 'IN' && inside) throw new UserError(409, `${person.name} is already checked in.`);
    if (o.punch !== 'IN' && !inside) throw new UserError(409, `${person.name} isn’t checked in.`);
    if ((o.punch === 'BREAK_START' && last?.punch === 'BREAK_START') || (o.punch === 'BREAK_END' && last?.punch !== 'BREAK_START')) throw new UserError(409, o.punch === 'BREAK_START' ? `${person.name} is already on a break.` : `${person.name} isn’t on a break.`);
    this.save({ employeeId: person.id, cardId: null, punch: o.punch, workDay: o.punch === 'IN' ? localDay(at, timeZone) : last!.workDay, method: 'OPERATOR', device: null, by, note: o.note, simulated: false }, at.toISOString());
  }

  /** Gives the card on the reader to someone. `readId` proves it was really held there, not typed in. */
  register(by: Person, o: { employeeId: string; readId: string; replace: boolean }) {
    const read = this.reads.get(o.readId);
    if (!read || Date.parse(read.at) < Date.now() - READ_LASTS_MS) throw new UserError(409, 'Hold the card on the reader again.');
    if (!read.technology) throw new UserError(409, 'This type of card isn’t supported.');
    const { technology } = read;
    return this.d.db.transaction(() => {
      const person = this.d.records.get('employee', o.employeeId);
      if (!person || person.status !== 'ACTIVE') throw new UserError(404, 'That person isn’t active at this office.');
      const holder = this.d.cards.byUid(read.uid);
      if (holder) {
        const who = holder.employeeId && this.d.records.get('employee', holder.employeeId)?.name;
        throw new UserError(409, holder.employeeId === o.employeeId ? `${person.name} already has this card.` : `This card already belongs to ${who || 'someone else'}.`);
      }
      const old = this.d.cards.ofEmployee(o.employeeId);
      if (old && !o.replace) throw new UserError(409, `${person.name} already has a card.`, 'has_card');
      if (old) this.blockCard(by, old.id, 'Replaced with a new card');
      if (old) this.d.cards.dropNew(old.id);
      const cardId = randomUUID();
      const at = new Date().toISOString();
      this.d.cards.addNew(cardId, read.uid, technology, o.employeeId, at);
      this.d.events.add('card.registered', { cardId, uid: read.uid, technology, employeeId: o.employeeId, replaces: old?.id ?? null, by, simulated: read.simulated }, at);
      this.d.logs.write('INFO', 'Cards', `${person.name} was given ${read.simulated ? 'a simulated card' : 'a card'}.`, by);
      return { id: cardId };
    });
  }

  /** Works at once in this office, with or without the internet. The cloud is told as soon as it can be. */
  blockCard(by: Person, cardId: string, reason: string) {
    return this.d.db.transaction(() => {
      const card = this.d.cards.byId(cardId);
      if (!card) throw new UserError(404, 'That card isn’t known here.');
      if (card.state === 'BLOCKED_HERE') return;
      const at = new Date().toISOString();
      const eventId = this.d.events.add('card.blocked', { cardId, reason, by }, at);
      this.d.cards.addBlock(cardId, eventId, reason, at);
      const who = card.employeeId && this.d.records.get('employee', card.employeeId)?.name;
      this.d.logs.write('WARNING', 'Cards', `${who ? `${who}’s card` : 'A card'} was blocked: ${reason}`, by);
    });
  }
}
