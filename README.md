# Omkoi Station (สถานีอมก๋อย) - Cafe Queue & Services

CPE 334 group project, Theme 9 Queue and Service Management. Walk-in guests join a counter's queue and follow their turn; baristas call the next guest, serve and close tickets. Design documents live in [`docs/`](docs/) (SRS, features, traceability, system SDS, sprint plan, Sprint 1–3 contracts and Final Delivery docs).

| Part | Stack |
| --- | --- |
| `client/` | React 18, Vite, TypeScript, Tailwind CSS 4, React Router |
| `server/` | Node.js 22, Express 4, TypeScript, `express-session` + `connect-pg-simple`, `bcryptjs`, `zod` |
| Database | PostgreSQL 16, numbered SQL migrations (`node-pg-migrate`), idempotent seed |
| Tests | Vitest + Supertest against PostgreSQL; Vitest + Testing Library for the client; Playwright for responsive E2E |

## 1. Prerequisites

- Node.js 22 (as in the `Dockerfile` and CI), npm 10+
- Docker (for the local PostgreSQL 16 container), or any PostgreSQL 16 you can reach

## 2. Configure

```bash
cp server/.env.example server/.env
```

`server/.env.example` holds the key names only. Fill in every value in `server/.env`:

| Variable | Purpose |
| --- | --- |
| `PORT` | API port (`3000` if left empty) |
| `NODE_ENV` | `development` (if empty), `test` or `production` |
| `DATABASE_URL` | Development database: `postgresql://<user>:<password>@localhost:<port>/<database>` |
| `PG_POOL_MAX` | Optional connections per server process (`1-50`, default `10`; Cloud Run sets `5`) |
| `TEST_DATABASE_URL` | Separate database used by `npm run test:server`, e.g. the same server with database `omkoi_queue_test` (created and migrated automatically) |
| `SESSION_SECRET` | Random string (`openssl rand -hex 32`); in `production` the server refuses to start unless it is at least 32 characters |
| `SEED_ADMIN_PASSWORD`, `SEED_STAFF_PASSWORD`, `SEED_CUSTOMER_PASSWORD` | Passwords for the seeded accounts; `db:seed` refuses to run without them |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Credentials for the local Docker database (`docker-compose.yml` reads them from `server/.env`); must match `DATABASE_URL` |
| `DB_PORT` | Host port of the local Docker database (`5432` if empty); use another, e.g. `5434`, when 5432 is taken, and the same port in both URLs |

`server/.env` is ignored by Git. Never commit real values; `npm run check:secrets` scans the tracked files.

## 3. Database

```bash
npm run db:up                      # PostgreSQL 16 on localhost:$DB_PORT (dev + test databases), all settings from server/.env
npm run install:all                # npm ci in server/, client/ and e2e/
npm run db:migrate                 # apply server/db/migrations
npm run db:seed                    # 5 accounts, 4 counters, 7 menu items (safe to re-run)
```

Seeded accounts (passwords are the `SEED_*` values from your `server/.env`; test accounts for markers are shared privately, never in Git):

| Email | Role | Notes |
| --- | --- | --- |
| `admin@omkoi.coffee` | `ADMIN` | Station manager: every counter, plus **Counters** (`/admin`) to create, edit, pause/resume counters and assign staff |
| `barista@omkoi.coffee` | `STAFF` | Assigned to Slow Bar and Espresso Bar |
| `dessert@omkoi.coffee` | `STAFF` | Assigned to Dessert Lounge |
| `boom@omkoi.coffee`, `hongtae@omkoi.coffee` | `CUSTOMER` | Guests |

Counters: `SLOW_BAR` (SB), `ESPRESSO_BAR` (EB), `DESSERT_LOUNGE` (DL), `ROASTERY_CONSULT` (RC, seeded paused).

## 4. Run

```bash
npm run dev:server     # API on http://localhost:3000
npm run dev:client     # UI on http://localhost:5173 (proxies /api to :3000)
```

Production-style: `npm run build`, then `NODE_ENV=production npm --prefix server start` serves the API and the built client from one origin (session cookies are `Secure` in production, so use HTTPS).

Docker Compose full stack (`db` + `migrate` + `app` on `http://localhost:3000`):

```bash
npm run stack:up       # builds image, applies migrations & seed, starts app
npm run stack:down     # stops the Compose stack
```

Cloud Run deployment and release procedure: [`docs/labs/lab-05/deployment.md`](docs/labs/lab-05/deployment.md).

## 5. Test

