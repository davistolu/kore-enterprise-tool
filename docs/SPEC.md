


PROJECT: KORÈ ENTERPRISE
Enterprise Resource Planning & Internal Business Management Platform
Act as a principal software architect, senior full-stack engineer, enterprise product designer and technical lead.
Your task is to design and build Korè Enterprise, a comprehensive internal business management platform for managing the entire organisation from one centralised system.
This is intended to become the company's internal operating system, covering human resources, employee management, recruitment, access control, attendance, finances, expenditure, procurement, operations, documents, assets, payroll, communications and administration.
This is not a landing page, a simple admin dashboard or a UI prototype. Build a scalable, production-oriented application with a properly structured frontend, backend, database, authentication, authorisation and business logic.
Prioritise software architecture, maintainability, security, performance, usability and a consistent design system.
1. TECHNOLOGY STACK
Use the following technology stack.
Frontend

* React.js
* TypeScript
* Vite
* React Router
* Tailwind CSS
* shadcn/ui
* TanStack Query for server-state management
* Zustand for appropriate global client state
* React Hook Form
* Zod for validation
* Lucide React for icons
* Recharts for analytics and visualisations

The frontend must be a Single Page Application (SPA).
Do not use Next.js. This is a React SPA.
Backend

* Node.js
* TypeScript
* NestJS
* REST API architecture
* PostgreSQL
* Prisma ORM
* Redis for caching and appropriate background operations
* BullMQ for background jobs and scheduled tasks
* Swagger/OpenAPI for API documentation

Infrastructure

* S3-compatible object storage for documents and employee photographs.
* Email notification integration.
* WebSocket support for realtime notifications where appropriate.
* Docker for local development and deployment consistency.
* Environment-based configuration.

Use stable, compatible package versions.
Before introducing a new dependency, establish whether an existing dependency already provides the required functionality.
2. ARCHITECTURE AND DESIGN PATTERNS
Architectural quality is extremely important.
Do not build the application as one enormous collection of components, controllers or services.
Use a modular monolith architecture initially.
Organise the backend into independently maintainable business modules.
Required architectural patterns
Implement the following patterns where appropriate:

1. Modular architecture: Each business domain should have clearly defined boundaries.
2. Layered architecture: Separate controllers, services, repositories and data-access responsibilities.
3. Dependency injection: Use NestJS dependency injection correctly.
4. Repository pattern: Abstract database operations where it provides meaningful separation.
5. Service pattern: Keep business rules out of controllers.
6. DTO pattern: Validate and transform all incoming API requests.
7. Adapter pattern: Use adapters for external systems such as access-control hardware, email providers and storage.
8. Strategy pattern: Use interchangeable strategies for approval policies, access permissions and other variable business rules.
9. Observer/event-driven pattern: Use domain events for workflows involving multiple modules.
10. Factory pattern: Use where object creation involves meaningful complexity.
11. State machine principles: Model important processes such as recruitment, approvals, onboarding and employee offboarding with explicit states and valid transitions.

Avoid unnecessary abstractions. Apply design patterns when they solve actual architectural problems.
Backend structure
Use a structure similar to:
backend/
src/
common/
decorators/
filters/
guards/
interceptors/
middleware/
pipes/
utils/
config/
database/
modules/
auth/
users/
organisation/
employees/
departments/
recruitment/
onboarding/
attendance/
access-control/
id-cards/
leave-management/
finance/
expenses/
procurement/
payroll/
documents/
assets/
inventory/
operations/
communications/
notifications/
reports/
audit-logs/
settings/
app.module.ts/
main.ts/
prisma/
Each module should have its own clear responsibilities.
A typical module should contain:

* Controller
* Service
* Repository where appropriate
* DTOs
* Entities or domain models where appropriate
* Module definition
* Tests

Frontend structure
Organise the React application by business feature rather than putting everything into generic components folders.
Suggested structure:
frontend/
src/
app/
router/
providers/
layouts/
components/
ui/
shared/
data-display/
feedback/
forms/
features/
dashboard/
employees/
recruitment/
attendance/
access-control/
id-cards/
finance/
expenses/
procurement/
payroll/
documents/
assets/
inventory/
operations/
communications/
reports/
settings/
hooks/
lib/
services/
stores/
types/
utils/
Keep feature components close to their relevant business logic.
Avoid excessively large components. Extract reusable components and hooks.
3. DESIGN DIRECTION
The application must follow modern enterprise SaaS design patterns.
It should feel like a premium, carefully designed corporate management platform.
Do not create a generic AI-generated admin dashboard.
Design principles

* Desktop-first design.
* Professional enterprise interface.
* Clear information hierarchy.
* Consistent spacing and typography.
* Restrained use of colour.
* Strong data visualisation.
* Clean tables and structured layouts.
* Functional information density.
* Minimal unnecessary decoration.
* Predictable interaction patterns.
* Consistency across every module.

Brand direction
Use Korè's brand identity as inspiration.
Suggested visual direction:

* Forest green as the primary brand colour.
* Warm neutral backgrounds.
* White and subtle neutral surfaces.
* Dark, readable typography.
* Restrained green accents for active states and primary actions.
* Semantic colours for success, warning, danger and informational states.

Avoid:

* Excessive gradients.
* Glassmorphism everywhere.
* Oversized rounded cards.
* Excessive shadows.
* Decorative dashboard elements.
* Unnecessary animations.
* Random colours.
* Emojis as interface icons.

Application layout
Design a desktop-first interface with:
A. Sidebar navigation
A collapsible sidebar containing the major application modules.
It should support:

