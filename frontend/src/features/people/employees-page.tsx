import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { useNavigate } from 'react-router';
import { type Column, DataTable, FilterSelect } from '@kore/ui/components/data-display/data-table';
import { Page } from '@kore/ui/components/shared/page';
import { Button } from '@kore/ui/components/ui/button';
import { Avatar, Badge } from '@kore/ui/components/ui/display';
import { Picker } from '@kore/ui/components/ui/picker';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { api } from '@kore/ui/services/api';
import { useUiStore } from '@kore/ui/stores/ui-store';
import { day, fullName } from '@kore/ui/utils/format';
import { useOpenNew } from '@/hooks/use-open-new';
import { useCan } from '@/hooks/use-session';
import { recordSource } from '@/services/record-sources';
import type { Page as PageOf } from '@/types/api';
import { EmployeeForm } from './forms';
import { photoOf } from './photo';
import { type Employee, EMPLOYEE_STATUS, EMPLOYMENT_TYPES } from './types';

const COLUMNS: Column<Employee>[] = [
  { id: 'name', header: 'Name', sort: 'name', className: 'whitespace-nowrap', cell: (e) => <span className="flex items-center gap-3"><Avatar name={fullName(e)} src={photoOf(e)} /><span><span className="block font-medium">{fullName(e)}</span><span className="block text-[13px] text-muted">{e.staffNumber}</span></span></span> },
  { id: 'position', header: 'Job position', cell: (e) => e.position?.title },
  { id: 'department', header: 'Department', sort: 'department', cell: (e) => e.department.name },
  { id: 'branch', header: 'Branch', sort: 'branch', cell: (e) => e.branch.name },
  { id: 'manager', header: 'Manager', cell: (e) => e.manager && fullName(e.manager) },
  { id: 'type', header: 'Employment', hiddenByDefault: true, cell: (e) => EMPLOYMENT_TYPES[e.employmentType] },
  { id: 'shift', header: 'Shift', hiddenByDefault: true, cell: (e) => e.shift?.name },
  { id: 'start', header: 'Started', sort: 'startDate', cell: (e) => day(e.startDate), className: 'whitespace-nowrap' },
  { id: 'card', header: 'Staff card', cell: (e) => (e.cards[0] ? <Badge tone={e.cards[0].status === 'ACTIVE' ? 'success' : 'warning'}>{e.cards[0].status === 'ACTIVE' ? 'Working' : 'Suspended'}</Badge> : <span className="text-muted">None</span>) },
  { id: 'status', header: 'Status', cell: (e) => <Badge tone={EMPLOYEE_STATUS[e.status].tone}>{EMPLOYEE_STATUS[e.status].label}</Badge> },
];

export function EmployeesPage() {
  const can = useCan();
  const navigate = useNavigate();
  const openNew = useOpenNew();
  const client = useQueryClient();
  const list = useListState('name:asc');
  const branch = useUiStore((s) => s.branch);
  const { status, departmentId, departmentName, card } = list.values;
  const filters = { search: list.search, status, departmentId, card, branchId: branch?.id };
  const all = { ...filters, page: list.page, pageSize: list.pageSize, sort: list.sort };
  const query = useQuery({ queryKey: ['employees', 'list', all], queryFn: () => api.get<PageOf<Employee>>('/employees', all), placeholderData: keepPreviousData });
  const adding = can('employees.create') && list.values.new === '1';
  const add = can('employees.create') && <Button variant="primary" icon={<UserPlus />} onClick={() => list.set({ new: '1' })}>Add employee</Button>;
  return (
    <Page title="Employees" description="Everyone who works here, whether or not they have a sign-in account." actions={add}>
      <DataTable
        name="employees" columns={COLUMNS} query={query} list={list} noun={['employee', 'employees']} searchPlaceholder="Search name or staff number" filterKeys={['status', 'departmentId', 'departmentName', 'card']}
        filters={
          <>
            {can('organisation.view') && <Picker aria-label="Department" className="w-48" value={departmentId ? { id: departmentId, name: departmentName ?? 'Department' } : null} onChange={(d) => list.set({ departmentId: d?.id, departmentName: d?.name })} source={recordSource('departments')} placeholder="Department: any" noneLabel="Any department" />}
            <FilterSelect label="Status" value={status} onChange={(v) => list.set({ status: v })} options={Object.entries(EMPLOYEE_STATUS).map(([value, s]) => ({ value, label: s.label }))} />
            <FilterSelect label="Staff card" value={card} onChange={(v) => list.set({ card: v })} options={[{ value: 'yes', label: 'Has a working card' }, { value: 'no', label: 'No working card' }]} />
          </>
        }
        onRowClick={(e) => void navigate(`/people/${e.id}`)}
        exportTo={can('employees.export') ? { path: '/employees/export', params: filters } : undefined}
        empty={{ title: 'No employees to show', body: can('employees.create') ? 'Add the people who work here to start tracking attendance and giving out cards.' : 'Your own employee record isn’t linked to your account yet. Ask Human Resources.', action: add }}
      />
      <EmployeeForm key={String(adding)} employee={null} open={adding} onClose={() => list.set({ new: null })} onSaved={(id) => { void client.invalidateQueries({ queryKey: ['employees'] }); openNew(`/people/${id}?link=1`); }} />
    </Page>
  );
}
