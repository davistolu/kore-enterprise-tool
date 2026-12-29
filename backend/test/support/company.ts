import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { EventData, EventKind, OfficeEvent } from '@kore/contracts';
import { LinkClient, type LinkSession, newKeyPair } from '@kore/link';
import type { World } from './world';

let n = 0;
/** A company, one branch, one department and one weekday shift. */
export async function company(w: World) {
  const tag = `${process.pid}${++n}`;
  const organisationId = w.organisationId;
  const c = await w.prisma.company.create({ data: { organisationId, name: `Co ${tag}`, code: `C${tag}`, kind: 'PARENT' } });
  const branch = await w.prisma.branch.create({ data: { organisationId, companyId: c.id, name: `Branch ${tag}`, code: `B${tag}`, city: 'Lagos', country: 'Nigeria' } });
  const department = await w.prisma.department.create({ data: { organisationId, companyId: c.id, name: `Dept ${tag}`, code: `D${tag}` } });
  const shift = await w.prisma.shift.create({ data: { organisationId, name: `Day ${tag}`, code: `S${tag}`, start: '08:00', end: '17:00', days: [1, 2, 3, 4, 5] } });
  const employee = (firstName: string, extra: object = {}) =>
    w.prisma.employee.create({ data: { organisationId, staffNumber: `T-${tag}-${++n}`, firstName, lastName: 'Tester', startDate: new Date('2026-01-05'), status: 'ACTIVE', branchId: branch.id, departmentId: department.id, shiftId: shift.id, ...extra } });
  return { company: c, branch, department, shift, employee };
}

export const officeEvent = <K extends EventKind>(kind: K, data: EventData<K>, at = new Date().toISOString(), id = randomUUID()): OfficeEvent => ({ id, kind, at, data });

/** An office server reduced to its link: pairs with a real code, then connects with its own key. */
export async function pairOffice(w: World, code: string) {
  const keys = newKeyPair();
  const paired = await w.agent().post('/api/v1/offices/pair').send({ code, publicKey: keys.publicKey, hostName: 'TEST-PC', version: '1.0.0' }).expect(200);
  return { serverId: paired.body.serverId as string, keys, session: await connectOffice(w, paired.body.serverId, keys.privateKey) };
}

export async function connectOffice(w: World, id: string, privateKey: string, onCommand: (c: { name: string }, type: string) => object | Promise<object> = () => ({ ok: true, detail: null })) {
  const { port } = w.app.getHttpServer().address() as AddressInfo;
  return new Promise<LinkSession & { client: LinkClient }>((resolve, reject) => {
    const client = new LinkClient({
      url: `ws://127.0.0.1:${port}/ws/office`, identity: () => ({ service: 'kore-cloud', id, privateKey }),
      onOpen: (s) => {
        s.listen({ ask: async (type, body) => onCommand(body as { name: string }, type) });
        resolve(Object.assign(s, { client }));
      },
      onStatus: (status, detail) => {
        if (status !== 'REFUSED') return;
        client.stop();
        reject(new Error(detail ?? 'refused'));
      },
    });
    client.start();
  });
}

/** Someone with an account and an employee record in this department. */
export async function member(w: World, co: Awaited<ReturnType<typeof company>>, firstName: string, role: Parameters<World['user']>[0] = 'employee', extra: object = {}) {
  const user = await w.user(role, { firstName, branchId: co.branch.id, departmentId: co.department.id });
  const e = await co.employee(firstName, { userId: user.id, ...extra });
  return { ...e, user, agent: await w.signIn(user.email) };
}
/** Answers whatever is waiting for this record, as this person. */
export async function approve(agent: import('./world').Agent, subjectId: string, decision = 'APPROVED', note?: string, status = 204) {
  const list = (await agent.get('/api/v1/approvals?mine=true&pageSize=100').expect(200)).body.data as { id: string; subjectId: string }[];
  const found = list.find((a) => a.subjectId === subjectId);
  if (!found) throw new Error('Nothing is waiting for this person.');
  await agent.post(`/api/v1/approvals/${found.id}/decision`).send({ decision, note }).expect(status);
  return found.id;
}