* Expanded and collapsed states.
* Grouped navigation.
* Active navigation indicators.
* Module icons.
* Nested navigation where necessary.
* Permission-aware menu visibility.

B. Top navigation bar
Include:

* Global search.
* Breadcrumb navigation.
* Notifications.
* Quick actions.
* Help/support access.
* User profile menu.
* Organisation/location selector where applicable.

C. Main content area
Use consistent page structures with:

* Page title.
* Page description.
* Primary action.
* Breadcrumbs.
* KPI summaries where useful.
* Filters.
* Search.
* Data tables.
* Pagination.
* Detail panels.
* Forms and dialogs.

Reusable interface components
Develop a consistent design system.
Include reusable:

* Data tables.
* Search components.
* Filter controls.
* Date pickers.
* Dropdowns.
* Command menus.
* Confirmation dialogs.
* Drawer panels.
* Modal forms.
* Tabs.
* Status badges.
* KPI cards.
* Activity timelines.
* Empty states.
* Loading skeletons.
* Error states.
* Pagination.
* File upload components.
* Avatar components.
* Notification components.
* Permission-aware action controls.

Use shadcn/ui as a foundation, but customise components to create a distinctive and consistent product.
Responsive behaviour
Desktop is the primary target.
Optimise layouts for large desktop monitors and standard laptop screens.
The application must still adapt gracefully to tablets and smaller screens. Do not attempt to turn the desktop interface into a mobile-first application.
4. APPLICATION MODULES
Build the following business modules.
MODULE 1: EXECUTIVE DASHBOARD
Create a central management dashboard.
It should provide an overview of the organisation.
Include:

* Total employees.
* Active employees.
* Employees on leave.
* Attendance overview.
* Recruitment pipeline.
* Monthly payroll obligations.
* Monthly expenditure.
* Pending expense approvals.
* Pending procurement requests.
* Outstanding tasks.
* Asset allocation.
* Upcoming events.
* Recent company activities.

Include appropriate charts and visualisations:

* Employee distribution by department.
* Monthly expenditure trends.
* Attendance trends.
* Recruitment funnel.
* Departmental headcount.
* Budget utilisation.

Provide date-range filters.
Dashboard content must be permission-aware. Different roles should see different information.
MODULE 2: HUMAN RESOURCES
Create a complete employee management system.
Employee management

* Employee registration.
* Employee profiles.
* Unique employee numbers.
* Employee photographs.
* Personal information.
* Contact information.
* Emergency contacts.
* Employment details.
* Department assignment.
* Job title.
* Reporting manager.
* Employment type.
* Employment history.
* Salary and compensation records.
* Employee documents.
* Employment status.

Employee lifecycle
Support:

* Pre-employment.
* Onboarding.
* Active employment.
* Probation.
* Leave.
* Suspension.
* Resignation.
* Termination.
* Offboarding.

Additional HR functionality

* Department management.
* Job position management.
* Leave requests.
* Leave balances.
* Leave approvals.
* Employee appraisals.
* Performance reviews.
* Disciplinary records.
* Employee benefits.
* Staff directory.
* Employment history.

Create a detailed employee profile page organised using tabs.
Suggested tabs:

* Overview.
* Personal Information.
* Employment.
* Attendance.
* Leave.
* Documents.
* Assets.
* Performance.
* Compensation.
* Activity History.

Sensitive sections must have restricted permissions.
MODULE 3: IDENTITY CARD MANAGEMENT
Create a dedicated ID card management subsystem.
Administrators and authorised HR personnel should be able to design, generate, print, activate and revoke employee identity cards.
ID card creation
Include:

* Customisable ID card templates.
* Company branding.
* Employee photograph.
* Employee name.
* Employee ID.
* Job title.
* Department.
* Issue date.
* Expiry date.
* QR code.
* Barcode.
* Optional emergency/contact information.

ID card functionality

* Individual ID card creation.
* Bulk ID card generation.
* ID card preview.
* Front and back designs.
* Print-ready PDF generation.
* Standard card dimensions.
* Card printing queue.
* Card replacement.
* Lost card reporting.
* Card activation.
* Card deactivation.
* Card revocation.
* ID card history.

Create an ID card editor with a realistic visual preview.
Support PDF export and layouts suitable for physical card printing.
Important hardware requirement
Design the system to support programmable physical access cards.
Potential technologies include:

* RFID.
* NFC.
* MIFARE-compatible cards.
* Supported smart cards.

Do not assume that every card or reader uses the same protocol.
Create a hardware abstraction layer with an adapter-based architecture.
The application should support future integration with:

* USB card readers/writers.
* RFID/NFC card programmers.
* Physical access readers.
* Third-party access-control systems.

Create interfaces for:

* Card reading.
* Card writing.
* Card identification.
* Card validation.
* Card activation and revocation.
* Access event reception.

Until actual hardware specifications and SDKs are available, implement a clearly labelled simulator/demo adapter.
Do not claim that simulated card programming is real hardware programming.
MODULE 4: ACCESS CONTROL
Build an access management system for controlling employee access to company premises and restricted areas.
Features

* Access points management.
* Office locations.
* Restricted areas.
* Access groups.
* Employee access assignments.
* Access schedules.
* Temporary access.
* Access request approvals.
* Access card activation.
* Access card revocation.
* Access event logs.
* Denied access logs.
* Lost card management.

Example access permissions:

* Main office.
* Executive office.
* Finance department.
* Server room.
* Storage facility.
* Restricted records room.

Support permissions based on:

