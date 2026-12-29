KORÈ ENTERPRISE
Hybrid Cloud, Local Server, Attendance & Physical Access Control Architecture
You are continuing development of Korè Enterprise, an internal enterprise management platform.
An earlier master prompt already established the core application requirements, technology stack, design patterns, modules and development standards.
This prompt introduces a major architectural update.
Do not restart the project. Do not discard existing implementations. Do not unnecessarily restructure working modules. Inspect the existing codebase, understand the current implementation and integrate these requirements into the existing architecture.
The objective is to transform Korè Enterprise into a hybrid cloud and on-premises enterprise management system.
1. NEW SYSTEM ARCHITECTURE
Korè Enterprise will operate across two environments:

1. Korè Enterprise Cloud.
2. Korè Local Server.

There will also be a separate hardware communication service called Korè Device Bridge.
These components must communicate securely while remaining independently deployable.
A. KORÈ ENTERPRISE CLOUD
The cloud application remains the central company management platform.
Technology:

* React
* TypeScript
* Vite
* Node.js
* NestJS
* PostgreSQL
* Prisma ORM

The cloud application is responsible for:

* Human Resources.
* Employee management.
* Recruitment.
* Payroll.
* Finance.
* Expenditure management.
* Procurement.
* Document management.
* Asset management.
* Inventory.
* Executive reporting.
* Organisation management.
* User accounts and permissions.
* Employee ID generation.
* Employee ID card design and management.
* Attendance reporting.
* Access policy management.
* Local server management.
* Device and infrastructure monitoring.

The cloud backend remains the central source of truth for company-wide employee records, organisational structure, financial records, HR information and access policies.
B. KORÈ LOCAL SERVER
A dedicated office computer or laptop will act as the local server.
It will run a locally deployed application that provides attendance, access-control and hardware-related services.
The local server must continue functioning when internet connectivity is unavailable.
It is responsible for:

* Local attendance processing.
* NFC card detection and identification.
* Employee card registration.
* Local employee credential records.
* Access-control coordination.
* Access event collection.
* Communication with compatible door controllers.
* Local device management.
* Local event storage.
* Offline event queues.
* Synchronisation with Korè Cloud.
* Local hardware monitoring.

The local server should expose a secure local API accessible to authorised devices and computers on the office LAN.
The local application should be accessible through a browser using a local hostname or private LAN IP address.
Example:
http://kore-server.local
The local application must not require every HR employee or administrator to install additional software.
They should access it through their browsers.
C. KORÈ DEVICE BRIDGE
The Device Bridge is a separate background service installed on the Korè Local Server.
It is responsible for communicating with physical hardware.
It must support an extensible adapter architecture for:

* NFC readers.
* RFID readers.
* NFC card writers.
* ID card printers.
* Access-control panels.
* Door controllers.
* Attendance terminals.
* Supported biometric terminals.
* Other compatible USB and network devices.

The bridge should run automatically as an operating-system service.
Windows:

* Windows Service.
* Installable executable.
* Automatic startup.
* Background operation.

Linux:

* systemd service.
* Appropriate installation package.

Do not assume that every device uses the same communication protocol. Implement manufacturer-specific adapters.
2. SYSTEM ARCHITECTURE
Implement the following logical architecture:
KORÈ ENTERPRISE CLOUD
|
| HTTPS / Secure Synchronisation
|
KORÈ CLOUD API
|
| Secure authenticated connection
|
KORÈ LOCAL SERVER
|
| Local REST API / WebSockets
|
KORÈ DEVICE BRIDGE
|
+----------------------+
| | |
NFC Reader Printer Access Controller
| | |
Attendance ID Cards Physical Doors
The cloud application and local application must be separate deployable applications.
The Device Bridge must also be independently deployable.
They may share packages, contracts, validation schemas and domain logic.
Do not create unnecessary duplication.
3. LOCAL SERVER APPLICATION
Create a dedicated local application.
Suggested project structure:
apps/
cloud-web/
cloud-api/
local-web/
local-api/
device-bridge/
packages/
shared-types/
shared-validation/
shared-ui/
device-protocol/
sync-engine/
authentication/
The local application must have its own interface, backend services and local persistence.
It should not contain the entire cloud enterprise application.
Its focus is attendance, physical access control, local devices and synchronisation.
Local dashboard
Create a desktop-first interface with:

