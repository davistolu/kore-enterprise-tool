import type { ComponentType } from 'react';
import { createBrowserRouter } from 'react-router';
import { AppShell } from '@/app/layouts/app-shell';
import { AuthLayout } from '@/app/layouts/auth-layout';
import { PageError } from '@/app/providers/error-boundary';
import type { Permission } from '@/types/permissions';
import { NotFound, PageLoading, RequirePermission } from './guards';

/** Loads a page's code only when someone opens it, and checks its permission first. */
function page<M>(load: () => Promise<M>, pick: (m: M) => ComponentType, permission?: Permission) {
  return {
    lazy: async () => {
      const Component = pick(await load());
      return { element: permission ? <RequirePermission permission={permission}><Component /></RequirePermission> : <Component /> };
    },
    hydrateFallbackElement: <PageLoading />,
  };
}

const structure = () => import('@/features/organisation/pages');
const users = () => import('@/features/users/pages');
const roles = () => import('@/features/roles/pages');
const people = () => import('@/features/people/pages');
const attendance = () => import('@/features/attendance/pages');
const leave = () => import('@/features/leave/pages');
const doors = () => import('@/features/doors/pages');
const idCards = () => import('@/features/id-cards/pages');
const offices = () => import('@/features/offices/pages');
const approvals = () => import('@/features/approvals/pages');
const recruitment = () => import('@/features/recruitment/pages');
const appraisals = () => import('@/features/appraisals/pages');
const spending = () => import('@/features/spending/pages');
const purchasing = () => import('@/features/purchasing/pages');
const payroll = () => import('@/features/payroll/pages');
const documents = () => import('@/features/documents/pages');
const news = () => import('@/features/news');
const assets = () => import('@/features/assets/pages');
const stock = () => import('@/features/stock/pages');
const tasks = () => import('@/features/tasks/pages');
const reports = () => import('@/features/reports/pages');
const auth = () => import('@/features/auth/pages');

