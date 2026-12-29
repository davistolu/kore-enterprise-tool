import { AsyncLocalStorage } from 'node:async_hooks';
import type { AccessScope } from '../../generated/prisma/client';

/** The signed-in person, loaded fresh from the database on every request. */
export interface Actor {
  userId: string;
  sessionId: string;
  organisationId: string;
  name: string;
  email: string;
  branchId: string | null;
  departmentId: string | null;
  isSuperAdmin: boolean;
  permissions: ReadonlyMap<string, AccessScope>;
}

export interface RequestStore {
  requestId: string;
  ip?: string;
  userAgent?: string;
  actor?: Actor;
  /** Set when the request caused an event, so its work can be finished before the answer goes out. */
  published?: boolean;
}

const storage = new AsyncLocalStorage<RequestStore>();

/** Lets services such as the audit log know who is acting without passing it through every call. */
export const RequestContext = {
  run: <T>(store: RequestStore, fn: () => T): T => storage.run(store, fn),
  get: (): RequestStore | undefined => storage.getStore(),
  actor(): Actor {
    const actor = storage.getStore()?.actor;
    if (!actor) throw new Error('No signed-in person in this context.');
    return actor;
  },
  setActor(actor: Actor) {
    const store = storage.getStore();
    if (store) store.actor = actor;
  },
};