* Employee.
* Department.
* Position.
* Access group.
* Location.
* Time schedule.

Create an access-control dashboard showing:

* Recent access events.
* Active cards.
* Deactivated cards.
* Access denials.
* Access points.
* Employees currently recorded as inside the premises, where compatible hardware supports this information.

Implement a clear architecture for integrating real access-control hardware later.
Never expose hardware credentials or administrative access keys to the frontend.
MODULE 5: ATTENDANCE MANAGEMENT
Integrate attendance with employee identities and the access-control subsystem.
Features

* Clock-in.
* Clock-out.
* Attendance records.
* Late arrival detection.
* Early departure detection.
* Break tracking.
* Overtime tracking.
* Absence tracking.
* Attendance correction requests.
* Attendance approvals.
* Attendance reports.
* Monthly summaries.
* Department attendance.

Support multiple attendance methods:

* RFID/NFC cards.
* Biometric integrations in the future.
* Administrator-recorded attendance.
* Web-based attendance where authorised.

Include:

* Daily attendance overview.
* Attendance calendar.
* Employee attendance history.
* Late arrival reports.
* Absence reports.
* Attendance exports.

The system should be able to distinguish between a physical access event and an attendance event. An employee entering the building should not automatically be considered clocked in unless the configured attendance policy says so.
MODULE 6: RECRUITMENT
Build an applicant tracking system.
Features

* Job vacancy creation.
* Recruitment approvals.
* Job descriptions.
* Application management.
* Applicant profiles.
* CV uploads.
* Supporting document uploads.
* Application screening.
* Shortlisting.
* Interview scheduling.
* Interview feedback.
* Assessment management.
* Candidate communication.
* Offer letters.
* Rejection management.
* Hiring approval.

Recruitment pipeline:
Applied → Screening → Shortlisted → Interview → Assessment → Offer → Hired
Allow recruitment teams to configure pipeline stages where appropriate.
Create:

* Recruitment dashboard.
* Vacancy listing.
* Applicant database.
* Applicant detail page.
* Candidate evaluation interface.
* Recruitment analytics.

Plan for a public careers portal integration in the future.
MODULE 7: FINANCE AND EXPENDITURE
Build an internal financial administration module.
Expense management

* Expense submissions.
* Expense categories.
* Expense descriptions.
* Receipts and attachments.
* Department allocation.
* Project allocation.
* Expense approval.
* Reimbursement requests.
* Payment status.
* Expense history.

Approval workflow
Example:
Employee submission → Department manager review → Finance verification → Authorised approval → Payment recording.
Support configurable approval workflows based on:

* Expense category.
* Amount.
* Department.
* Requester role.
* Organisation policy.

Financial administration

* Expense tracking.
* Departmental budgets.
* Budget allocation.
* Budget utilisation.
* Recurring expenses.
* Vendor payments.
* Petty cash.
* Reimbursements.
* Financial summaries.
* Expenditure reports.

Differentiate between:

* Requested expenditure.
* Approved expenditure.
* Paid expenditure.
* Rejected expenditure.
* Pending expenditure.

Include exportable reports.
Do not represent this module as a fully fledged accounting system unless accounting functionality is explicitly implemented.
MODULE 8: PROCUREMENT
Build a procurement management system.
Features:

* Purchase requests.
* Procurement approvals.
* Vendor directory.
* Vendor profiles.
* Vendor documents.
* Quotations.
* Purchase orders.
* Goods received records.
* Procurement history.
* Payment tracking.
* Procurement reports.

Support a request-to-purchase workflow with configurable approvals.
MODULE 9: DOCUMENT MANAGEMENT
Build an internal corporate document repository.
Features:

* Central document storage.
* Folder management.
* Department folders.
* Employee folders.
* Document uploads.
* File previews where supported.
* Document categorisation.
* Document versioning.
* Document sharing.
* Access permissions.
* Expiry reminders.
* Approval workflows.
* Download history.
* Audit logs.

Document classifications:

* Public.
* Internal.
* Confidential.
* Restricted.

Support common document formats, including:

* PDF.
* DOCX.
* XLSX.
* PPTX.
* PNG.
* JPG.
* Other approved formats.

Use S3-compatible storage rather than storing uploaded files directly in the relational database.
Implement file type validation, upload size limits, access checks and secure download handling.
MODULE 10: ASSET MANAGEMENT
Build a company asset management system.
Features:

* Asset registration.
* Asset categories.
* Asset identification numbers.
* Serial numbers.
* Purchase information.
* Acquisition dates.
* Asset value.
* Asset condition.
* Assigned employee.
* Assigned department.
* Current location.
* Asset transfer.
* Asset return.
* Maintenance history.
* Damage reports.
* Lost asset reports.
* Disposal records.

Example assets:

* Laptops.
* Desktop computers.
* Monitors.
* Phones.
* Furniture.
* Printers.
* Networking equipment.
* Vehicles.
* Office equipment.

An employee profile should show all assets currently assigned to that employee.
Support QR/barcode asset tagging.
MODULE 11: INVENTORY
Build an inventory management subsystem.
Features:

* Inventory items.
* Categories.
* Stock levels.
* Warehouses and storage locations.
* Stock movements.
* Stock transfers.
* Stock adjustments.
* Stock issuance.
* Stock returns.
* Low-stock alerts.
* Inventory history.
* Stock valuation where appropriate.

Maintain a reliable movement history rather than only overwriting current stock quantities.
MODULE 12: PAYROLL AND COMPENSATION
Build a restricted payroll management module.
Features:

