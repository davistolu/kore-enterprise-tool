import type { Tone } from '@kore/ui/components/ui/display';
import type { Approval } from '@/components/shared/approval-trail';
import type { Ref } from '@/types/api';

export interface Folder { id: string; parentId: string | null; name: string; department: Ref | null; mine: boolean; count: number }
export interface Doc { id: string; title: string; category: string | null; classification: string; status: string; expiresOn: string | null; ownerName: string; createdAt: string; folder: { id: string; name: string; employeeId: string | null }; version: number; fileName: string; type: string; size: number; viewable: boolean; changedAt: string }
export interface DocRecord extends Doc { canEdit: boolean; approvals: Approval[]; versions: { number: number; name: string; size: number; note: string | null; byName: string; createdAt: string; viewable: boolean }[]; shares: { id: string; name: string; byName: string }[]; opened: { id: string; version: number; byName: string; createdAt: string }[] }
export const CLASSES: Record<string, { label: string; about: string }> = { PUBLIC: { label: 'Public', about: 'Fine for anyone, inside or outside.' }, INTERNAL: { label: 'Staff only', about: 'Everyone who can see the folder.' }, CONFIDENTIAL: { label: 'Confidential', about: 'The folder’s department, and people you share it with.' }, RESTRICTED: { label: 'Restricted', about: 'Only you and the people you share it with.' } };
export const DOC_STATUS: Record<string, { label: string; tone: Tone }> = { WAITING: { label: 'Waiting for approval', tone: 'warning' }, REJECTED: { label: 'Turned down', tone: 'danger' }, ACTIVE: { label: 'Current', tone: 'success' }, ARCHIVED: { label: 'Archived', tone: 'neutral' } };