* Local overview.
* Attendance dashboard.
* Live attendance activity.
* Employee lookup.
* Registered NFC cards.
* Access-control dashboard.
* Door and controller status.
* Device management.
* Device Bridge status.
* Local server health.
* Synchronisation status.
* Pending synchronisation events.
* Hardware logs.
* System settings.

The interface should be consistent with the Korè Enterprise design system.
4. NTAG215 NFC CARD INTEGRATION
Korè currently has NTAG215 NFC cards.
The initial implementation must support these cards.
Technical characteristics:

* NFC Type 2.
* 13.56 MHz.
* NTAG215.
* 504 bytes of user memory.

Implement an NFC adapter that can:

* Detect supported NFC readers.
* Detect card presentation.
* Read supported card information.
* Read the card UID where the reader exposes it.
* Read and write supported NDEF records.
* Register cards against employee records.
* Associate card identifiers with employee IDs.
* Detect unsupported cards.
* Handle read/write failures.
* Report reader availability.

Use PC/SC-compatible interfaces or suitable manufacturer SDKs where appropriate.
Do not assume that every NFC reader supports every operation.
Card registration workflow

1. HR creates an employee in Korè Enterprise Cloud.
2. An employee ID is generated.
3. The employee becomes eligible for card assignment.
4. HR opens the card management interface.
5. HR places the NTAG215 card on a connected reader.
6. The Device Bridge detects the card.
7. The local application receives the card information.
8. The employee and card are associated.
9. The registration is synchronised with Korè Cloud.

Card identifiers must have uniqueness constraints.
A card must not be assigned to multiple active employees.
Provide card reassignment, suspension, replacement and revocation workflows.
IMPORTANT SECURITY LIMITATION:
NTAG215 cards are not secure authentication credentials.
Their UID and stored contents can be copied or emulated.
The initial implementation may support basic internal identification and low-assurance access-control experiments, but must clearly label this security limitation.
Do not represent NTAG215 as cryptographically secure.
Design the card abstraction so that secure credentials such as MIFARE DESFire EV2/EV3 can be supported later without rewriting the attendance or access-control modules.
5. LOCAL ATTENDANCE SYSTEM
Attendance must work independently of cloud connectivity.
Implement:

* Employee check-in.
* Employee check-out.
* Break tracking.
* Shift management.
* Attendance policies.
* Late arrival detection.
* Early departure detection.
* Overtime calculation.
* Absence tracking.
* Attendance correction requests.
* Attendance approval workflows.
* Attendance reports.

Attendance workflow

1. Employee presents their NFC card.
2. Reader detects the card.
3. Device Bridge captures the card information.
4. Local API identifies the associated employee.
5. Attendance rules are evaluated.
6. Attendance event is recorded locally.
7. Local dashboard updates immediately.
8. Event enters the synchronisation queue.
9. Cloud API receives the event when connectivity is available.

Use unique event IDs to prevent duplicate records.
Preserve original event timestamps.
Use UTC internally and display local office time appropriately.
Do not allow duplicate check-ins caused by repeated card taps within a configurable interval.
Support configurable attendance terminals and reader locations.
6. PHYSICAL ACCESS CONTROL
Build an access-control module that supports compatible physical access-control hardware.
The system should support:

* Door registration.
* Door grouping.
* Access zones.
* Employee access permissions.
* Access schedules.
* Temporary access.
* Access revocation.
* Access event history.
* Failed access attempts.
* Door status monitoring.
* Emergency access procedures.
* Controller status.
* Reader status.

Door access workflow

1. Employee presents their card.
2. Reader captures the credential.
3. Compatible access controller validates the credential against its locally stored authorisation data.
4. Controller activates the lock if authorised.
5. Access event is generated.
6. Local Server receives and records the event.
7. Event is synchronised with Korè Cloud.

IMPORTANT:
Do not make door unlocking dependent on a cloud API request.
The access controller must make local access decisions using synchronised permissions.
The local server must not be a single point of failure for physical door operation.
Support wired and compatible wireless access-control systems through separate adapters.
Do not assume every smart lock exposes an API.
7. LOCAL SERVER AND DEVICE BRIDGE COMMUNICATION
The local server and Device Bridge should communicate through a well-defined internal interface.
Implement:

* Device discovery.
* Device registration.
* Device health monitoring.
* Device connection status.
* Command dispatch.
* Command acknowledgement.
* Event collection.
* Device-specific permissions.
* Error reporting.
* Automatic reconnection.
* Local persistence.
* Device logs.