export const router = createBrowserRouter([
  // Printed on every ID card, so this address must never change.
  { path: 'id/:code', errorElement: <PageError />, ...page(() => import('@/features/id-cards/check-page'), (m) => m.CardCheckPage) },
  {
    element: <AuthLayout />,
    errorElement: <PageError />,
    children: [
      { path: 'sign-in', ...page(auth, (m) => m.SignInPage) },
      { path: 'forgot-password', ...page(auth, (m) => m.ForgotPasswordPage) },
      { path: 'reset-password', ...page(auth, (m) => m.ResetPasswordPage) },
      { path: 'join', ...page(() => import('@/features/people/join-page'), (m) => m.JoinPage) },
      { path: 'activate', ...page(auth, (m) => m.ActivatePage) },
    ],
  },
  {
    element: <AppShell />,
    errorElement: <PageError />,
    children: [
      {
        errorElement: <PageError />,
        children: [
          { index: true, ...page(() => import('@/features/home/page'), (m) => m.HomePage) },
          { path: 'people', ...page(people, (m) => m.EmployeesPage, 'employees.view') },
          { path: 'people/:id', ...page(people, (m) => m.EmployeePage, 'employees.view') },
          { path: 'cards', ...page(() => import('@/features/cards/page'), (m) => m.CardsPage, 'cards.view') },
          { path: 'id-cards', ...page(idCards, (m) => m.IdCardsPage, 'cards.view') },
          { path: 'id-cards/printing', ...page(idCards, (m) => m.PrintingPage, 'cards.view') },
          { path: 'attendance', ...page(attendance, (m) => m.DailyPage, 'attendance.view') },
          { path: 'attendance/people/:id', ...page(attendance, (m) => m.PersonAttendancePage, 'attendance.view') },
          { path: 'attendance/corrections', ...page(attendance, (m) => m.CorrectionsPage, 'attendance.view') },
          { path: 'attendance/shifts', ...page(attendance, (m) => m.ShiftsPage, 'attendance.manage') },
          { path: 'leave', ...page(leave, (m) => m.LeavePage, 'leave.view') },
          { path: 'leave/away', ...page(leave, (m) => m.AwayPage, 'leave.view') },
          { path: 'leave/types', ...page(leave, (m) => m.LeaveTypesPage, 'leave.manage') },
          { path: 'doors', ...page(doors, (m) => m.DoorsPage, 'doors.view') },
          { path: 'doors/access', ...page(doors, (m) => m.AccessPage, 'doors.view') },
          { path: 'doors/activity', ...page(doors, (m) => m.ActivityPage, 'doors.view') },
          { path: 'doors/zones', ...page(doors, (m) => m.ZonesPage, 'doors.view') },
          { path: 'doors/hours', ...page(doors, (m) => m.HoursPage, 'doors.view') },
          { path: 'approvals', ...page(approvals, (m) => m.ApprovalsPage) },
          { path: 'approvals/rules', ...page(approvals, (m) => m.ApprovalRulesPage, 'approvals.manage') },
          { path: 'recruitment', ...page(recruitment, (m) => m.VacanciesPage, 'recruitment.view') },
          { path: 'recruitment/vacancies/:id', ...page(recruitment, (m) => m.VacancyPage, 'recruitment.view') },
          { path: 'recruitment/applicants', ...page(recruitment, (m) => m.ApplicantsPage, 'recruitment.view') },
          // Open to interviewers too. The server only shows them people they interview.
          { path: 'recruitment/applicants/:id', ...page(recruitment, (m) => m.ApplicantPage) },
          { path: 'appraisals', ...page(appraisals, (m) => m.AppraisalsPage, 'reviews.view') },
          { path: 'appraisals/:id', ...page(appraisals, (m) => m.AppraisalPage, 'reviews.view') },
          { path: 'spending', ...page(spending, (m) => m.ExpensesPage, 'expenses.view') },
          { path: 'spending/budgets', ...page(spending, (m) => m.BudgetsPage, 'budgets.view') },
          { path: 'spending/regular', ...page(spending, (m) => m.RegularPaymentsPage, 'finance.manage') },
          { path: 'spending/petty-cash', ...page(spending, (m) => m.PettyCashPage, 'finance.manage') },
          { path: 'spending/petty-cash/:id', ...page(spending, (m) => m.PettyBoxPage, 'finance.manage') },
          { path: 'spending/categories', ...page(spending, (m) => m.CategoriesPage, 'finance.manage') },
          { path: 'spending/projects', ...page(spending, (m) => m.ProjectsPage, 'finance.manage') },
          { path: 'spending/:id', ...page(spending, (m) => m.ExpensePage, 'expenses.view') },
          { path: 'purchasing/requests', ...page(purchasing, (m) => m.PurchaseRequestsPage, 'purchases.view') },
          { path: 'purchasing/requests/:id', ...page(purchasing, (m) => m.PurchaseRequestPage, 'purchases.view') },
          { path: 'purchasing/orders', ...page(purchasing, (m) => m.PurchaseOrdersPage, 'purchases.view') },
          { path: 'purchasing/orders/:id', ...page(purchasing, (m) => m.PurchaseOrderPage, 'purchases.view') },
          { path: 'purchasing/suppliers', ...page(purchasing, (m) => m.SuppliersPage, 'vendors.view') },
          { path: 'my-pay', ...page(payroll, (m) => m.MyPayPage, 'payslips.view') },
          { path: 'payroll', ...page(payroll, (m) => m.PayrollPage, 'payroll.view') },
          { path: 'payroll/salaries', ...page(payroll, (m) => m.SalariesPage, 'payroll.view') },
          { path: 'payroll/parts', ...page(payroll, (m) => m.PayPartsPage, 'payroll.view') },
          { path: 'payroll/:id', ...page(payroll, (m) => m.PayrollRunPage, 'payroll.view') },
          { path: 'documents', ...page(documents, (m) => m.DocumentsPage, 'documents.view') },
          { path: 'documents/:id', ...page(documents, (m) => m.DocumentPage, 'documents.view') },
          { path: 'news', ...page(news, (m) => m.NewsPage) },
          { path: 'calendar', ...page(news, (m) => m.CalendarPage) },
          { path: 'guides', ...page(news, (m) => m.GuidesPage) },
          { path: 'assets', ...page(assets, (m) => m.AssetsPage, 'assets.view') },
          { path: 'assets/categories', ...page(assets, (m) => m.AssetCategoriesPage, 'assets.manage') },
          { path: 'assets/:id', ...page(assets, (m) => m.AssetPage, 'assets.view') },
          { path: 'vehicles', ...page(assets, (m) => m.VehiclesPage, 'vehicles.view') },
          { path: 'vehicles/:id', ...page(assets, (m) => m.VehiclePage, 'vehicles.view') },
          { path: 'stock', ...page(stock, (m) => m.StockPage, 'stock.view') },
          { path: 'stock/history', ...page(stock, (m) => m.StockHistoryPage, 'stock.view') },
          { path: 'stock/items', ...page(stock, (m) => m.StockItemsPage, 'stock.manage') },
          { path: 'stock/stores', ...page(stock, (m) => m.StockStoresPage, 'stock.manage') },
          { path: 'stock/:id', ...page(stock, (m) => m.StockItemPage, 'stock.view') },
          { path: 'tasks', ...page(tasks, (m) => m.TasksPage, 'tasks.view') },
          { path: 'tasks/checklists', ...page(tasks, (m) => m.ChecklistsPage, 'tasks.manage') },
          { path: 'tasks/:id', ...page(tasks, (m) => m.TaskPage, 'tasks.view') },
          { path: 'reports', ...page(reports, (m) => m.ReportsPage, 'reports.view') },
          { path: 'reports/:key', ...page(reports, (m) => m.ReportPage, 'reports.view') },
          { path: 'offices', ...page(offices, (m) => m.OfficesPage, 'offices.view') },
          { path: 'offices/:id', ...page(offices, (m) => m.OfficePage, 'offices.view') },
          { path: 'organisation', ...page(structure, (m) => m.StructurePage, 'organisation.view') },
          { path: 'organisation/companies', ...page(structure, (m) => m.CompaniesPage, 'organisation.view') },
          { path: 'organisation/branches', ...page(structure, (m) => m.BranchesPage, 'organisation.view') },
          { path: 'organisation/locations', ...page(structure, (m) => m.LocationsPage, 'organisation.view') },
          { path: 'organisation/departments', ...page(structure, (m) => m.DepartmentsPage, 'organisation.view') },
          { path: 'organisation/positions', ...page(structure, (m) => m.PositionsPage, 'organisation.view') },
          { path: 'settings/users', ...page(users, (m) => m.UsersPage, 'users.view') },
          { path: 'settings/users/:id', ...page(users, (m) => m.UserPage, 'users.view') },
          { path: 'settings/roles', ...page(roles, (m) => m.RolesPage, 'roles.view') },
          { path: 'settings/roles/new', ...page(roles, (m) => m.NewRolePage, 'roles.manage') },
          { path: 'settings/roles/:id', ...page(roles, (m) => m.RolePage, 'roles.view') },
          { path: 'settings/audit-log', ...page(() => import('@/features/audit-log/page'), (m) => m.AuditLogPage, 'audit.view') },
          { path: 'settings/company', ...page(structure, (m) => m.CompanyProfilePage, 'organisation.manage') },
          { path: 'account', ...page(() => import('@/features/account/page'), (m) => m.AccountPage) },
          { path: 'notifications', ...page(() => import('@/features/notifications/page'), (m) => m.NotificationsPage) },
          { path: 'help', ...page(() => import('@/features/help/page'), (m) => m.HelpPage) },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
]);
