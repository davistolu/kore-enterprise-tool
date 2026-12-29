# Korè Enterprise: assessment and architecture

## Starting point
- **New application.** Nothing existed for this product. It lives entirely in `kore-enterprise/`. The marketplace and logistics apps beside it are not modified or imported.
- **This computer:** Node 22.16, pnpm 10, PostgreSQL 18. Docker and Redis are not installed.
- **Versions chosen to match Node 22.16:** NestJS 11 (same as the logistics backend), Prisma 7, React 19, React Router 7, Vite 7, Tailwind 4. Prisma 8 and React Router 8 need a newer Node.

## Layout
```
kore-enterprise/
  backend/         NestJS modular monolith, REST under /api/v1   (port 4100)
    prisma/        schema split by domain, migrations, seed
    src/common     request context, guards, decorators, field validators, errors
    src/config     environment validation
    src/database   Prisma service
    src/infrastructure   events, queue, cache, mail, storage, realtime (adapters)
    src/modules    one folder per business area
  frontend/        React SPA organised by feature               (port 4200)
  local-api/  local-web/   Office server and its screens
  device-bridge/   Office agent that talks to hardware
  packages/  installer/  docs/  scripts/  docker-compose.yml
```
The office half is described in [HYBRID-PLAN.md](HYBRID-PLAN.md).

## Database strategy
- One PostgreSQL database, Prisma migrations, UUIDv7 keys, `timestamptz` everywhere, money as `numeric(18,2)`.
- Tables are added by the phase that uses them, one schema file per domain. No speculative empty tables.
- Records people rely on are archived, not deleted. History (audit, movements, lifecycle) is its own table.
- `audit_logs` is append-only: a database trigger rejects UPDATE, DELETE and TRUNCATE, so application code cannot alter it.
- JSON is only used for immutable snapshots (audit changes, event payloads), never for data that is queried or related.

## Permissions
- A permission is a key such as `employees.view`. A role grants it with a **scope**: own, department, branch or everyone.
- `PermissionsGuard` refuses by default. Every route must say `@RequirePermissions(...)`, `@AnyUser()` or `@Public()`; a route with none is refused.
- Services then apply the scope to the query, so a department manager's list never contains another department.
- The frontend receives the same keys and only uses them to hide things.

## Sessions
- Random 256-bit token in an HttpOnly, SameSite=Strict cookie. Only its SHA-256 hash is stored, so sessions can be revoked at once.
- Changes also need a custom header and a matching origin, which blocks cross-site requests.

## Cross-module work
- A change and its domain event are written in the same transaction (outbox). A dispatcher runs each handler once per event, recorded in `event_deliveries`, with retries. Repeats do nothing.
- With `REDIS_URL` set, BullMQ schedules this. Without it, timers in the API process do, and `job_runs` keeps each job's last run, so jobs catch up after a sleep and only one copy does each run. The database is the source of truth in both cases.

## Hardware
- Cloud API ← **office server** (outbound secure WebSocket) ↔ Device Bridge ↔ device. The API never connects into the office network.
- Capability-based adapters, a fixed command list, per-bridge identity, and event IDs that make repeats harmless. Simulated devices are always labelled.

## Plan
1. Foundation: sign-in, permissions, organisation, users, roles, audit, design system
2. Core HR
3. Identity cards, access control, Device Bridge and simulators, attendance
4. Recruitment
5. Finance, procurement, payroll
6. Documents, assets, inventory, operations, communications
7. Analytics, reports, automation
