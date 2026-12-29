import { Injectable } from '@nestjs/common';
import { RequestContext } from '../../common/context/request-context';
import type { Db } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';

export type Plain = string | number | boolean | Date | null | undefined;
export interface Change {
  field: string;
  from: string | null;
  to: string | null;
}

export interface AuditEntry {
  action: string;
  targetType: string;
  targetId?: string;
  targetLabel?: string;
  /** One plain sentence without the actor's name, such as "Suspended Ada Obi's account". */
  summary: string;
  changes?: Change[];
  /** Needed only when nobody is signed in, such as a failed sign-in or a background job. */
  organisationId?: string;
  actor?: { id: string | null; name: string };
}

const show = (v: Plain): string | null => (v === null || v === undefined || v === '' ? null : v === true ? 'Yes' : v === false ? 'No' : v instanceof Date ? v.toISOString() : String(v));

@Injectable()
export class AuditService {
  /** Always called with the transaction that makes the change, so neither can exist without the other. */
  async record(tx: Db, e: AuditEntry): Promise<void> {
    const ctx = RequestContext.get();
    const organisationId = e.organisationId ?? ctx?.actor?.organisationId;
    if (!organisationId) throw new Error(`Audit entry ${e.action} has no organisation.`);
    await tx.auditLog.create({
      data: {
        organisationId,
        actorId: e.actor ? e.actor.id : ctx?.actor?.userId,
        actorName: e.actor?.name ?? ctx?.actor?.name ?? 'System',
        action: e.action,
        targetType: e.targetType,
        targetId: e.targetId,
        targetLabel: e.targetLabel,
        summary: e.summary,
        changes: e.changes?.length ? (e.changes as unknown as Prisma.InputJsonValue) : undefined,
        ip: ctx?.ip,
        userAgent: ctx?.userAgent,
        requestId: ctx?.requestId,
      },
      select: { id: true },
    });
  }

  /** Compares two labelled snapshots. Keys are the words people see, for example "Head office". */
  diff(before: Record<string, Plain>, after: Record<string, Plain>): Change[] {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].map((field) => ({ field, from: show(before[field]), to: show(after[field]) })).filter((c) => c.from !== c.to);
  }
}