* Employee salary structures.
* Salary components.
* Allowances.
* Bonuses.
* Deductions.
* Payroll periods.
* Payroll processing.
* Payroll approval.
* Payslip generation.
* Payroll history.
* Payment status.
* Payroll reports.

Keep payroll permissions separate from general HR permissions.
Ensure salary information is never returned to unauthorised users through API responses.
Design the payroll module so that payment provider integrations can be added later.
Do not execute actual salary transfers without an explicitly configured and authorised payment integration.
MODULE 13: OPERATIONS AND ADMINISTRATION
Build an internal operations management module.
Features:

* Task management.
* Departmental tasks.
* Task assignments.
* Deadlines.
* Priority levels.
* Operational requests.
* Maintenance requests.
* Incident reporting.
* Office management.
* Company vehicle management.
* Vendor coordination.
* Operational checklists.
* Process tracking.
* Departmental activity.

Support assignment, progress tracking and escalation.
MODULE 14: COMMUNICATIONS
Build an internal communication centre.
Features:

* Company announcements.
* Department announcements.
* Internal notifications.
* Company calendar.
* Events.
* Meeting schedules.
* Policy updates.
* Read acknowledgements.
* Employee notifications.
* Internal knowledge base.

Support notification delivery through:

* In-app notifications.
* Email.
* Future push notification integration.

MODULE 15: REPORTS AND ANALYTICS
Create a central reporting area.
Allow authorised users to generate reports for:

* HR.
* Attendance.
* Recruitment.
* Expenditure.
* Payroll.
* Assets.
* Inventory.
* Procurement.
* Operations.
* Access control.

Include:

* Date-range filters.
* Department filters.
* Location filters.
* Status filters.
* Export to CSV.
* Export to PDF.
* Appropriate charts and summary statistics.

Respect permissions when generating and exporting reports.
MODULE 16: ORGANISATION AND SYSTEM SETTINGS
Create organisation-wide configuration settings.
Features:

* Company profile.
* Organisation structure.
* Departments.
* Branches.
* Office locations.
* Job positions.
* Employment types.
* Leave policies.
* Attendance policies.
* Expense categories.
* Approval workflows.
* ID card templates.
* Access-control configuration.
* Notification preferences.
* User management.
* Roles and permissions.
* System integrations.

Design the organisation structure to support multiple branches, business entities and subsidiaries.
5. AUTHENTICATION AND ROLE-BASED ACCESS CONTROL
Security must be implemented from the beginning.
Create a robust authentication and authorisation system.
Authentication

* Login.
* Logout.
* Session management.
* Password reset.
* Password change.
* Account activation.
* Account suspension.
* Multi-factor authentication readiness.
* Secure token/session handling.

Use secure HttpOnly cookies for authentication where appropriate. Never store sensitive authentication tokens in localStorage.
Roles
Create configurable roles, including:

* Super Administrator.
* CEO.
* Executive.
* HR Administrator.
* HR Manager.
* Finance Administrator.
* Finance Manager.
* Operations Manager.
* Department Manager.
* IT Administrator.
* Recruitment Officer.
* Procurement Officer.
* Employee.

Permission structure
Implement granular permissions.
Examples:
employees.view
employees.create
employees.update
employees.delete
employees.export
payroll.view
payroll.create
payroll.approve
payroll.export
expenses.view
expenses.create
expenses.approve
expenses.reject
documents.view
documents.upload
documents.download
documents.delete
access_control.view
access_control.manage
access_control.revoke
Do not depend on frontend checks for security.
Implement permission enforcement on the backend using NestJS guards and appropriate decorators.
The frontend should use permissions to control navigation, page visibility and available actions.
An employee should only access their own personal records unless explicitly granted additional permissions.
6. CROSS-MODULE AUTOMATION
The platform should behave like one interconnected business system.
Build event-driven workflows for important organisational processes.
Example: Employee onboarding
When a new employee is successfully onboarded:

1. Create their employee profile.
2. Assign an employee identification number.
3. Assign a department and reporting manager.
4. Generate onboarding tasks.
5. Create their employee document folder.
6. Initiate ID card generation.
7. Allow access permissions to be assigned.
8. Record their equipment requirements.
9. Notify relevant departments.

Example: Employee offboarding
When an employee is leaving:

1. Initiate an offboarding workflow.
2. Record the departure information.
3. Revoke or schedule revocation of their access card.
4. Deactivate relevant access permissions.
5. Initiate asset recovery.
6. Process outstanding leave and payroll records.
7. Restrict account access according to policy.
8. Archive relevant employment records.
9. Record the complete offboarding history.

Example: Expense approval
When an expense is submitted:

1. Notify the appropriate manager.
2. Validate the approval chain.
3. Record approval or rejection.
4. Notify finance when necessary.
5. Update budget utilisation.
6. Record payment once completed.
7. Maintain an audit trail.

These workflows must be reliable, traceable and resistant to duplicate processing.
7. DATABASE DESIGN
Use PostgreSQL and Prisma.
Design a properly normalised relational database.
Establish appropriate relationships and constraints for the following core entities:

* User.
* Role.
* Permission.
* UserRole.
* Organisation.
* Subsidiary.
* Branch.
* Location.
* Department.
* Position.
* Employee.
* EmploymentHistory.
* EmployeeDocument.
* EmployeeEmergencyContact.
* LeaveRequest.
* LeaveBalance.
* AttendanceRecord.
* AttendanceDevice.
* AccessPoint.
* AccessGroup.
* AccessAssignment.
* AccessEvent.
* AccessCard.
* IDCardTemplate.
* RecruitmentVacancy.
* Applicant.
* Application.
* Interview.
* InterviewEvaluation.
* Expense.
* ExpenseCategory.
* ExpenseApproval.
* Budget.
* Vendor.
* PurchaseRequest.
* PurchaseOrder.
* PayrollPeriod.
* Payslip.
* SalaryComponent.
* Document.
* DocumentVersion.
* Folder.
* Asset.
* AssetAssignment.
* AssetMaintenance.
* InventoryItem.
* InventoryLocation.
* StockMovement.
* Task.
* Announcement.
* Notification.
* AuditLog.

This is a starting point, not a requirement to create unnecessary tables.
Use appropriate:

* Foreign keys.
* Unique constraints.
* Indexes.
* Transactions.
* Enum types where appropriate.
* Created and updated timestamps.
* Soft deletion where justified.
* Historical records for important business events.

Do not use JSON fields as a substitute for proper relational modelling when the data requires relationships, validation or querying.
Maintain migration files.
8. AUDIT LOGGING AND SECURITY
Every sensitive administrative action must be traceable.
Audit important events such as:

* Employee record changes.
* Salary modifications.
* Permission changes.
* Access card activation and revocation.
* Access permission changes.
* Expense approvals.
* Payroll approvals.
* Document access and deletion.
* Asset transfers.
* Account suspension.
* Administrative configuration changes.

Audit records should capture:

* Actor.
* Action.
* Target entity.
* Target identifier.
* Timestamp.
* Relevant changes.
* Request metadata where appropriate.

Do not allow ordinary users or administrators to modify or delete audit history through the application.
Also implement:

* Rate limiting.
* Input validation.
* Secure file uploads.
* Protection against common web vulnerabilities.
* Proper error handling.
* Secure password hashing.
* Secret management.
* Session expiry.
* API access controls.
* Appropriate database transaction handling.

Never expose sensitive employee, financial, payroll or authentication information through logs.
9. DATA TABLE AND FORM STANDARDS
All major business modules should follow consistent interaction patterns.
Tables
Support:

* Search.
* Sorting.
* Pagination.
* Filters.
* Column visibility.
* Row selection.
* Bulk actions.
* Status indicators.
* Export where authorised.
* Loading states.
* Empty states.
* Error states.

Do not fetch unlimited records to the frontend. Use server-side pagination and filtering for large datasets.
Forms
All forms should have:

* Clear labels.
* Helpful descriptions.
* Proper validation.
* Required field indicators.
* Loading states.
* Error messages.
* Success feedback.
* Confirmation for destructive operations.

Use React Hook Form and Zod where appropriate.
Detail pages
Use consistent detail page patterns with:

* Page header.
* Primary and secondary actions.
* Status indicators.
* Information sections.
* Tabs.
* Activity history.
* Related records.

Prefer drawers for quick operations and dedicated pages for complex workflows.
10. DEVELOPMENT REQUIREMENTS
This is a real implementation task.
Follow these instructions throughout development.
Before writing code

1. Inspect the existing project and its directory structure.
2. Identify existing dependencies and reusable components.
3. Understand the current application state.
4. Identify existing conventions.
5. Create an implementation plan.
6. Establish the architecture before implementing features.

If the repository is empty, scaffold the application using the specified stack.
If an existing application is present, preserve working functionality and avoid unrelated changes.
Implementation principles

* Use TypeScript throughout.
* Avoid `any` wherever possible.
* Keep components small and reusable.
* Keep business logic out of UI components.
* Do not duplicate API logic.
* Use a centralised typed API client.
* Handle loading, error and empty states.
* Use proper error boundaries.
* Use reusable validation schemas.
* Keep environment variables out of source control.
* Use meaningful naming conventions.
* Write maintainable code.
* Avoid unnecessary dependencies.
* Avoid giant files.
* Document complex business logic.

Backend requirements

* Version the API, for example `/api/v1`.
* Use DTO validation.
* Use global exception handling.
* Implement authentication guards.
* Implement permission guards.
* Use database transactions for multi-step critical operations.
* Document endpoints with Swagger.
* Add unit tests for business services.
* Add integration tests for important workflows.

Frontend requirements

* Use a centralised routing structure.
* Create protected routes.
* Use reusable permission hooks.
* Use TanStack Query for server-state management.
* Avoid unnecessary global state.
* Create reusable page layouts.
* Implement proper query invalidation.
* Provide consistent notifications and feedback.
* Avoid hardcoded application data in production functionality.

Testing
Implement:

* Backend unit tests.
* API integration tests.
* Frontend component tests where valuable.
* Critical workflow tests.
* Authentication and permission tests.

Ensure the application builds successfully.
Run available linting, type checking and tests before considering a development phase complete.
11. SEED DATA AND DEMONSTRATION ENVIRONMENT
Provide realistic development seed data.
Include:

* A sample organisation.
* Multiple departments.
* Sample employee records.
* Multiple user roles.
* Sample recruitment vacancies.
* Sample applicants.
* Attendance records.
* Expense requests.
* Procurement records.
* Company assets.
* Inventory items.
* Announcements.
* Access-control events.

Create development login accounts for testing different permission levels.
Document the development credentials and clearly indicate that they are not production credentials.
Do not use fake hardcoded metrics in the actual application dashboard. Dashboard metrics should come from the backend and database, even when using seeded development data.
12. IMPLEMENTATION ROADMAP
This is a large enterprise application. Do not attempt to implement every module in one enormous coding operation.
Build incrementally using functional vertical slices.
Phase 1: Foundation