The Device Bridge must establish an authenticated outbound connection to the central cloud backend for synchronisation and remote management.
Avoid exposing office hardware directly to the public internet.
Use:

* TLS.
* Device-specific credentials.
* Secure WebSockets or another suitable persistent messaging protocol.
* Certificate-based authentication where practical.
* Credential rotation.
* Replay protection.
* Command validation.
* Rate limiting.
* Revocation support.

The local API must only be accessible to authorised clients on the LAN.
Do not expose unrestricted administrative or operating-system commands through the dashboard.
8. CLOUD AND LOCAL SYNCHRONISATION
This is a critical component.
Build a dedicated synchronisation engine.
The cloud and local environments must exchange relevant records and events.
Cloud to Local
Synchronise:

* Employee records required for local operations.
* Employee employment status.
* Employee identifiers.
* Assigned card credentials.
* Attendance policies.
* Shift schedules.
* Access permissions.
* Door configurations.
* Device configurations.
* Employee access revocations.

Local to Cloud
Synchronise:

* Attendance events.
* Access events.
* Device health events.
* Local operational logs.
* Attendance corrections.
* Hardware failures.
* Synchronisation status.

Offline behaviour
When internet connectivity is unavailable:

* Attendance must continue.
* Local card identification must continue.
* Compatible local access controllers must continue enforcing their stored permissions.
* Access events must be retained.
* Local device communication must continue.
* Local printing jobs already received must continue where possible.
* Synchronisation events must be queued.

When connectivity returns:

* Automatically resume synchronisation.
* Retry failed requests.
* Prevent duplicate event creation.
* Record synchronisation failures.
* Detect conflicts.
* Report unresolved conflicts for authorised review.

Implement an outbox/inbox pattern or an equivalent reliable event synchronisation mechanism.
Do not use simplistic timestamp-based overwrites for every data conflict.
Employee deactivation
When HR deactivates an employee:

1. Cloud records the status change.
2. A revocation event is generated.
3. The local server receives it.
4. Local credential records are updated.
5. Supported access controllers receive updated authorisation data.
6. Revocation is acknowledged.

If connectivity is unavailable, clearly show that the revocation is pending.
Provide an emergency local revocation workflow for authorised personnel.
9. LOCAL DATABASE AND DATA MANAGEMENT
Use SQLite initially for local persistence.
Design the data layer so that PostgreSQL can be adopted for larger deployments.
Local data should include:

* Locally required employee identifiers.
* Card associations.
* Attendance events.
* Access events.
* Device registrations.
* Device states.
* Synchronisation queues.
* Local configurations.
* Operational logs.

Do not unnecessarily replicate sensitive HR, payroll or financial records onto the local server.
Encrypt sensitive local data where appropriate.
Implement secure backups and restoration procedures.
10. ID CARD MANAGEMENT AND PRINTING
The cloud application remains responsible for:

* Employee ID card templates.
* Card design.
* Employee photographs.
* Employee information.
* Card issuance records.
* Card status.

The local server and Device Bridge handle physical printing and NFC operations.
Printing workflow:

1. HR selects an employee.
2. HR selects an ID card template.
3. System generates a print preview.
4. HR submits the print job.
5. Cloud backend queues the job.
6. Local server receives it.
7. Device Bridge forwards it to a compatible printer.
8. Printer processes the job.
9. Result is synchronised.

Support print queue states:

* Pending.
* Processing.
* Completed.
* Failed.
* Cancelled.

Use manufacturer drivers and SDKs where required.
Do not rely exclusively on browser printing for professional ID card printers.
11. MULTI-LOCATION SUPPORT
The architecture must support multiple offices from the beginning.
Each location should have:

* A registered Local Server.
* A unique server identity.
* Its own devices.
* Its own attendance terminals.
* Its own access controllers.
* Its own access zones.
* Its own local event database.
* Its own synchronisation queue.

Cloud administrators should be able to monitor all locations from one interface.
Do not hardcode a single office.
Design for future subsidiaries and organisational expansion.
12. LOCAL SERVER MANAGEMENT IN CLOUD
Add a Local Infrastructure section to the cloud administration dashboard.
It should display:

* Registered local servers.
* Server identity.
* Assigned office.
* Online/offline status.
* Last heartbeat.
* CPU usage.
* RAM usage.
* Storage usage.
* Device Bridge version.
* Connected devices.
* Pending synchronisation jobs.
* Last successful synchronisation.
* Recent errors.
* Server logs.

Administrators should be able to:

