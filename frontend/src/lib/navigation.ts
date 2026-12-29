import { Banknote, BookOpen, Boxes, Briefcase, Building2, CalendarClock, CalendarCog, CalendarDays, CalendarRange, ChartColumn, CircleCheckBig, ClipboardCheck, ClipboardList, Clock3, Coins, Contact, DoorClosed, FolderKanban, FolderOpen, GitBranch, Group, HandCoins, History, House, IdCard, KeyRound, Landmark, Laptop, ListTodo, MapPin, Megaphone, Network, Nfc, PackageCheck, PiggyBank, Printer, Receipt, Repeat, ScrollText, Server, Settings2, ShoppingCart, SquareStack, Star, Store, Tags, Timer, TreePalm, Truck, UserRoundCheck, UserRoundCog, UserRoundSearch, UsersRound, Wallet, type LucideIcon } from 'lucide-react';
import type { Permission } from '@/types/permissions';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  permission?: Permission;
}
export interface NavGroup {
  label: string;
  items: NavItem[];
}

/** What this person may open. Groups with nothing left in them are hidden. */
export const NAVIGATION: NavGroup[] = [
  {
    label: '',
    items: [
      { label: 'Home', to: '/', icon: House },
      { label: 'Approvals', to: '/approvals', icon: CircleCheckBig },
      { label: 'Tasks', to: '/tasks', icon: ListTodo, permission: 'tasks.view' },
      { label: 'Calendar', to: '/calendar', icon: CalendarDays },
      { label: 'News', to: '/news', icon: Megaphone },
      { label: 'Documents', to: '/documents', icon: FolderOpen, permission: 'documents.view' },
      { label: 'Guides', to: '/guides', icon: BookOpen },
      { label: 'My pay', to: '/my-pay', icon: Wallet, permission: 'payslips.view' },
      { label: 'Reports', to: '/reports', icon: ChartColumn, permission: 'reports.view' },
    ],
  },
  {
    label: 'People',
    items: [
      { label: 'Employees', to: '/people', icon: Contact, permission: 'employees.view' },
      { label: 'Staff cards', to: '/cards', icon: Nfc, permission: 'cards.view' },
      { label: 'ID cards', to: '/id-cards', icon: IdCard, permission: 'cards.view' },
      { label: 'Printing', to: '/id-cards/printing', icon: Printer, permission: 'cards.view' },
      { label: 'Appraisals', to: '/appraisals', icon: Star, permission: 'reviews.view' },
    ],
  },
  {
    label: 'Hiring',
    items: [
      { label: 'Vacancies', to: '/recruitment', icon: Briefcase, permission: 'recruitment.view' },
      { label: 'Applicants', to: '/recruitment/applicants', icon: UserRoundSearch, permission: 'recruitment.view' },
    ],
  },
  {
    label: 'Attendance',
    items: [
      { label: 'Daily attendance', to: '/attendance', icon: Clock3, permission: 'attendance.view' },
      { label: 'Corrections', to: '/attendance/corrections', icon: ClipboardCheck, permission: 'attendance.view' },
      { label: 'Shifts and rules', to: '/attendance/shifts', icon: CalendarClock, permission: 'attendance.manage' },
    ],
  },
  {
    label: 'Leave',
    items: [
      { label: 'Requests', to: '/leave', icon: TreePalm, permission: 'leave.view' },
      { label: 'Who is away', to: '/leave/away', icon: CalendarRange, permission: 'leave.view' },
      { label: 'Types and holidays', to: '/leave/types', icon: CalendarCog, permission: 'leave.manage' },
    ],
  },
  {
    label: 'Money',
    items: [
      { label: 'Expenses', to: '/spending', icon: Receipt, permission: 'expenses.view' },
      { label: 'Budgets', to: '/spending/budgets', icon: PiggyBank, permission: 'budgets.view' },
      { label: 'Regular payments', to: '/spending/regular', icon: Repeat, permission: 'finance.manage' },
      { label: 'Petty cash', to: '/spending/petty-cash', icon: Coins, permission: 'finance.manage' },
      { label: 'Categories', to: '/spending/categories', icon: Tags, permission: 'finance.manage' },
      { label: 'Projects', to: '/spending/projects', icon: FolderKanban, permission: 'finance.manage' },
      { label: 'Payroll', to: '/payroll', icon: Banknote, permission: 'payroll.view' },
      { label: 'Salaries', to: '/payroll/salaries', icon: HandCoins, permission: 'payroll.view' },
      { label: 'Parts of pay', to: '/payroll/parts', icon: SquareStack, permission: 'payroll.view' },
    ],
  },
  {
    label: 'Purchasing',
    items: [
      { label: 'Requests', to: '/purchasing/requests', icon: ShoppingCart, permission: 'purchases.view' },
      { label: 'Orders', to: '/purchasing/orders', icon: PackageCheck, permission: 'purchases.view' },
      { label: 'Suppliers', to: '/purchasing/suppliers', icon: Store, permission: 'vendors.view' },
    ],
  },
  {
    label: 'Assets and stock',
    items: [
      { label: 'Assets', to: '/assets', icon: Laptop, permission: 'assets.view' },
      { label: 'Vehicles', to: '/vehicles', icon: Truck, permission: 'vehicles.view' },
      { label: 'Stock', to: '/stock', icon: Boxes, permission: 'stock.view' },
      { label: 'Stock history', to: '/stock/history', icon: ScrollText, permission: 'stock.view' },
    ],
  },
  {
    label: 'Doors',
    items: [
      { label: 'Doors', to: '/doors', icon: DoorClosed, permission: 'doors.view' },
      { label: 'Who can enter', to: '/doors/access', icon: UserRoundCheck, permission: 'doors.view' },
      { label: 'Door activity', to: '/doors/activity', icon: History, permission: 'doors.view' },
      { label: 'Zones', to: '/doors/zones', icon: Group, permission: 'doors.view' },
      { label: 'Door hours', to: '/doors/hours', icon: Timer, permission: 'doors.view' },
    ],
  },
  {
    label: 'Organisation',
    items: [
      { label: 'Structure', to: '/organisation', icon: Network, permission: 'organisation.view' },
      { label: 'Companies', to: '/organisation/companies', icon: Landmark, permission: 'organisation.view' },
      { label: 'Branches', to: '/organisation/branches', icon: Building2, permission: 'organisation.view' },
      { label: 'Locations', to: '/organisation/locations', icon: MapPin, permission: 'organisation.view' },
      { label: 'Departments', to: '/organisation/departments', icon: GitBranch, permission: 'organisation.view' },
      { label: 'Job positions', to: '/organisation/positions', icon: UsersRound, permission: 'organisation.view' },
    ],
  },
  {
    label: 'Administration',
    items: [
      { label: 'User accounts', to: '/settings/users', icon: UserRoundCog, permission: 'users.view' },
      { label: 'Office servers', to: '/offices', icon: Server, permission: 'offices.view' },
      { label: 'Roles', to: '/settings/roles', icon: KeyRound, permission: 'roles.view' },
      { label: 'Audit log', to: '/settings/audit-log', icon: ClipboardList, permission: 'audit.view' },
      { label: 'Company profile', to: '/settings/company', icon: Settings2, permission: 'organisation.manage' },
    ],
  },
];

