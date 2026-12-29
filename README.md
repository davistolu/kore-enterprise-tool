# Korè Enterprise

The company's internal system. It has two halves that work together:

- **The cloud** keeps staff records, hiring, leave, appraisals, payroll, spending, purchasing, assets, stock, documents, tasks, ID cards, roles and reports.
- **Each office** has its own small server for attendance, staff cards, doors and card printing. It carries on when the internet is down and catches up afterwards.

| Folder | What it is | Port |
|---|---|---|
| `backend` | Cloud API (NestJS, PostgreSQL) | 4100 |
| `frontend` | Cloud screens (React) | 4200 |
| `local-api` | Office server (SQLite) | 4300 |
| `local-web` | Office screens, served by the office server | 4301 in development |
| `device-bridge` | Talks to readers, printers and door controllers | 4310, this computer only |
| `packages/contracts` | Message shapes and rules both halves share | |
| `packages/link` | The signed, encrypted connection between them | |
| `packages/ui` | Shared design and components | |
| `installer/windows` | Builds the office installer | |

## Run it on your computer
Needs Node 22.13 or newer, pnpm 10 and PostgreSQL's programs. Docker isn't needed.

```
pnpm install
pnpm db:start      # a private database on port 5442, separate from any other
pnpm db:migrate
pnpm db:seed       # example company
pnpm dev           # cloud, at http://localhost:4200
pnpm dev:office    # office server, screens and pretend devices, at http://localhost:4301
```

The example accounts are listed in `backend/prisma/seed/accounts.ts`. They are for development only.

API reference while developing: http://localhost:4100/api/docs. It is switched off in production.

### Connect the office server
1. In the cloud, open **Office servers** and add one for a branch. You get a pairing code.
2. Open http://localhost:4301 and type the code.
3. Sign in there with the same account you use in the cloud.

### Try cards without a reader
`pnpm dev:office` starts pretend readers, a printer and a door controller, always labelled as simulated. 

- **Give someone a card:** open **Staff cards** in the cloud or on the office's screens, choose the person and press **Start scan**. A simulated reader presents a new pretend card by itself.
- **Check in:** first set a reader's use to *Check in and out* under **Office servers** in the cloud. Then, on the office's **Devices** page, choose that reader and present the person's card to it.

## Adding people without email
Nothing is emailed. The app gives you a link to copy and send yourself, for example on WhatsApp:

- **New employee:** add them under **Employees**, then copy their profile link. They fill in their contact details, next of kin and passport photo without an account. The link works once.
- **Someone who needs to sign in:** add them under **People with accounts** and copy the link that lets them choose a password.

Links start with the address in the backend's `WEB_URL` setting. On your own computer that is `localhost`, which other people's phones can't open, so set the real address before sending any.

## Checks
```
pnpm typecheck
pnpm lint
pnpm test          # the backend's need the development database
pnpm build
```

## Guides
- [Put the cloud on a server](docs/DEPLOYMENT.md), or [on Vercel](docs/VERCEL.md)
- [Set up an office computer](docs/OFFICE-INSTALL.md)
- [Card readers, printers and doors](docs/HARDWARE.md): what works, and what still needs real devices
- [How it is built](docs/ARCHITECTURE.md) and [the plan for cloud and offices](docs/HYBRID-PLAN.md)
