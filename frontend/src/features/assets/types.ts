import type { Tone } from '@kore/ui/components/ui/display';
import type { RecordStatus, Ref } from '@/types/api';

export interface Asset { id: string; tag: string; name: string; category: Ref; serial: string | null; boughtOn: string | null; warrantyUntil: string | null; condition: string; status: string; branch: Ref; location: Ref | null; department: Ref | null; note: string | null; employee: Ref | null; value?: number | null; vendor?: Ref | null }
export interface AssetRecord extends Asset { events: { id: string; kind: string; text: string; note: string | null; cost: number | null; byName: string; createdAt: string }[]; canManage: boolean; canReport: boolean }
export interface Vehicle { id: string; name: string; plate: string; kind: string | null; driver: Ref | null; odometer: number; licenceUntil: string | null; insuranceUntil: string | null; roadworthyUntil: string | null; asset: { id: string; tag: string } | null; status: RecordStatus }
export const ASSET_STATUS: Record<string, { label: string; tone: Tone }> = { AVAILABLE: { label: 'Available', tone: 'success' }, ASSIGNED: { label: 'In use', tone: 'info' }, IN_REPAIR: { label: 'Being repaired', tone: 'warning' }, LOST: { label: 'Lost', tone: 'danger' }, DISPOSED: { label: 'Got rid of', tone: 'neutral' } };
export const CONDITIONS = { NEW: 'New', GOOD: 'Good', FAIR: 'Fair', POOR: 'Poor', BROKEN: 'Broken' };
export const VEHICLE_LOGS = { TRIP: 'Trip', FUEL: 'Fuel', SERVICE: 'Service', FAULT: 'Fault' };
