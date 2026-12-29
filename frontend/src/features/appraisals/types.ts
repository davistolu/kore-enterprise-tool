import type { Tone } from '@kore/ui/components/ui/display';

export interface Cycle { id: string; name: string; from: string; to: string; dueOn: string; status: string; total: number; done: number }
export interface Review {
  id: string; cycle: { id: string; name: string; dueOn: string; open: boolean }; employee: { id: string; firstName: string; lastName: string; department: string; position: string | null }; reviewer: { id: string; name: string } | null;
  status: 'EMPLOYEE' | 'REVIEWER' | 'SHARED' | 'DONE'; rating: number | null; sharedAt: string | null; finishedAt: string | null;
}
export interface ReviewRecord extends Review { selfText: string | null; selfRating: number | null; goals: { text: string; progress: number }[]; text: string | null; nextSteps: string | null; reply: string | null; turn: 'WRITE' | 'ANSWER' | 'CONFIRM' | null }
export const REVIEW_STATUS: Record<Review['status'], { label: string; tone: Tone }> = { EMPLOYEE: { label: 'With the employee', tone: 'warning' }, REVIEWER: { label: 'With the reviewer', tone: 'warning' }, SHARED: { label: 'Shared', tone: 'info' }, DONE: { label: 'Finished', tone: 'success' } };
export const RATINGS: Record<string, string> = { 5: 'Outstanding', 4: 'Very good', 3: 'Good', 2: 'Needs to improve', 1: 'Poor' };
export const ratingText = (n: number | null) => (n ? `${n}, ${RATINGS[n].toLowerCase()}` : null);
