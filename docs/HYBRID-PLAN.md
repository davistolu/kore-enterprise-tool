# Hybrid cloud and office architecture: assessment and plan

The full brief is in [SPEC-HYBRID.md](SPEC-HYBRID.md). The original brief is in [SPEC.md](SPEC.md). Both apply; where they differ, the hybrid brief wins.

## What exists and stays
| Area | Today | Effect of the hybrid brief |
|---|---|---|
| Cloud API (`backend/`) | NestJS, Prisma, sign-in, roles, audit, organisation, events outbox | Stays. Gains office servers, sync, employees, cards, attendance and doors |
| Cloud web (`frontend/`) | React app with its design system | Stays. Gains Local Infrastructure and later screens |
| Domain events | Written in the same transaction as the change, handled once each | Reused as the source of changes sent to offices |
| Locations and branches | Many branches per organisation | An office server belongs to one **branch**; readers and doors sit at **locations** |
| Permissions | Refused by default | New keys added the same way |
| Device Bridge | Only a package file | Built here |

## Conflicts found, and the decision for each
1. **Folder names.** The brief suggests `apps/cloud-api` and so on. `backend`, `frontend` and `device-bridge` were asked for by name earlier, so they keep their names. New folders sit beside them: `local-api`, `local-web` and `packages/*`.
2. **Who connects to the cloud.** Section 2 puts the local server between the bridge and the cloud. Section 7 asks the bridge to connect out to the cloud itself. Only the **local server** connects out. The bridge talks to the local server on the same machine, and the local server passes on device health and commands. This leaves one connection, one identity and one thing to revoke per office.
3. **Employees do not exist yet.** The office needs them. The Employee record is therefore built in the cloud first, once, and the later HR screens extend that same record.
4. **PostgreSQL in the cloud, SQLite in the office.** Different stores, so they do not share Prisma models. They share message contracts (`packages/contracts`). Local storage is reached through store classes, so PostgreSQL can replace SQLite.
5. **Plain `http://` on the office network.** The brief's example address has no encryption. Sign-in over it would expose passwords to anyone on that network. The local server supports HTTPS with a certificate; plain HTTP is accepted only from the same machine unless the installer is explicitly told otherwise.

## Layout
```
backend/          Cloud API
frontend/         Cloud web app
local-api/        Office server: attendance, cards, doors, sync. SQLite.
local-web/        Office screens, served by local-api
device-bridge/    Talks to hardware through adapters
packages/
  contracts/      Message shapes, validation, device protocol, shared rules
  link/           The signed connection between office and cloud
  ui/             Design tokens and shared components
installer/        Windows installer for office computers
```

## How sync works
- **Cloud to office: a numbered change feed.** A change to anything an office needs adds a row for that office with the next number. The office stores the last number it applied and asks for everything after it. Applying the same change twice does nothing. A full copy can be requested at any time.
- **Office to cloud: an outbox.** Each event is saved in the same SQLite transaction as the thing it describes, under an ID made at the office. The cloud records each ID in an inbox, so a repeat is acknowledged but not stored twice.
- **Who owns what.** The cloud owns people, cards, rules and doors. The office owns the events it saw. Neither overwrites the other, so clock times never decide a winner. Where both can act on the same card (registering or blocking it), the rules are: a block always beats an unblock, and a second active holder is refused and listed for a person to resolve.
- **Start scan asks the office live.** Giving someone a card from the cloud uses a reader at their office over the existing connection. The next card on that reader is only read, so it checks nobody in. Nothing is queued: if the office is away, the screen says so. The office saves the card and reports it like any other event.
- **Revocation is tracked per office.** Pending until the office confirms it applied the change, and then until each controller confirms.

## Trust
- An administrator creates an office server and gets a one-time pairing code (short-lived, single use, stored only as a hash).
- The office makes its own Ed25519 key pair. The private key never leaves it. The code is swapped for registration of the public key.
- Each connection is opened by signing a fresh challenge from the cloud, which gives a short-lived session. Messages carry a number that must rise, so a recorded message cannot be replayed.
- Keys can be rotated. Revoking a server closes its connection at once.
- Commands come from a fixed list with checked contents. There is no command that runs a program.

## NTAG215
Its number and contents can be copied, so a card has an assurance level: NTAG215 is **basic**. Screens say so, and a door can require a stronger level, which NTAG215 then cannot open. DESFire EV2/EV3 fits the same card record later.

## Where it stands
Parts 1 to 5 below are built and tested with simulated devices. Not yet proven: any real device, a full run of the Windows installer, and the Docker images. Part 6 is built: leave, recruitment, appraisals, conduct and benefits, spending, budgets, purchasing, payroll, documents, assets, vehicles, stock, tasks, calendar, news, guides and reports.

## Order of work
1. Separation, local server, bridge, pairing, secure link, SQLite, sync engine (with the Employee record they need)
2. NFC reader adapter, NTAG215, card registration, attendance
3. Controllers, doors, local permissions, access events
4. ID card design, QR, printing, queues
5. Many offices, monitoring, offline recovery, Windows installer
6. The remaining business modules from the original brief

## What cannot be proven on this computer
No reader, printer or controller is attached. Real adapters stay marked "not tested with real hardware" until one is. Simulated devices are labelled as simulated everywhere they appear.