```bash
npm run test:server    # API + DB integration tests (needs the database from step 3)
npm run test:client    # component tests (jsdom)
npm run e2e            # Playwright in installed Google Chrome (`TEST-19`, `TEST-25`, `TEST-64` Release 3/4 journey,
                       # `TEST-68` long text, `TEST-70` analytics table) at 375/768/1280 px;
                       # builds the client, resets + seeds the TEST database, serves on :3100
npm run test:all       # all three
npm run typecheck
npm run check:secrets
```

Test IDs (`TEST-xx`) match `docs/sprints/sprint-1..3/sts-and-dod.md` and [`docs/traceability.md`](docs/traceability.md) (sections 5.1–5.2).

## 6. API (Sprints 1 to 3)

| Method | Path | Access |
| --- | --- | --- |
| `GET` | `/api/health`, `/api/ready` | Public (`/ready` returns `503` when the database is down) |
| `POST` | `/api/auth/login` | Public (rate-limited: 5 failures / 15 min per email → `429`, `BR-17`) |
| `GET` | `/api/auth/me` | Signed in |
| `POST` | `/api/auth/logout` | Public: destroys any active session and clears the cookie (always `200`) |
| `GET` | `/api/categories` | Signed in (each counter with `waitingCount`) |
| `POST` | `/api/categories` | Admin: create a counter (`code`, `prefix`, `name`, `estMinsPerTicket`, optional `description`, `isOpen`) |
| `PATCH` | `/api/categories/:id` | Admin: edit name, description, minutes, or pause/resume with `isOpen` |
| `PUT` | `/api/categories/:id/staff` | Admin: set the staff on a counter (`staffIds`) |
| `GET` | `/api/staff` | Admin: staff accounts and their counters |
| `POST` | `/api/tickets` | Customer: join a counter (`categoryId`, `partySize` 1-8, optional `specialRequests`) |
| `GET` | `/api/tickets/my?limit=&cursor=` | Signed in: own tickets, newest first (`nextCursor`, max 100) with `aheadCount` and `estWaitMins` |
| `GET` | `/api/tickets/:id` | Owner customer; staff on that counter; admin |
| `POST` | `/api/tickets/:id/cancel` | Owner while `WAITING`; staff on that counter while `WAITING`/`CALLED`/`MISSED`; admin |
| `GET` | `/api/tickets?categoryId=&status=&limit=&cursor=` | Staff (assigned counters), admin (`nextCursor`, max 100) |
| `POST` | `/api/categories/:id/call-next` | Staff on that counter, admin: calls the oldest `WAITING` ticket |
| `POST` | `/api/tickets/:id/serve`, `/complete`, `/no-show` | Staff on that counter, admin |
| `POST` | `/api/tickets/:id/restore` | Staff on that counter, admin: a `MISSED` ticket back to the front of the line, once, within 8 hours (Lab 7, `BR-16`). A `CALLED` ticket not served within 60 seconds becomes `MISSED` (`BR-15`). |
| `GET` | `/api/menu?categoryId=` | Signed in: available menu items (Sprint 2, `F-05`) |
| `GET`, `POST` | `/api/tickets/:id/items` | Owner while `WAITING`/`CALLED`; staff on that counter and admin also while `SERVING` (`menuItemId`, `quantity` 1-20, optional `brewNote`) |
| `DELETE` | `/api/tickets/:id/items/:itemId` | Same roles and statuses as adding |
| `GET` | `/api/tickets/:id/events` | Owner; staff on that counter; admin: audit trail with actor name and role (Sprint 2, `F-06`) |
| `POST` | `/api/tickets/:id/recall` | Staff on that counter, admin: call a `CALLED` guest again (optional `note`) |
| `GET`, `POST` | `/api/tickets/:id/feedback` | Read: owner, staff on that counter, admin. Write: owner only, once, on a `COMPLETED` ticket (`rating` 1-5, optional `comment`) (Sprint 3, `F-07`) |
| `GET` | `/api/analytics/summary?from=&to=` | Staff (assigned counters only), admin: station and per-counter wait/service/no-show/rating metrics and UTC hourly throughput (Sprint 3, `F-08`) |

Errors use one envelope: `{ "error": { "code", "message", "details" } }`. Full contracts: [`docs/system-sds.md`](docs/system-sds.md) section 3.

## 7. Documentation & Sprint Scope Summary

Design contracts and specifications live in [`docs/`](docs/):

