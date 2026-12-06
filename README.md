# SolarFlow 

**A solar installation business management system.**

SolarFlow is a web-based business management application designed to help a solar installation business manage its daily operations in one place.

The system aims to streamline inventory management, customer records, quotations, installation tracking, invoicing, and payment monitoring.

## Overview

Managing a solar installation business involves tracking products, preparing quotations, coordinating installations, and monitoring customer payments.

SolarFlow aims to simplify these processes through a centralized system with a responsive, installable interface.

## Planned Features

- **Inventory Management** — Manage solar panels, inverters, batteries, and other supplies while tracking stock movements.
- **Customer Management** — Store customer information and installation addresses.
- **Quotation Management** — Create quotations, calculate costs, and generate PDF documents.
- **Installation Tracking** — Schedule installations and monitor project progress.
- **Invoice Management** — Generate invoices and track outstanding balances.
- **Payment Tracking** — Record partial and full payments.
- **Business Automation** — Receive reminders for low stock, upcoming installations, and overdue payments.
- **Dashboard and Reports** — View important business information and operational summaries.

## Tech Stack

| Technology | Purpose |
|---|---|
| React | Frontend UI |
| Vite | Frontend development and build tool |
| Node.js | JavaScript runtime |
| Express.js | Backend REST API |
| PostgreSQL | Relational database |
| Prisma ORM | Database access and schema management |
| Plain CSS | UI styling |

Additional tools and libraries will be introduced as development progresses.

## Architecture

SolarFlow follows a **modular monolith architecture** with separate frontend and backend applications.

```text
solarflow/
├── client/          # React frontend
│   └── src/
│
├── server/          # Express backend
│   ├── src/
│   └── prisma/
│
├── docs/            # Project documentation
│
├── .gitignore
└── README.md
```

### Application Flow

```text
React Frontend
      |
      | HTTP Requests
      v
Express REST API
      |
      v
Backend Modules
      |
      v
Prisma ORM
      |
      v
PostgreSQL Database
```

The frontend handles user interaction and presentation, while the backend handles business logic, validation, authentication, and database operations.

## Getting Started

### Prerequisites

Make sure you have the following installed:

- Node.js
- npm
- PostgreSQL
- Git

### Installation

Clone the repository:

```bash
git clone <your-repository-url>
cd solarflow
```

Install frontend dependencies:

```bash
cd client
npm install
```

Install backend dependencies:

```bash
cd ../server
npm install
```

### Environment Variables

Create the necessary `.env` files based on your environment configuration.

Example backend environment variables:

```env
PORT=5000
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/solarflow"
```

Never commit environment files containing credentials or secrets.

The client reads `VITE_API_URL` at build time. Leave it empty in development: Vite proxies `/api` to `http://localhost:3000`. The Render blueprint also leaves it empty in production: the static site rewrites `/api/*` to the API, so browser requests stay same-origin and the session cookie remains first-party. Set `VITE_API_URL` only if you intentionally host the client and API on separate origins (API origin only, without an `/api` suffix or trailing slash); cross-origin session cookies then require a shared custom domain or `SameSite=None`.

`ADMIN_USERNAME` and `ADMIN_PASSWORD` are used only by the idempotent admin seed. After applying migrations, create the initial administrator with:

```bash
cd server
npx prisma migrate deploy
npm run seed
```

Re-running the seed is safe: an existing username is skipped and its password is not changed.

### Demo data (local development only)

To populate a local database with repeatable sample customers, products, stock movements, quotations, invoices, installations, warranties, and activity records:

```bash
cd server
SEED_DEMO=1 npm run seed:demo
```

The demo seed requires `DATABASE_URL` and the explicit `SEED_DEMO=1` opt-in. It refuses to run when `NODE_ENV=production`, and it rejects a remote database unless the database name clearly contains `demo`, `test`, or `local`. It never deletes or resets data and never creates or modifies users or passwords. Re-running it is safe: demo records are identified by stable SKUs, customer emails, and a marker stored in document notes, so existing demo records are reused rather than duplicated.

The sample set includes every quotation and invoice status, every installation status, a cancelled installation with reconciled stock, low-stock products, and a warranty that is expiring soon. To keep it separate from other work, point `DATABASE_URL` at a database named for demo data (for example `solarflow_demo`) and apply migrations first.

### Deployment

Production runs on Render: the React client as a static site, the Express API as a Node web service, and PostgreSQL as a managed database. The blueprint lives in [`render.yaml`](render.yaml), and the full release, smoke-test, secret, and rollback procedures are in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

The API start sequence is:

```text
install dependencies -> prisma generate -> prisma migrate deploy -> npm run seed -> npm start
```

`npm run start:production` performs the migration, idempotent seed, and start steps. After a deploy, run the smoke check from `server/`:

```bash
SMOKE_BASE_URL=https://solarflow-api-r4aq.onrender.com \
ADMIN_USERNAME=admin \
ADMIN_PASSWORD='<admin password>' \
npm run smoke:deployment
```

### Running the Application

Start the frontend and backend using the development scripts configured in their respective `package.json` files.

### PWA and offline behavior

The client is installable on desktop and mobile:

- `client/public/manifest.webmanifest` defines the app name, icons, theme color, and `standalone` display mode.
- `client/public/sw.js` is registered in production builds only. It caches the HTML shell, icons, manifest, and Vite's hashed `/assets` files, and serves `client/public/offline.html` when a navigation cannot reach the server.
- The service worker deliberately never intercepts or caches `/api/*`, so authentication, session cookies, and live business data keep their existing behavior.

Use the **Install** button on the login screen or in the app top bar. It opens the browser's native install prompt when available; otherwise it shows platform instructions. On iPhone or iPad, open the site in Safari and choose **Share → Add to Home Screen**. To test the production behavior locally:

```bash
cd client
npm run build
npm run preview
```

Bump `CACHE_VERSION` in `client/public/sw.js` whenever the precache list or offline page changes so the old cache set is removed on activation.

## Project Status

**Currently in development.**

The initial project structure is established. Development will proceed incrementally, starting with the application foundation, authentication, and inventory management.

## Development Approach

SolarFlow is being developed with an emphasis on:

- Maintainable and modular code
- Clear separation of frontend and backend responsibilities
- Proper database relationships
- Reliable business logic
- Input validation and security
- Testing and documentation

## License

This project is currently under development. License details will be added later.