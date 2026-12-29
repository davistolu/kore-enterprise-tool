import type { Tone } from '@kore/ui/components/ui/display';
import type { Ref } from '@/types/api';

export interface Task { id: string; number: string; kind: string; title: string; priority: string; status: 'TO_DO' | 'DOING' | 'DONE' | 'CANCELLED'; department: Ref; branch: Ref | null; assignee: Ref | null; asset: { id: string; name: string; tag?: string } | null; about: { id: string; name: string } | null; dueOn: string | null; overdue: boolean; escalated: boolean; createdBy: string; createdAt: string; finishedAt: string | null; steps: number; stepsDone: number; comments: number }
export interface TaskRecord extends Omit<Task, 'comments'> { detail: string | null; comments: { id: string; text: string; byName: string; createdAt: string }[]; checks: { id: string; text: string; doneAt?: string | null; doneBy?: string | null; done?: boolean }[]; canWork: boolean; canManage: boolean; canCancel: boolean }
export interface Checklist { id: string; name: string; use: 'JOINING' | 'LEAVING' | 'REPEATING'; department: Ref; every: string | null; nextOn: string | null; daysToFinish: number; steps: { text: string }[] }
export const TASK_KINDS = { TASK: 'Task', REQUEST: 'Request', MAINTENANCE: 'Repair', INCIDENT: 'Incident' };
export const PRIORITIES: Record<string, { label: string; tone: Tone }> = { URGENT: { label: 'Urgent', tone: 'danger' }, HIGH: { label: 'High', tone: 'warning' }, NORMAL: { label: 'Normal', tone: 'neutral' }, LOW: { label: 'Low', tone: 'neutral' } };
export const TASK_STATUS: Record<Task['status'], { label: string; tone: Tone }> = { TO_DO: { label: 'To do', tone: 'neutral' }, DOING: { label: 'Being done', tone: 'info' }, DONE: { label: 'Done', tone: 'success' }, CANCELLED: { label: 'Cancelled', tone: 'neutral' } };
