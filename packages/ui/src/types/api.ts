export interface Page<T> {
  data: T[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}
export interface Ref {
  id: string;
  name: string;
}
export type RecordStatus = 'ACTIVE' | 'ARCHIVED';
