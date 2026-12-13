# Amara Coffee Operations

A multi-branch specialty coffee management system: point of sale, recipe-based inventory, purchasing, staff, finance, and reports. The interface is React JSX. The API is Node.js, Express, and PostgreSQL with Prisma. There is no TypeScript.

Sample figures in the app are labeled **Demonstration data**. They are rows in the local database, not a live shop feed. The receipt says it is not an Egyptian Tax Authority e-receipt. That integration is not connected.

## What you need

- Node.js 22
- PostgreSQL 14 or newer

Docker Compose is included if you want a local database instead of one you already run:

```bash
docker compose up -d
```

Then set `DATABASE_URL` in `.env` to:

```text
postgresql://coffee:coffee@localhost:5432/coffee
```

## Setup

```bash
cp .env.example .env
```

Edit `.env` and set a long `JWT_SECRET` and your `DATABASE_URL`.

```bash
npm install
npx prisma migrate deploy
npm run db:seed
npm run dev
```

Open http://localhost:5173. The API listens on port 4000. Vite proxies `/api`.

`npm test` checks checkout idempotency, a single recipe deduction, refund stock restoration, and that a cashier cannot open finance.

## Sample sign-in

Password for every sample account: `Demo1234!`

| Email | Role |
| --- | --- |
| amira.hassan@amara.cafe | Super admin |
| karim.nabil@amara.cafe | Zamalek manager |
| nour.fathy@amara.cafe | Head barista |
| omar.said@amara.cafe | Zamalek cashier |
| layla.adel@amara.cafe | New Cairo cashier |
| hala.magdy@amara.cafe | Warehouse and roastery |

Clock-in PINs, also demonstration only: Amira `1111`, Karim `1470`, Nour `3691`, Omar `2580`, Layla `2468`, Hala `8024`.

## Algorithm — POS → stock ledger

Same as the sale path below (idempotent checkout → recipe deduction → ledger).

## How a sale touches stock

Checkout prices the drink on the server, stores the recipe revision and ingredient cost on the line, and writes one stock ledger row per ingredient inside the same database transaction. Sending the same `Idempotency-Key` returns the original sale and does not deduct again. A refund or void puts those quantities back once. Waste writes a `WASTE` ledger row. Inventory quantity is never changed without a reason.

Purchase orders are saved as drafts. Approving one does not email or pay the supplier. Recording a delivery is what updates stock and the supplier balance.

## Permissions

Access is enforced on the API, including which branches a person can see. Wages are omitted unless the role has the sensitive-employee permission. Super admin, branch manager, head barista, cashier, and warehouse manager are seeded. A super admin can change the permission matrix in Settings.