* Register a local server.
* Revoke a server.
* View its devices.
* Inspect synchronisation health.
* View logs.
* Configure approved settings.
* Initiate supported remote maintenance operations.

Remote management must be permission-controlled and audited.
Do not expose unrestricted shell access or SSH credentials through the enterprise dashboard.
13. DEPLOYMENT AND INSTALLATION
The local server must be easy to deploy.
Create an installation strategy for Windows first.
The deployment package should install:

* Korè Local Server services.
* Korè Device Bridge.
* Local database.
* Required dependencies.
* Configuration files.
* Background services.

The installer should support:

* First-time setup.
* Server registration.
* One-time pairing code.
* Office/location assignment.
* Network configuration.
* Service startup.
* Health checks.
* Updates.
* Uninstallation.

The bridge should run automatically after installation.
The local application should be accessible through a LAN hostname or private IP.
Do not require developers to manually start npm commands in production.
Provide installation documentation.
Linux support can follow after the Windows deployment is stable.
14. SECURITY AND RELIABILITY
Implement:

* Strong authentication.
* Role-based permissions.
* Device-specific credentials.
* Encrypted communication.
* Secure local API access.
* Audit logs.
* Credential revocation.
* Local database protection.
* Rate limiting.
* Input validation.
* Backup and recovery.
* Offline operation.
* Synchronisation integrity.
* Device command authorisation.

Attendance events and access events must be immutable audit records, with corrections represented through separate audited records rather than silently overwriting original events.
Biometric data must receive additional privacy protections. Prefer on-device biometric matching and avoid storing raw biometric templates unless there is a clearly justified and legally compliant requirement.
15. DEVELOPMENT AND TESTING
Do not assume physical hardware is available during development.
Create simulated device adapters for:

* NFC readers.
* NTAG215 cards.
* ID card printers.
* Access controllers.
* Door locks.
* Attendance terminals.
* Local servers.

Clearly identify simulated devices in the UI.
The simulators must support realistic:

* Device connection states.
* Card detection.
* Card registration.
* Attendance events.
* Access granted/denied events.
* Printing jobs.
* Device failures.
* Offline operation.
* Synchronisation failures.

Build tests for:

* Cloud/local synchronisation.
* Duplicate event prevention.
* Offline attendance.
* Access revocation.
* Device disconnection.
* Device reconnection.
* Bridge authentication.
* Failed print jobs.
* Local database recovery.

Never claim a physical device integration is complete when only its simulator works.
16. IMPLEMENTATION INSTRUCTIONS
Before changing code:

1. Inspect the existing repository.
2. Identify the current application structure.
3. Identify implemented modules.
4. Identify existing database models.
5. Identify existing authentication and permission systems.
6. Identify current API conventions.
7. Identify existing UI design patterns.
8. Identify any architectural conflicts with this new hybrid architecture.

Then propose a concise implementation plan.
Do not overwrite existing work.
Do not introduce unnecessary dependencies.
Do not create duplicate employee, authentication or organisational models.
Reuse existing domain entities and shared components where appropriate.
Maintain consistent design patterns.
Use strict TypeScript.
Implement proper validation, error handling, logging and tests.
All modules must have real backend integration rather than hardcoded demonstration data.
Build and lint after meaningful implementation milestones.
Do not attempt to implement every hardware integration simultaneously.
Prioritise the architecture and foundations first.
IMPLEMENTATION PRIORITY
Phase 1:

* Cloud/local application separation.
* Local server architecture.
* Device Bridge foundation.
* Server registration and pairing.
* Secure communication.
* Local database.
* Synchronisation engine.

Phase 2:

* NFC reader integration.
* NTAG215 card detection.
* Employee card registration.
* Local attendance.

Phase 3:

* Access-control integration.
* Door/controller management.
* Local access permissions.
* Access event logging.

Phase 4:

* ID card printing.
* Printer adapters.
* Print queues.

Phase 5:

* Multi-location management.
* Advanced monitoring.
* Offline recovery.
* Additional hardware integrations.

FINAL ARCHITECTURAL REQUIREMENT
Korè Enterprise must be designed as a hybrid enterprise platform.
The cloud manages the company.
The local server manages office-level operations.
The Device Bridge communicates with physical hardware.
The access controllers independently enforce local door-access decisions.
The system must remain usable when internet connectivity is unavailable, particularly for attendance collection and supported physical access operations.
Build this architecture in a modular, extensible and production-conscious manner.
Do not sacrifice security, maintainability or data integrity for implementation speed.