* Project setup.
* Frontend architecture.
* Backend architecture.
* Database configuration.
* Authentication.
* RBAC.
* Organisation management.
* Application layout.
* Design system.
* Audit logging foundation.

Phase 2: Core HR

* Employee management.
* Departments.
* Employee profiles.
* Employee lifecycle.
* Leave management.
* Employee documents.

Phase 3: Identity and attendance

* ID card management.
* ID card templates.
* PDF generation.
* Card lifecycle management.
* Access-control architecture.
* Hardware simulator.
* Attendance management.

Phase 4: Recruitment

* Vacancies.
* Applicant management.
* Recruitment pipeline.
* Interviews.
* Evaluations.
* Hiring and onboarding.

Phase 5: Finance

* Expenditure.
* Approvals.
* Budgets.
* Procurement.
* Payroll.

Phase 6: Company administration

* Document management.
* Asset management.
* Inventory.
* Operations.
* Internal communications.

Phase 7: Analytics

* Executive dashboard.
* Reports.
* Data exports.
* Cross-module analytics.
* Advanced automation.

Each phase must result in working, integrated functionality rather than isolated UI screens.
Maintain working functionality as you progress.
13. EXPECTED DELIVERABLES
The final system should include:

1. A complete React SPA.
2. A Node.js backend.
3. A PostgreSQL database.
4. Prisma schema and migrations.
5. Authentication and RBAC.
6. A reusable design system.
7. Functional business modules.
8. REST API documentation.
9. Seed data.
10. Automated tests.
11. Environment configuration examples.
12. Docker configuration.
13. A comprehensive README.
14. Deployment documentation.

Include clear setup instructions for running both frontend and backend.
14. IMPORTANT EXECUTION RULES
These rules are mandatory.

1. Do not build a generic admin template and simply rename its sections.
2. Do not create static dashboard screens with non-functional buttons.
3. Do not use hardcoded data as a replacement for actual backend integration.
4. Do not place the entire application in a few large files.
5. Do not bypass authentication or backend permission checks.
6. Do not expose confidential employee, payroll or financial information.
7. Do not pretend hardware integrations are functional when only simulated.
8. Do not sacrifice architectural quality to generate more screens quickly.
9. Do not introduce microservices unnecessarily.
10. Do not break existing working functionality.
11. Do not silently ignore errors or failed operations.
12. Do not mark features complete until their critical workflows work.

When a third-party integration requires credentials, hardware specifications or external services that have not been provided, build the integration interface, document the missing requirements and provide an appropriate development simulator.
Make reasonable engineering decisions without constantly stopping for minor clarifications.
15. FIRST TASK
Begin by inspecting the existing repository.
Then:

1. Report the current project structure and existing technologies.
2. Identify whether you are working with an existing application or an empty repository.
3. Propose the final project directory structure.
4. Establish the database schema strategy.
5. Establish the frontend and backend architecture.
6. Identify the foundational dependencies.
7. Create a practical implementation plan.

After completing the assessment, begin implementing Phase 1.
Do not just return an architectural proposal. Start building the application.
The goal is to deliver a coherent, scalable and production-oriented enterprise management platform that can grow with Korè as the organisation expands.



ADDITIONAL REQUIREMENT: HARDWARE, DEVICE AND INTERNAL SERVER INTEGRATION
This requirement is mandatory.
Korè Enterprise must be architected to communicate with external physical devices, local network infrastructure, on-premises servers and third-party hardware systems.
Do not design the application as a browser-only system that assumes every device can be accessed directly through a web browser.
The platform must support a hybrid architecture combining:

1. Cloud-hosted application services.
2. Local office network infrastructure.
3. On-premises servers.
4. Physical access-control devices.
5. RFID/NFC card readers and writers.
6. ID card printers.
7. Attendance terminals.
8. Network-connected devices.
9. External APIs and third-party systems.

1. HARDWARE INTEGRATION ARCHITECTURE
Introduce a dedicated Hardware Integration Layer.
This layer should provide a standardised interface between Korè Enterprise and connected physical devices.
The architecture should support different manufacturers and communication protocols without requiring changes to the core business logic.
Use an adapter-based architecture.
Suggested structure:
backend/
src/
modules/
hardware/
adapters/
access-control/
card-readers/
card-writers/
id-printers/
attendance-devices/
biometric-devices/
network-devices/
drivers/
protocols/
services/
interfaces/
events/
dto/
hardware.module.ts
Each device integration should implement a standard interface where appropriate.
Examples:

* connect()
* disconnect()
* getStatus()
* getDeviceInformation()
* readCard()
* writeCard()
* printCard()
* receiveAccessEvent()
* syncDevice()
* executeCommand()

Not every device supports every operation. Use capability-based interfaces instead of forcing every device to implement unsupported methods.
2. LOCAL HARDWARE BRIDGE / DEVICE AGENT
A critical requirement is the ability to communicate with devices connected to the company's local network or physically connected to office computers.
Create a lightweight local application called:
Korè Device Bridge
This should be a separate Node.js/TypeScript service that can run on:

* Windows computers.
* Linux computers.
* macOS computers.
* Dedicated office mini-PCs or servers.

Its purpose is to connect local hardware to Korè Enterprise securely.
The Device Bridge should support:

* USB-connected card readers.
* USB-connected card writers.
* ID card printers.
* Network-connected access-control devices.
* Attendance terminals.
* Supported biometric devices.
* Local network devices.
* Other compatible peripherals.