/** The "New" menu. Each link opens the page with its form ready. */
export const QUICK_ACTIONS: { label: string; to: string; permission: Permission }[] = [
  { label: 'Task or request', to: '/tasks?new=1', permission: 'tasks.create' },
  { label: 'Expense', to: '/spending?new=1', permission: 'expenses.create' },
  { label: 'Purchase request', to: '/purchasing/requests?new=1', permission: 'purchases.request' },
  { label: 'Document', to: '/documents?new=1', permission: 'documents.add' },
  { label: 'Vacancy', to: '/recruitment?new=1', permission: 'recruitment.manage' },
  { label: 'News post', to: '/news?new=1', permission: 'news.manage' },
  { label: 'Asset', to: '/assets?new=1', permission: 'assets.manage' },
  { label: 'Employee', to: '/people?new=1', permission: 'employees.create' },
  { label: 'Leave request', to: '/leave?new=1', permission: 'leave.request' },
  { label: 'Door access', to: '/doors/access?new=1', permission: 'doors.grant' },
  { label: 'Invite a person', to: '/settings/users?new=1', permission: 'users.create' },
  { label: 'Department', to: '/organisation/departments?new=1', permission: 'departments.manage' },
  { label: 'Job position', to: '/organisation/positions?new=1', permission: 'positions.manage' },
  { label: 'Branch', to: '/organisation/branches?new=1', permission: 'organisation.manage' },
  { label: 'Location', to: '/organisation/locations?new=1', permission: 'organisation.manage' },
  { label: 'Role', to: '/settings/roles/new', permission: 'roles.manage' },
];

/** The menu item a page belongs to: the one whose address matches most of it. */
export const currentItem = (path: string) =>
  NAVIGATION.flatMap((g) => g.items.map((i) => ({ group: g.label, ...i }))).filter((i) => path === i.to || (i.to !== '/' && path.startsWith(`${i.to}/`))).sort((a, b) => b.to.length - a.to.length)[0];