| Document | Scope & Key Contents |
| --- | --- |
| [`docs/srs.md`](docs/srs.md) | Domain context (4 counters: `SB`, `EB`, `DL`, `RC`), actors (`CUSTOMER`, `STAFF`, `ADMIN`), scope/exclusions, `FR-01`..`FR-10`, `BR-01`..`BR-17`, `NFR-01`..`NFR-06`, architectural decisions, assumptions and open questions (`Q-01`..`Q-05`). |
| [`docs/features.md`](docs/features.md) | Feature catalog (`F-01`..`F-08`) across Sprints 1-3 and dependency graph. |
| [`docs/system-sds.md`](docs/system-sds.md) | 3-tier architecture (React 18/Vite + Express/Node 22 + PostgreSQL 16), ER model, migrations `001`-`010`, idempotent seed, UI/API contracts, RBAC security matrix, 8 h session lifecycle and Cloud Run delivery plan. |
| [`docs/sprints/plan.md`](docs/sprints/plan.md) | Three-sprint roadmap, Lab 5 container/CI/GCP plan and risk mitigations. |
| [`docs/sprints/sprint-1/f01-auth-and-categories.md`](docs/sprints/sprint-1/f01-auth-and-categories.md) | `F-01` contract: login, `/me`, logout, service directory with `waitingCount` (`AC-01`..`AC-03`, `AC-13`). |
| [`docs/sprints/sprint-1/f02-customer-walkin-queue.md`](docs/sprints/sprint-1/f02-customer-walkin-queue.md) | `F-02` contract: join transaction, `aheadCount` + `estWaitMins`, customer cancel while `WAITING` (`AC-04`..`AC-09`, `AC-16`). |
| [`docs/sprints/sprint-1/f03-staff-counter-lifecycle.md`](docs/sprints/sprint-1/f03-staff-counter-lifecycle.md) | `F-03` contract: assigned counter tabs, FIFO `call-next`, `serve`, `complete`, `no-show`, `cancel` (`AC-10`..`AC-12`, `AC-14`..`AC-15`). |
| [`docs/sprints/sprint-1/f04-admin-counters.md`](docs/sprints/sprint-1/f04-admin-counters.md) | `F-04` contract (moved into Sprint 1 via `C-18`): create/edit/pause counters and manage `staff_counters` (`AC-17`..`AC-20`). |
| [`docs/sprints/sprint-1/sts-and-dod.md`](docs/sprints/sprint-1/sts-and-dod.md) | Sprint 1 test matrix (`TEST-01`..`TEST-25`, `MC-01`), Red->Green TDD plan and DoD checklist. |
| [`docs/sprints/sprint-2/f05-ticket-itemization.md`](docs/sprints/sprint-2/f05-ticket-itemization.md) | `F-05` contract: menu directory and ticket itemization (`AC-21`..`AC-24`, `BR-13`). |
| [`docs/sprints/sprint-2/f06-audit-trail-and-recall.md`](docs/sprints/sprint-2/f06-audit-trail-and-recall.md) | `F-06` contract: immutable ticket audit trail and barista recall (`AC-25`..`AC-27`, `BR-14`). |
| [`docs/sprints/sprint-2/sts-and-dod.md`](docs/sprints/sprint-2/sts-and-dod.md) | Sprint 2 test matrix (`TEST-26`..`TEST-33`) and DoD checklist. |
| [`docs/sprints/sprint-3/f07-customer-tasting-rating.md`](docs/sprints/sprint-3/f07-customer-tasting-rating.md) | `F-07` contract: customer 1-5 star tasting rating (`AC-28`..`AC-30`, `BR-08`). |
| [`docs/sprints/sprint-3/f08-operational-analytics.md`](docs/sprints/sprint-3/f08-operational-analytics.md) | `F-08` contract: counter-scoped operational analytics and wait-time dashboard (`AC-31`..`AC-33`). |
| [`docs/sprints/sprint-3/sts-and-dod.md`](docs/sprints/sprint-3/sts-and-dod.md) | Sprint 3 test matrix (`TEST-34`..`TEST-38`) and DoD checklist. |
| [`docs/labs/lab-05/deployment.md`](docs/labs/lab-05/deployment.md) | Lab 5 GCP Cloud Run, Cloud SQL, WIF CI/CD, migrations and release procedure. |
| [`docs/traceability.md`](docs/traceability.md) | Master `FR`/`BR`/`NFR` -> `Feature` -> `AC` -> `TEST` matrix, coverage gaps, approved changes (`C-01`..`C-25`) and the Final Delivery finding registers (sections 5.1–5.2). |
| [`docs/final/release-notes-v3.0.0.md`](docs/final/release-notes-v3.0.0.md) | What `v3.0.0` adds since `v3.0.0-rc1`, release steps, known limitations, debt register. |
| [`docs/final/uat-pack.md`](docs/final/uat-pack.md) | UAT script for the independent team on the deployed `v3.0.0` (19 cases). |

## 8. Workflow

`main` ← `staging` ← `feature/*` / `docs/*`. Each issue gets a branch from `staging`, a PR into `staging` reviewed by the other member, and the release PR `staging → main` is tagged.