Communication architecture
The central Korè backend should communicate with registered Device Bridge instances through secure authenticated connections.
Prefer an outbound connection initiated by the local agent using secure WebSockets or another appropriate persistent connection.
This avoids requiring inbound internet access or publicly exposing office devices.
The architecture should support:

* Device registration.
* Device authentication.
* Device discovery where appropriate.
* Device status monitoring.
* Command dispatch.
* Command acknowledgements.
* Device event reporting.
* Connection health monitoring.
* Reconnection after network interruptions.
* Local command queuing.
* Event synchronisation.
* Device logs.

The Device Bridge must not blindly execute arbitrary commands received from the backend.
Implement a restricted command registry with device-specific permissions and validation.
All commands must be authenticated, authorised and auditable.
Offline support
The Device Bridge should continue operating during temporary internet interruptions where practical.
For example:

* Queue attendance events locally.
* Store access events temporarily.
* Retry failed synchronisation.
* Maintain device health information.
* Synchronise pending events when connectivity returns.

Use a persistent local storage mechanism such as SQLite where appropriate.
Prevent duplicate event processing through unique event identifiers and idempotent backend operations.
3. ID CARD PRINTER INTEGRATION
Support direct integration with physical employee ID card printers.
Potential manufacturers include:

* Zebra.
* Evolis.
* HID Fargo.
* Magicard.
* Entrust.

Do not assume that every printer uses the same driver, SDK or printing protocol.
Create manufacturer-specific printer adapters.
Printer functionality

* Detect connected printers.
* Retrieve printer information.
* Check printer availability.
* Check printing status.
* Check supported card dimensions.
* Submit print jobs.
* Monitor print job status where supported.
* Handle printing failures.
* Retry failed jobs safely.
* Maintain print history.
* Support front and back printing where available.
* Support colour and monochrome printing.
* Support compatible card encoding capabilities where available.

Printing workflow

1. HR selects an employee.
2. HR chooses an ID card template.
3. The application generates a print-ready card.
4. HR previews the card.
5. HR submits the print request.
6. The backend creates a print job.
7. The Device Bridge receives the job.
8. The local printer processes it.
9. The printer status is reported.
10. Korè Enterprise updates the job status.

Create a print queue interface showing:

* Pending.
* Processing.
* Completed.
* Failed.
* Cancelled.

Do not rely exclusively on browser printing for production ID card printing.
Use native printer integration through the Device Bridge.
4. RFID/NFC CARD PROGRAMMING
Support physical card reading and writing through compatible hardware.
Potential technologies include:

* NFC.
* RFID.
* MIFARE Classic.
* MIFARE DESFire.
* ISO/IEC 14443-compatible cards.
* Other supported smart card technologies.

Important:
Different cards have different security models, memory structures and authentication mechanisms.
Do not assume that all RFID cards are programmable in the same way.
Create manufacturer- and protocol-specific adapters.
Card management capabilities

* Detect card reader.
* Read supported card identifiers.
* Identify card technology where possible.
* Validate card compatibility.
* Write authorised card data.
* Verify written data where supported.
* Associate cards with employees.
* Activate cards.
* Deactivate cards.
* Replace lost cards.
* Maintain card lifecycle history.

Use secure card credential management.
Never expose cryptographic keys, card master keys or sensitive authentication material in the frontend.
Do not treat a card's public UID as sufficient authentication for high-security access control.
Prefer secure credential technologies and challenge-response authentication where supported by the selected hardware.
5. ACCESS CONTROL HARDWARE INTEGRATION
The system should support integration with physical door access-control infrastructure.
Potential hardware categories:

* RFID/NFC door readers.
* Electronic door controllers.
* Network access-control panels.
* Magnetic locks.
* Electric strikes.
* Attendance terminals.
* Biometric access terminals.
* Exit buttons.
* Door contact sensors.

Support integration through manufacturer SDKs, documented APIs and supported network protocols.
Potential integration approaches:

* REST APIs.
* WebSockets.
* TCP/IP.
* MQTT.
* Vendor SDKs.
* Wiegand or OSDP through compatible controller hardware.
* Local network communication.

Do not assume that the browser or central cloud backend can directly communicate with every physical device.
Where necessary, communication must happen through Korè Device Bridge or a local hardware gateway.
Access control functionality

* Register access-control devices.
* Assign devices to office locations.
* Configure access points.
* Assign employee access permissions.
* Synchronise authorised credentials.
* Receive access events.
* Monitor device health.
* Detect denied access.
* Revoke access remotely.
* Manage access schedules.
* Support temporary access.

Critical security rule:
Door controllers must enforce access decisions locally wherever supported. Do not make physical door unlocking dependent on a cloud request succeeding every time.
The system must support secure local access policies and synchronisation with the central platform.
6. ATTENDANCE TERMINAL INTEGRATION
Support physical attendance devices.
Potential integrations include:

* RFID attendance terminals.
* NFC attendance terminals.
* Fingerprint scanners.
* Facial recognition attendance terminals.
* Biometric time clocks.

Create a unified attendance-device interface.
The system should receive attendance events from supported devices and map them to employee records.
Support:

* Device registration.
* Device synchronisation.
* Employee credential synchronisation.
* Clock-in events.
* Clock-out events.
* Attendance event processing.
* Duplicate detection.
* Offline event synchronisation.
* Device health monitoring.

Biometric information must receive additional privacy and security protections.
Where possible, process biometric verification on the device itself and avoid transferring raw biometric templates to Korè Enterprise.
7. INTERNAL SERVERS AND ON-PREMISES INFRASTRUCTURE
Korè Enterprise must support internal company servers.
The architecture should allow the company to run selected infrastructure inside its office network.
Support:

