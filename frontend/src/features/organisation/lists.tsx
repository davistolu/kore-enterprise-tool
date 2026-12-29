import { FilterSelect } from '@kore/ui/components/data-display/data-table';
import { Badge } from '@kore/ui/components/ui/display';
import { useUiStore } from '@kore/ui/stores/ui-store';
import { fullName } from '@kore/ui/utils/format';
import { BranchForm, CompanyForm, DepartmentForm, LocationForm, PositionForm } from './forms';
import { RecordList } from './record-list';
import { type Branch, type Company, type Department, type Location, LOCATION_KINDS, type Position } from './types';

const strong = (text: string) => <span className="font-medium">{text}</span>;
const useBranchScope = () => {
  const branch = useUiStore((s) => s.branch);
  return branch ? { branchId: branch.id } : undefined;
};

export const CompaniesPage = () => (
  <RecordList<Company>
    resource="companies" title="Companies" description="The registered businesses in your group." noun={['company', 'companies']} nameOf={(r) => r.name} defaultSort="name:asc" managePermission="organisation.manage" Form={CompanyForm}
    emptyBody="Add the main company first, then any subsidiaries."
    columns={[
      { id: 'name', header: 'Name', sort: 'name', cell: (r) => strong(r.name) },
      { id: 'code', header: 'Code', sort: 'code', cell: (r) => r.code },
      { id: 'kind', header: 'Type', cell: (r) => (r.kind === 'PARENT' ? 'Parent company' : 'Subsidiary') },
      { id: 'parent', header: 'Owned by', cell: (r) => r.parent?.name },
      { id: 'registration', header: 'Registration number', cell: (r) => r.registrationNumber },
      { id: 'tax', header: 'Tax number', hiddenByDefault: true, cell: (r) => r.taxNumber },
      { id: 'branches', header: 'Branches', align: 'right', cell: (r) => String(r._count.branches) },
      { id: 'departments', header: 'Departments', align: 'right', cell: (r) => String(r._count.departments) },
    ]}
  />
);

export const BranchesPage = () => (
  <RecordList<Branch>
    resource="branches" title="Branches" description="Offices, warehouses and field sites." noun={['branch', 'branches']} nameOf={(r) => r.name} defaultSort="name:asc" managePermission="organisation.manage" Form={BranchForm}
    emptyBody="Add each place your company works from."
    columns={[
      { id: 'name', header: 'Name', sort: 'name', cell: (r) => <span className="flex items-center gap-2">{strong(r.name)}{r.isHeadOffice && <Badge>Head office</Badge>}</span> },
      { id: 'code', header: 'Code', sort: 'code', cell: (r) => r.code },
      { id: 'company', header: 'Company', cell: (r) => r.company.name },
      { id: 'city', header: 'City', sort: 'city', cell: (r) => [r.city, r.state].filter((v, i, a) => v && a.indexOf(v) === i).join(', ') },
      { id: 'address', header: 'Address', hiddenByDefault: true, cell: (r) => r.address },
      { id: 'phone', header: 'Phone', cell: (r) => r.phone },
      { id: 'locations', header: 'Locations', align: 'right', cell: (r) => String(r._count.locations) },
      { id: 'departments', header: 'Departments', align: 'right', cell: (r) => String(r._count.departments) },
    ]}
  />
);

export const LocationsPage = () => (
  <RecordList<Location>
    resource="locations" title="Locations" description="Floors, rooms and other places inside your branches." noun={['location', 'locations']} nameOf={(r) => r.name} defaultSort="name:asc" managePermission="organisation.manage" Form={LocationForm} scope={useBranchScope()}
    emptyBody="Add rooms and areas so doors, devices and equipment can be placed in them." filterKeys={['kind']}
    filters={(list) => <FilterSelect label="Type" value={list.values.kind} onChange={(v) => list.set({ kind: v })} options={Object.entries(LOCATION_KINDS).map(([value, label]) => ({ value, label }))} />}
    columns={[
      { id: 'name', header: 'Name', sort: 'name', cell: (r) => <span className="flex items-center gap-2">{strong(r.name)}{r.isRestricted && <Badge tone="warning">Restricted</Badge>}</span> },
      { id: 'code', header: 'Code', sort: 'code', cell: (r) => r.code },
      { id: 'branch', header: 'Branch', sort: 'branch', cell: (r) => r.branch.name },
      { id: 'parent', header: 'Inside', cell: (r) => r.parent?.name },
      { id: 'kind', header: 'Type', sort: 'kind', cell: (r) => LOCATION_KINDS[r.kind] },
      { id: 'description', header: 'Notes', hiddenByDefault: true, cell: (r) => r.description },
    ]}
  />
);

export const DepartmentsPage = () => (
  <RecordList<Department>
    resource="departments" title="Departments" description="Teams, who leads them and where they report." noun={['department', 'departments']} nameOf={(r) => r.name} defaultSort="name:asc" managePermission="departments.manage" Form={DepartmentForm} scope={useBranchScope()}
    emptyBody="Add your departments so people and approvals can be organised." filterKeys={['withoutHead']}
    filters={(list) => <FilterSelect label="Head" value={list.values.withoutHead} onChange={(v) => list.set({ withoutHead: v })} options={[{ value: 'true', label: 'Nobody yet' }]} />}
    columns={[
      { id: 'name', header: 'Name', sort: 'name', cell: (r) => strong(r.name) },
      { id: 'code', header: 'Code', sort: 'code', cell: (r) => r.code },
      { id: 'head', header: 'Head', cell: (r) => (r.head ? fullName(r.head) : <Badge tone="warning">Nobody yet</Badge>) },
      { id: 'parent', header: 'Reports to', cell: (r) => r.parent?.name },
      { id: 'company', header: 'Company', sort: 'company', cell: (r) => r.company.name },
      { id: 'branch', header: 'Main branch', cell: (r) => r.branch?.name },
      { id: 'positions', header: 'Positions', align: 'right', cell: (r) => String(r._count.positions) },
      { id: 'users', header: 'Accounts', align: 'right', cell: (r) => String(r._count.users) },
    ]}
  />
);

export const PositionsPage = () => (
  <RecordList<Position>
    resource="positions" title="Job positions" description="The jobs people can hold in each department." noun={['position', 'positions']} nameOf={(r) => r.title} defaultSort="title:asc" managePermission="positions.manage" Form={PositionForm}
    emptyBody="Add the jobs in each department. Employees and vacancies use them."
    columns={[
      { id: 'title', header: 'Job title', sort: 'title', cell: (r) => strong(r.title) },
      { id: 'code', header: 'Code', sort: 'code', cell: (r) => r.code },
      { id: 'department', header: 'Department', sort: 'department', cell: (r) => r.department.name },
      { id: 'grade', header: 'Grade', sort: 'grade', cell: (r) => r.grade },
      { id: 'description', header: 'Main duties', hiddenByDefault: true, cell: (r) => r.description },
    ]}
  />
);
