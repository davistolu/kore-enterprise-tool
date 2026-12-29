import type { RecordStatus, Ref } from '@/types/api';

interface Base {
  id: string;
  code: string;
  status: RecordStatus;
}
export interface Company extends Base {
  name: string;
  kind: 'PARENT' | 'SUBSIDIARY';
  parent: Ref | null;
  registrationNumber: string | null;
  taxNumber: string | null;
  _count: { branches: number; departments: number };
}
export interface Branch extends Base {
  name: string;
  company: Ref;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string;
  phone: string | null;
  isHeadOffice: boolean;
  _count: { locations: number; departments: number; users: number };
}
export const LOCATION_KINDS = { BUILDING: 'Building', FLOOR: 'Floor', OFFICE: 'Office', MEETING_ROOM: 'Meeting room', STORAGE: 'Storage', SERVER_ROOM: 'Server room', RECORDS_ROOM: 'Records room', ENTRANCE: 'Entrance', OTHER: 'Other' } as const;
export interface Location extends Base {
  name: string;
  branch: Ref;
  parent: Ref | null;
  kind: keyof typeof LOCATION_KINDS;
  isRestricted: boolean;
  description: string | null;
}
export interface Department extends Base {
  name: string;
  company: Ref;
  branch: Ref | null;
  parent: Ref | null;
  head: { id: string; firstName: string; lastName: string } | null;
  description: string | null;
  _count: { positions: number; users: number };
}
export interface Position extends Base {
  title: string;
  department: Ref;
  grade: string | null;
  description: string | null;
}