* Internal application servers.
* Internal database servers.
* Local file storage.
* Local device gateways.
* Internal APIs.
* Network-attached storage.
* Local backup systems.
* Private network services.

Deployment architecture
Support two deployment configurations.
A. Cloud deployment
The primary application and database run on cloud infrastructure.
Local office devices communicate through registered Korè Device Bridge instances.
B. Hybrid deployment
The central application can run in the cloud while selected services operate on internal servers.
These may include:

* Local device integration services.
* Local document caching.
* Internal file services.
* Local attendance event processing.
* Internal network integrations.

Design the system so it can eventually support a fully on-premises deployment if required.
Internal server management
Create an infrastructure management area within system administration.
It should display registered infrastructure components:

* Servers.
* Device Bridges.
* Local gateways.
* Network-connected devices.
* Storage services.
* Internal APIs.

Display:

* Hostname.
* Server identifier.
* IP address where authorised.
* Operating system.
* Software version.
* Last heartbeat.
* Connection status.
* CPU usage where supported.
* Memory usage where supported.
* Storage utilisation where supported.
* Service health.
* Recent errors.

Important: Do not build an unrestricted remote administration tool.
Infrastructure monitoring and operational management must be separated from privileged operating-system administration.
Do not expose server SSH credentials, root passwords or unrestricted shell execution through the web dashboard.
8. DEVICE REGISTRY AND MANAGEMENT DASHBOARD
Create a dedicated Hardware & Infrastructure section in the application.
Suggested navigation:
Hardware & Infrastructure

* Overview
* Registered Devices
* Access Control Devices
* Card Readers & Writers
* ID Card Printers
* Attendance Terminals
* Device Bridges
* Internal Servers
* Device Events
* Print Jobs
* Device Logs
* Integration Settings

Device registration
Each device should have:

* Unique device identifier.
* Device name.
* Manufacturer.
* Model.
* Serial number.
* Device category.
* Device location.
* Assigned department.
* Connection type.
* IP address where applicable.
* Integration adapter.
* Capabilities.
* Current status.
* Last heartbeat.
* Registration date.

Device status
Use standard statuses:

* Online.
* Offline.
* Connecting.
* Disconnected.
* Error.
* Maintenance.
* Unregistered.

Provide filters, search and device detail pages.
9. SECURITY REQUIREMENTS FOR DEVICE COMMUNICATION
Treat device communication as a sensitive security boundary.
Implement:

* Device identity verification.
* Mutual TLS where supported and appropriate.
* Secure WebSocket communication.
* Short-lived authentication credentials.
* Device-specific permissions.
* Credential rotation.
* Encrypted communications.
* Command validation.
* Audit logging.
* Connection monitoring.
* Replay protection.
* Rate limiting.
* Secure event ingestion.

Every registered Device Bridge should have an independent identity.
Revoking a Device Bridge must immediately prevent it from receiving new authorised commands.
Do not expose internal network devices directly to the public internet.
Do not allow arbitrary IP addresses, ports or shell commands to be entered and executed by ordinary administrators.
10. HARDWARE SIMULATOR AND DEVELOPMENT ENVIRONMENT
Actual hardware may not be available during initial development.
Therefore, create simulator adapters for:

* RFID card readers.
* RFID card writers.
* NFC readers.
* ID card printers.
* Access-control panels.
* Attendance terminals.
* Device Bridge instances.

The simulator should support realistic workflows.
For example:

* Simulate reading an employee card.
* Simulate programming a supported test card.
* Simulate successful and failed printing.
* Simulate an access-granted event.
* Simulate an access-denied event.
* Simulate attendance clock-in and clock-out.
* Simulate device disconnection.
* Simulate reconnection.
* Simulate offline event synchronisation.

Clearly distinguish simulated devices from real hardware in the UI.
Never represent simulated functionality as a successful physical hardware integration.
11. INTEGRATION DOCUMENTATION
Provide dedicated documentation for connecting actual hardware.
Include:

* Supported hardware architecture.
* Device Bridge installation instructions.
* Windows installation instructions.
* Linux installation instructions.
* macOS installation instructions.
* Device driver requirements.
* Printer SDK integration.
* RFID/NFC SDK integration.
* Access-control controller integration.
* Local network configuration.
* Firewall requirements.
* Device registration.
* Troubleshooting.
* Security configuration.

Use a plugin/adapter architecture so additional hardware manufacturers can be integrated without rewriting the core application.
12. IMPLEMENTATION REQUIREMENT
Implement the Device Bridge as a separately deployable Node.js/TypeScript application.
Do not place all hardware communication logic inside the React SPA.
The React frontend should communicate with the central backend.
The central backend should manage device registration, permissions, commands, jobs and event processing.
The Device Bridge should handle local hardware communication.
The architecture should look like:
React SPA
|
| HTTPS / REST API
|
Korè Enterprise Backend
|
| Secure WebSocket / MQTT
|
Korè Device Bridge
|
| USB / TCP/IP / SDK / Serial
|
Physical Hardware
For hybrid infrastructure:
Korè Enterprise Backend
|
| Secure internal API communication
|
Korè Internal Infrastructure
|
| Local network
|
Office Servers / NAS / Local Devices
Build this architecture as a first-class part of the application, not as an afterthought.


AND MANY MORE HELPFUL TOOLS AND FEATURES. CREATE A NEW FOLDER AND STORE THE BACKEND AND FRONTEND THERE