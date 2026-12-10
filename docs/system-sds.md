# System-Level Software Design Specification (SDS)

## 1. System Architecture & Component Design

The Omkoi Station cafe system uses a three-tier decoupled architecture:
1. **Frontend Presentation Tier (`client/`):** A responsive Single Page Application built with React 18, Vite and Tailwind CSS. Implements the **Natural Luxury** design system (60% warm roasted walnut/terracotta, 30% highland mist lime-wash, 10% pine olive green), managing client-side form validation, role-based screen routing (`/login`, `/queue`, `/staff`, `/admin`, and `/analytics` in Sprint 3) and asynchronous API communication with session cookie credentials (`credentials: 'include'`).
2. **Application & API Services Tier (`server/`):** A stateless Node.js 22 application built with Express. Enforces authentication via HTTP-only session cookies, Role-Based Access Control (RBAC) and domain business logic (`BR-01` to `BR-17`) in a dedicated service layer before invoking database operations.
3. **Data Persistence Tier (Pure PostgreSQL 16):** A relational database storing users, persistent session data, service counter configurations, menu items, queue tickets, ticket itemizations, immutable lifecycle transition events, tasting feedback and staff assignments.

```mermaid
flowchart TD
    subgraph Client["Frontend Client (React 18 + Vite)"]
        UI_Login["Sign-In Screen\n(/login)"]
        UI_Customer["Customer Queue Portal\n(/queue)\n- Category Cards, Join, Cancel\n- Order Items & Audit History\n- Post-Service Rating (Sprint 3)"]
        UI_Staff["Barista Counter Console\n(/staff)\n- Assigned Counter Tabs\n- Call Next / Recall / Serve / Complete\n- Order Items & Audit History"]
        UI_Analytics["Operational Analytics\n(/analytics, Sprint 3)"]
    end

    subgraph Server["Backend API Server (Node.js 22 + Express on PORT=3000)"]
        MW_Session["Session Middleware\n(express-session + connect-pg-simple)"]
        MW_Auth["Auth & RBAC Middleware\n(requireAuth, requireRole, loadTicketFor, canOperate)"]
        
        Router_Auth["/api/auth\n(login, logout, me)"]
        Router_Cat["/api/categories & /api/menu\n(list, create, update, staff, call-next, menu)"]
        Router_Ticket["/api/tickets\n(create, my, list, get, lifecycle, items, events, recall, feedback)"]
        Router_Analytics["/api/analytics/summary\n(Sprint 3 metrics)"]
        Router_Health["/api/health & /api/ready\n(liveness & DB readiness)"]
        
        SVC_Queue["Queue Domain Service\n(Enforces BR-01..BR-14)"]
    end

    subgraph Database["Pure PostgreSQL 16 (Local Docker / Cloud SQL)"]
        DB_Sessions[("user_sessions\n(sid, sess, expire)")]
        DB_Users[("users\n(id, email, password_hash, role)")]
        DB_Categories[("service_categories & menu_items\n(counters & Omkoi menu)")]
        DB_Tickets[("queue_tickets & ticket_items\n(tickets, recall_count, line items)")]
        DB_Events[("ticket_events & ticket_feedback\n(audit log & 1-5 star ratings)")]
        DB_Staff[("staff_counters\n(staff_id, category_id)")]
    end

    Client -->|HTTP JSON + Cookie| MW_Session
    MW_Session --> DB_Sessions
    MW_Session --> MW_Auth
    
    MW_Auth --> Router_Auth
    MW_Auth --> Router_Cat
    MW_Auth --> Router_Ticket
    MW_Auth --> Router_Analytics
    MW_Auth --> Router_Health
    
    Router_Ticket --> SVC_Queue
    Router_Cat --> SVC_Queue
    Router_Analytics --> SVC_Queue
    
    SVC_Queue --> DB_Users
    SVC_Queue --> DB_Categories
    SVC_Queue --> DB_Tickets
    SVC_Queue --> DB_Events
    SVC_Queue --> DB_Staff
    Router_Health -->|SELECT 1| Database
```

---

## 2. Database Schema & Data Models

### 2.1 Entity-Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ QUEUE_TICKETS : "customer_id (joins)"
    USERS ||--o{ QUEUE_TICKETS : "assigned_staff_id (serves)"
    USERS ||--o{ TICKET_EVENTS : "actor_id (triggers)"
    SERVICE_CATEGORIES ||--o{ QUEUE_TICKETS : "category_id (belongs to)"
    QUEUE_TICKETS ||--o{ TICKET_EVENTS : "ticket_id (logs history)"
    USERS ||--o{ STAFF_COUNTERS : "staff_id (assigned)"
    SERVICE_CATEGORIES ||--o{ STAFF_COUNTERS : "category_id (staffed by)"

    SERVICE_CATEGORIES ||--o{ MENU_ITEMS : "category_id (offers)"
    QUEUE_TICKETS ||--o{ TICKET_ITEMS : "ticket_id (itemized)"
    MENU_ITEMS ||--o{ TICKET_ITEMS : "menu_item_id (selected)"
    USERS ||--o{ TICKET_ITEMS : "added_by_user_id (attaches)"
    QUEUE_TICKETS ||--o| TICKET_FEEDBACK : "ticket_id (rated once)"
    USERS ||--o{ TICKET_FEEDBACK : "customer_id (authors)"

    USERS {
        int id PK
        string email UK "NOT NULL"
        string password_hash "NOT NULL (bcrypt)"
        string full_name "NOT NULL"
        string role "CHECK ('CUSTOMER','STAFF','ADMIN')"
        timestamp created_at "DEFAULT CURRENT_TIMESTAMP"
    }

    SERVICE_CATEGORIES {
        int id PK
        string code UK "NOT NULL ('SLOW_BAR','ESPRESSO_BAR','DESSERT_LOUNGE','ROASTERY_CONSULT')"
        string name "NOT NULL"
        string prefix "NOT NULL ('SB','EB','DL','RC')"
        string description "TEXT"
        int est_mins_per_ticket "DEFAULT 10"
        boolean is_open "DEFAULT true"
        int next_seq "DEFAULT 1"
        timestamp updated_at "DEFAULT CURRENT_TIMESTAMP"
    }

    QUEUE_TICKETS {
        int id PK
        string ticket_code UK "NOT NULL (e.g., 'SB-001')"
        int category_id FK "NOT NULL REFERENCES service_categories(id)"
        int customer_id FK "NOT NULL REFERENCES users(id)"
        int assigned_staff_id FK "NULLABLE REFERENCES users(id)"
        int seq_no "NOT NULL, UNIQUE (category_id, seq_no)"
        int party_size "CHECK (party_size >= 1 AND party_size <= 8)"
        string special_requests "VARCHAR(280)"
        string status "CHECK ('WAITING','CALLED','SERVING','COMPLETED','NO_SHOW','CANCELLED')"
        string counter_name "VARCHAR(50)"
        string completion_summary "VARCHAR(500)"
        string cancel_reason "VARCHAR(200)"
        string no_show_note "VARCHAR(200)"
        int recall_count "DEFAULT 0 (005)"
        timestamp last_recalled_at "NULLABLE (005)"
        timestamp created_at "DEFAULT CURRENT_TIMESTAMP"
        timestamp called_at "NULLABLE"
        timestamp serving_started_at "NULLABLE"
        timestamp completed_at "NULLABLE"
        timestamp cancelled_at "NULLABLE"
        timestamp no_show_at "NULLABLE"
    }

    MENU_ITEMS {
        int id PK
        int category_id FK "NOT NULL REFERENCES service_categories(id)"
        string code UK "NOT NULL (004)"
        string name "VARCHAR(120) NOT NULL"
        string description "TEXT"
        int price_thb "CHECK (price_thb > 0)"
        boolean is_available "DEFAULT true"
        timestamp created_at "DEFAULT CURRENT_TIMESTAMP"
    }

    TICKET_ITEMS {
        int id PK
        int ticket_id FK "NOT NULL REFERENCES queue_tickets(id) ON DELETE CASCADE"
        int menu_item_id FK "NOT NULL REFERENCES menu_items(id)"
        int added_by_user_id FK "NOT NULL REFERENCES users(id)"
        int quantity "CHECK (quantity BETWEEN 1 AND 20)"
        string brew_note "VARCHAR(160)"
        timestamp created_at "DEFAULT CURRENT_TIMESTAMP"
    }

    TICKET_EVENTS {
        int id PK
        int ticket_id FK "NOT NULL REFERENCES queue_tickets(id) ON DELETE CASCADE"
        int actor_id FK "NOT NULL REFERENCES users(id)"
        string from_status "NULLABLE"
        string to_status "NOT NULL"
        string note "TEXT"
        timestamp created_at "DEFAULT CURRENT_TIMESTAMP"
    }

    TICKET_FEEDBACK {
        int id PK
        int ticket_id FK "UNIQUE REFERENCES queue_tickets(id) ON DELETE CASCADE (006)"
        int customer_id FK "NOT NULL REFERENCES users(id)"
        int rating "CHECK (rating BETWEEN 1 AND 5)"
        string comment "VARCHAR(500)"
        timestamp created_at "DEFAULT CURRENT_TIMESTAMP"
    }

    STAFF_COUNTERS {
        int staff_id PK "REFERENCES users(id), role STAFF"
        int category_id PK "REFERENCES service_categories(id)"
        timestamp created_at "DEFAULT CURRENT_TIMESTAMP"
    }
```

### 2.2 Table Definitions & Data Integrity Constraints
1. **`users` Table:**
   - Primary key: `id SERIAL`.
   - Unique: `email VARCHAR(120) UNIQUE NOT NULL`.
   - Password: `password_hash VARCHAR(255) NOT NULL` (salted bcrypt hash, cost factor 10).
   - Role constraint: `CHECK (role IN ('CUSTOMER', 'STAFF', 'ADMIN'))`.
2. **`user_sessions` Table (Managed by `connect-pg-simple`):**
   - Standard session schema: `sid VARCHAR NOT NULL PRIMARY KEY`, `sess JSON NOT NULL`, `expire TIMESTAMP NOT NULL`.
   - Index on `expire` for automatic pruning.
   - Lifetime: `expire` is set 8 hours after login (cookie `maxAge`); expired rows are rejected and pruned; logout deletes the row (see section 5).
3. **`service_categories` Table:**
   - Primary key: `id SERIAL`.
   - Code: `code VARCHAR(30) UNIQUE NOT NULL`.
   - Prefix: `prefix VARCHAR(5) NOT NULL`.
   - Sequence Tracking: `next_seq INTEGER NOT NULL DEFAULT 1`, incremented only inside the join transaction (`UPDATE ... RETURNING`), never reset.
4. **`queue_tickets` Table:**
   - Constraints: `party_size BETWEEN 1 AND 8`, `special_requests <= 280 chars`.
   - Status: `CHECK (status IN ('WAITING', 'CALLED', 'SERVING', 'COMPLETED', 'NO_SHOW', 'CANCELLED', 'MISSED'))` (`MISSED` added by migration `004`, `C-24`).
   - Missed and restore (`BR-15`, `BR-16`, migration `004`): `missed_at`, `restored_at`, `restore_count` (0 or 1). `sweepMissed` runs before every `/api/tickets` request and inside the call-next transaction: `CALLED` rows with `called_at <= now() - 60 s` become `MISSED` (or `NO_SHOW` when `restore_count > 0`), and `MISSED` rows with `missed_at <= now() - 8 h` become `NO_SHOW`; each move writes one `ticket_events` row. The update re-checks the status, so repeated or parallel sweeps change a row once.
   - Ordering: `seq_no INTEGER NOT NULL` with `UNIQUE (category_id, seq_no)`; `ticket_code` is `prefix || '-' || lpad(seq_no, 3, '0')` and is `UNIQUE`. FIFO order and `aheadCount` use `seq_no`.
   - Join transaction (`BR-01`, `BR-02`, `BR-07`, `NFR-06`): `UPDATE service_categories SET next_seq = next_seq + 1 WHERE id = $1 AND is_open RETURNING next_seq - 1 AS seq_no` takes the category row lock, so joins to one category run one at a time; zero rows means paused (`409 CATEGORY_CLOSED`) or unknown (`404`). The active-ticket check and the insert follow in the same transaction.
   - Unique active ticket backstop (`BR-01`): `CREATE UNIQUE INDEX one_active_ticket ON queue_tickets (customer_id, category_id) WHERE status IN ('WAITING', 'CALLED', 'SERVING', 'MISSED')` (`MISSED` since migration `004`); a violation maps to `409 DUPLICATE_ACTIVE_TICKET`.
   - Call-next (`BR-10`): `SELECT ... WHERE category_id = $1 AND status = 'WAITING' ORDER BY restored_at IS NULL, restored_at, seq_no LIMIT 1 FOR UPDATE SKIP LOCKED` (restored tickets first since `C-24`), then a conditional `UPDATE ... WHERE status = 'WAITING'`, so two parallel calls take two different tickets.
   - Transitions (`BR-04`): every transition is a conditional `UPDATE ... WHERE id = $1 AND status = <expected>`; zero rows means `409 INVALID_STATE_TRANSITION`.
5. **`ticket_events` Table:**
   - Append-only audit log capturing every state change, acting user ID and mandatory operational note (`BR-05`). Written from Sprint 1 in the same transaction as the change; read through an endpoint from Sprint 2 (`FR-09`).
6. **`staff_counters` Table (`BR-09`):**
   - Composite primary key `(staff_id, category_id)`; both columns are foreign keys. Only `STAFF` users are linked; `ADMIN` users bypass the check.

### 2.3 Migrations
Schema changes are numbered SQL files in `server/db/migrations/`, applied in order by `node-pg-migrate` (`npm run db:migrate`) and recorded in its `pgmigrations` table. Migrations are never edited after merge; a change is a new file.

| Migration | Creates | Feature |
| :--- | :--- | :--- |
| `001_auth_and_categories` | `users`, `user_sessions`, `service_categories` | `F-01` |
| `002_queue_tickets` | `queue_tickets` (with `seq_no`, checks and `one_active_ticket` index), `ticket_events` | `F-02` |
| `003_staff_counters` | `staff_counters` | `F-03` |
| `004_missed_tickets` | `MISSED` status, `missed_at`, `restored_at`, `restore_count`, `one_active_ticket` index including `MISSED` | `F-03` v1.4 (`C-24`, issue #28) |
| `007_ticket_items` | `menu_items`, `ticket_items` (`BR-13`) | `F-05` (Sprint 2) |
| `005_ticket_recall` | `queue_tickets.recall_count`, `queue_tickets.last_recalled_at` (`BR-14`) | `F-06` (Sprint 2) |
| `006_ticket_feedback` | `ticket_feedback` with `UNIQUE (ticket_id)` (`BR-08`) | `F-07` (Sprint 3) |
| `009_ticket_lists` | index `(customer_id, id DESC)` on `queue_tickets` for `/api/tickets/my` | `F-02` (issue #46, `I-11`) |
| `010_unique_counter_name` | unique index on `lower(name)` of `service_categories` (`BR-11`) | `F-04` (issue #46, `I-19`) |
| `008_login_attempts` | `login_attempts` (failed sign-ins per email, `locked_until`) (`BR-17`) | `F-01` (issue #45, `I-06`) |

*(Feature `F-08` Operational Analytics requires no new migration; it aggregates existing `service_categories`, `queue_tickets`, and `ticket_feedback` tables.)*

### 2.4 Idempotent Seed Specification (`npm run db:seed`)
The seed script uses natural keys (`email`, `code`, `(staff_id, category_id)`) and never inserts explicit ids, so the `SERIAL` sequences stay correct for rows created later (for example by `F-04`). It runs on every release (the migrate job), so since issue #46 (finding `I-02`) it only adds what is missing: users are upserted (role and password from Secret Manager), counters and menu items use `ON CONFLICT DO NOTHING` so an admin's name, description, minutes, `is_open` and `is_available` survive, and a seed staff assignment is inserted only for a counter that the same seed run created, so an assignment the admin removed never comes back. It refuses to run when a `SEED_*_PASSWORD` variable is missing:

```sql
-- Seeded Users (passwords read only from SEED_*_PASSWORD environment variables)
-- 1. Admin: admin@omkoi.coffee (Khun Mee - Station Manager)
-- 2. Staff: barista@omkoi.coffee (Khun Noble - Head Barista) -> SLOW_BAR, ESPRESSO_BAR
-- 3. Staff: dessert@omkoi.coffee (Khun Fah - Dessert Lead) -> DESSERT_LOUNGE
-- 4. Customer 1: boom@omkoi.coffee (Guest: Boom)
-- 5. Customer 2: hongtae@omkoi.coffee (Guest: Hongtae)
-- ROASTERY_CONSULT has no assigned staff: only the admin serves it.

-- Seeded Service Categories
INSERT INTO service_categories (code, name, prefix, description, est_mins_per_ticket, is_open)
VALUES
('SLOW_BAR', 'Omkoi Specialty Slow Bar (Pour-Over & Syphon)', 'SB', 'Handcrafted V60, Origami and Syphon single-origin highland micro-lots.', 12, true),
('ESPRESSO_BAR', 'Highland Espresso & Artisan Beverage Bar', 'EB', 'Speed-bar espresso, Omkoi Dirty Coffee and artisan ceremonial matcha.', 5, true),
('DESSERT_LOUNGE', 'Chiang Rai Mist Tea & Highland Dessert Table', 'DL', 'Seated table service for northern pastries and artisanal loose-leaf teas.', 15, true),
('ROASTERY_CONSULT', 'Omkoi Roastery & Bean Wholesale Consultation', 'RC', '1-on-1 green and roasted bean cupping and wholesale consultation.', 20, false)
ON CONFLICT (code) DO NOTHING
RETURNING code;  -- only these new counters get the seed staff assignments
```
*(Notice: `ROASTERY_CONSULT` is seeded with `is_open = false` for the `BR-02` demonstration. A re-seed changes no existing counter, so automated tests set the fixture state they need themselves instead of relying on the seed.)*

---

## 3. UI, API & Access Conventions

### 3.1 Screens, Navigation & Shared UI States

| Screen | Route | Roles | Main content | Calls |
| :--- | :--- | :--- | :--- | :--- |
| Sign-In | `/login` | Public | Email/password form; safe `401` banner (no hint which field was wrong). | `POST /api/auth/login` |
| Customer Queue Portal | `/queue` | `CUSTOMER` | Category cards (open/paused), join form, my tickets with status, `aheadCount`, Order Items & Audit History drawers (`F-05`/`F-06`), 1-5 star rating card (`F-07`), cancel dialog. | `GET /api/categories`, `GET /api/menu`, `POST /api/tickets`, `GET /api/tickets/my`, `/items`, `/events`, `/feedback`, `/cancel` |
| Counter Admin | `/admin` | `ADMIN` | One card per counter: pause/resume, edit name/minutes/description, staff checkboxes; new-counter form (`F-04`). | `GET /api/categories`, `GET /api/staff`, `POST`/`PATCH /api/categories`, `PUT /api/categories/:id/staff` |
| Barista Counter Console | `/staff` | `STAFF`, `ADMIN` | One tab per assigned counter (Admin: all), status filter, **Call next**, **Recall guest** (`F-06`), Start serving, Complete / No-show / Cancel dialogs, Order Items & Audit History drawers, read-only rating (`F-07`). | `GET /api/tickets`, `POST /api/categories/:id/call-next`, `/recall`, `/items`, `/events`, `/feedback`, transition endpoints |
| Station Analytics | `/analytics` | `STAFF`, `ADMIN` | KPI summary cards (totals, avg wait/service mins, no-show rate, avg rating), per-counter table, hourly throughput & date range filter (`F-08`). | `GET /api/analytics/summary` |

- **Navigation:** On load the client calls `GET /api/auth/me`. `401` redirects to `/login`; after login `CUSTOMER` lands on `/queue` and `STAFF`/`ADMIN` on `/staff`. A route of another role redirects to the user's home. The header shows the user's name and a **Sign out** button. Hidden routes are a convenience only; the API enforces every permission (section 4).
- **Loading:** Every data region shows a skeleton or spinner until its first response; action buttons are disabled while their request is pending (no double submit).
- **Empty:** "No active tickets - join a counter below" on `/queue`; "No guests waiting" per counter on `/staff`.
- **Validation:** Forms validate on submit with the same limits as the API (`partySize` 1-8, notes 3-200 or 5-500 characters) and show the message under the field. API `400 details` are shown the same way.
- **Errors:** `401` redirects to `/login`; `403`, `404` and `409` show the server's safe `message` in a banner and refresh the list; network or `5xx` errors show "Something went wrong - try again" without technical detail. A banner from a failed refresh clears after the next successful refresh; a banner from a failed action stays until the next action (issue #47, `I-09`). A failed **Sign out** says so and keeps the user signed in (`I-18`).
- **Refresh:** `/queue`, `/staff` and `/admin` refresh every 10 seconds while the page is visible and after every action; `/staff` also re-reads the counters and `/api/auth/me`, so counters created or reassigned by the admin appear without a reload; if the open counter is no longer assigned, the console switches to the first one still assigned, and an answer for a counter that is no longer selected is ignored (`I-07`, `I-08`). A tab that becomes visible refreshes at once (`I-20`).
- **Ticket details (`FR-04`, `I-20`):** the guest card shows the joined, called, completed, cancelled or no-show time, the cancel reason and the completion summary; the console row shows the station and the staff member who called or serves (`assignedStaffName`, staff and admin only). The note dialog takes focus, keeps **Tab** inside and closes on **Escape**, returning focus to its button.
- **Responsive:** No horizontal scroll at 375, 768 and 1280 px (`NFR-05`).

### 3.2 Standard API Envelope & Error Handling
All API responses use JSON. Successful responses wrap the payload in a named entity object (e.g., `{ "ticket": { ... } }` or `{ "tickets": [ ... ] }`).

All application errors return standard HTTP error status codes with an `error` envelope:
```json
{
  "error": {
    "code": "DUPLICATE_ACTIVE_TICKET",
    "message": "You already hold an active ticket in this category.",
    "details": {}
  }
}
```

| Status | `code` | When |
| :--- | :--- | :--- |
| `400` | `VALIDATION_ERROR` | A body, query or path id fails its schema (`details.fields`), including a text field with a control character (`U+0000`-`U+001F` except tab, LF, CR, and `U+007F`), or the body is not valid JSON. |
| `400` | `BAD_REQUEST` | Any other malformed request, e.g. a URL whose `%` escapes do not decode. |
| `401` | `UNAUTHORIZED` / `INVALID_CREDENTIALS` | No live session / wrong email or password. |
| `403` | `FORBIDDEN` | Role, ownership or counter scope (`BR-06`, `BR-09`). |
| `404` | `NOT_FOUND` | Unknown resource. |
| `409` | rule codes | `DUPLICATE_ACTIVE_TICKET`, `CATEGORY_CLOSED`, `QUEUE_EMPTY`, `INVALID_STATE_TRANSITION`, `RESTORE_WINDOW_CLOSED`, `DUPLICATE_FEEDBACK`, `DUPLICATE_CATEGORY`. |
| `413` | `PAYLOAD_TOO_LARGE` | JSON body over 10 KB. |
| `415` | `UNSUPPORTED_MEDIA_TYPE` | Unsupported body charset or `Content-Encoding`. |
| `429` | `TOO_MANY_ATTEMPTS` | Sign-in locked for that email (`BR-17`); `Retry-After` gives the seconds left. |
| `500` | `INTERNAL_ERROR` | Anything else; the message never contains SQL or a stack trace. |

Every response also carries `Content-Security-Policy` (`default-src 'self'`, `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin` and, in production, `Strict-Transport-Security`. Responses are gzip-compressed when the client accepts it; `/assets/*` is `Cache-Control: public, max-age=31536000, immutable` and `index.html` is `no-cache`.

### 3.3 Complete API Endpoint Contract

| Method | Path | Required Auth & Roles | Request Body | Success Response | Error Status Codes & Conditions |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | None | `200 OK` `{"status":"ok","version":"<APP_VERSION or dev>"}` | - |
| `GET` | `/api/ready` | Public | None | `200 OK` `{"status":"ready","db":"connected"}` | `503 Service Unavailable` if database ping fails |
| `POST` | `/api/auth/login` | Public | `{"email","password"}` | `200 OK` `{"user":{id,email,fullName,role}}` (+ `assignedCategoryIds` for `STAFF`/`ADMIN`) + Session Cookie | `400` Missing fields or control characters, `401` Invalid credentials, `429` `TOO_MANY_ATTEMPTS` (`BR-17`) |
| `POST` | `/api/auth/logout` | Public | None | `200 OK` `{"status":"logged_out"}`; session row deleted (if any), cookie cleared, also for an expired or unknown session | - |
| `GET` | `/api/auth/me` | `CUSTOMER`, `STAFF`, `ADMIN` | None | `200 OK` `{"user":{id,email,fullName,role}}` (+ `assignedCategoryIds` for `STAFF`/`ADMIN`) | `401` Unauthenticated |
| `GET` | `/api/categories` | `CUSTOMER`, `STAFF`, `ADMIN` | None | `200 OK` `{"categories":[...]}` (each with `waitingCount`) | `401` Unauthenticated |
| `POST` | `/api/categories` | `ADMIN` | `{"code","name","prefix","description","estMinsPerTicket","isOpen"}` | `201 Created` `{"category":{...}}` | `400` invalid (`BR-11`), `401`, `403`, `409` `DUPLICATE_CATEGORY` (code, prefix or name, any case) |
| `PATCH` | `/api/categories/:id` | `ADMIN` | any of `{"name","description","estMinsPerTicket","isOpen"}` | `200 OK` `{"category":{...}}` | `400` (incl. `code`/`prefix`), `401`, `403`, `404`, `409` `DUPLICATE_CATEGORY` (name, any case) |
| `PUT` | `/api/categories/:id/staff` | `ADMIN` | `{"staffIds":[2,3]}` | `200 OK` `{"categoryId","staffIds"}` | `400` non-`STAFF` id, `401`, `403`, `404` |
| `GET` | `/api/staff` | `ADMIN` | None | `200 OK` `{"staff":[{id,fullName,email,categoryIds}]}` | `401`, `403` |
| `POST` | `/api/tickets` | `CUSTOMER` | `{"categoryId":1,"partySize":2,"specialRequests":"V60 Drip"}` | `201 Created` `{"ticket":{...}}` | `400` Invalid party size / length (`BR-03`), `401` Unauth, `403` `STAFF`/`ADMIN` (`BR-09`), `404` Unknown category, `409` Active ticket exists (`BR-01`), `409` Category paused (`BR-02`) |
| `GET` | `/api/tickets/my` | `CUSTOMER`, `STAFF`, `ADMIN` | Query: `?limit=&cursor=` | `200 OK` `{"tickets":[...],"nextCursor":"41" or null}` (caller's own tickets, newest first, with `aheadCount`; `limit` 1-100, default 100) | `400` Invalid `limit`/`cursor`, `401` Unauthenticated |
| `GET` | `/api/tickets` | `STAFF` (assigned counters), `ADMIN` | Query: `?categoryId=&status=&limit=&cursor=` | `200 OK` `{"tickets":[...],"nextCursor":"1-50" or null}` (ordered `seq_no ASC`; without `categoryId`, `STAFF` see only assigned counters; `limit` 1-100, default 100) | `400` Invalid filter, `401` Unauth, `403` `CUSTOMER` role or unassigned `categoryId` (`BR-09`), `404` unknown `categoryId` for `ADMIN` |
| `GET` | `/api/tickets/:id` | Owner `CUSTOMER`, `STAFF`, `ADMIN` | None | `200 OK` `{"ticket":{...},"events":[...]}` (a `CUSTOMER` gets no staff-only fields, `BR-06`) | `401` Unauth, `403` Non-owner customer (`BR-06`), `404` Not found |
| `POST` | `/api/tickets/:id/cancel` | Owner `CUSTOMER` (only if `WAITING`), `STAFF` (assigned counter), `ADMIN` | `{"cancelReason":"Schedule changed"}` | `200 OK` `{"ticket":{...}}` | `400` Missing reason (`BR-05`), `403` Non-owner (`BR-06`) or unassigned counter (`BR-09`), `409` Already `CALLED`/`SERVING` for a customer, or terminal (`BR-04`, `BR-06`) |
| `POST` | `/api/categories/:id/call-next` | `STAFF` (assigned counter), `ADMIN` | `{"counterName":"Slow Bar Station 1"}` (optional) | `200 OK` `{"ticket":{...}}` (the oldest `WAITING` ticket, now `CALLED`) | `401` Unauth, `403` if `CUSTOMER` or unassigned counter (`BR-09`), `404` Unknown category, `409` `QUEUE_EMPTY` (`BR-10`) |
| `POST` | `/api/tickets/:id/serve` | `STAFF` (assigned counter), `ADMIN` | None | `200 OK` `{"ticket":{...}}` (`assignedStaffId` = the caller) | `401` Unauth, `403` if `CUSTOMER` or unassigned counter, `404` Not found, `409` Not in `CALLED` state (`BR-04`) |
| `POST` | `/api/tickets/:id/complete` | `STAFF` (assigned counter), `ADMIN` | `{"completionSummary":"Served 2x V60 Mae Tuen Washed"}` | `200 OK` `{"ticket":{...}}` | `400` Missing summary (`BR-05`), `403` if `CUSTOMER` or unassigned counter, `404` Not found, `409` Not in `SERVING` state (`BR-04`) |
| `POST` | `/api/tickets/:id/no-show` | `STAFF` (assigned counter), `ADMIN` | `{"noShowNote":"Called 3x over 5 mins, no response"}` | `200 OK` `{"ticket":{...}}` | `400` Missing note (`BR-05`), `403` if `CUSTOMER` or unassigned counter, `404` Not found, `409` Not in `CALLED` state (`BR-04`) |
| `GET` | `/api/menu` | `CUSTOMER`, `STAFF`, `ADMIN` | Query: `?categoryId=` | `200 OK` `{"items":[...]}` (`F-05`) | `400` Invalid `categoryId`, `401` Unauth |
| `GET` | `/api/tickets/:id/items` | Owner `CUSTOMER`, `STAFF` (assigned), `ADMIN` | None | `200 OK` `{"items":[...],"totalItems":2,"totalPriceThb":440}` (`F-05`) | `400`, `401`, `403` Non-owner / unassigned counter, `404` (`STAFF`/`ADMIN`) |
| `POST` | `/api/tickets/:id/items` | Owner `CUSTOMER` (`WAITING`/`CALLED`), `STAFF`/`ADMIN` (`WAITING`/`CALLED`/`SERVING`) | `{"menuItemId":1,"quantity":2,"brewNote":"Less ice"}` | `201 Created` `{"item":{...}}` (`F-05`, `BR-13`) | `400` Bad qty/note or `CATEGORY_MISMATCH`/`ITEM_UNAVAILABLE`, `401`, `403`, `404`, `409` Status locked |
| `DELETE` | `/api/tickets/:id/items/:itemId` | Same as `POST /items` | None | `200 OK` `{"deletedItemId":10}` (`F-05`, `BR-13`) | `400`, `401`, `403`, `404`, `409` Status locked |
| `GET` | `/api/tickets/:id/events` | Owner `CUSTOMER`, `STAFF` (assigned), `ADMIN` | None | `200 OK` `{"events":[...]}` with `actorName` & `actorRole` (`F-06`); for a `CUSTOMER` without staff `actorId` and internal notes (`BR-06`) | `400`, `401`, `403` Non-owner / unassigned counter, `404` (`STAFF`/`ADMIN`) |
| `POST` | `/api/tickets/:id/recall` | `STAFF` (assigned counter), `ADMIN` | `{"note":"Called 2nd time"}` (optional) | `200 OK` `{"ticket":{...},"event":{...}}` (`F-06`, `BR-14`) | `400` `note > 200`, `401`, `403` `CUSTOMER` or unassigned counter, `404`, `409` Not `CALLED` |
| `POST` | `/api/tickets/:id/feedback` | Owner `CUSTOMER` (`COMPLETED` only, once) | `{"rating":5,"comment":"Clean floral finish"}` | `201 Created` `{"feedback":{...}}` (`F-07`, `BR-08`) | `400` Bad rating/comment, `401`, `403` Non-owner / `STAFF` / `ADMIN`, `409` Not `COMPLETED` or `DUPLICATE_FEEDBACK` |
| `GET` | `/api/tickets/:id/feedback` | Owner `CUSTOMER`, `STAFF` (assigned), `ADMIN` | None | `200 OK` `{"feedback":{...} or null}` (`F-07`) | `400`, `401`, `403`, `404` (`STAFF`/`ADMIN`) |
| `GET` | `/api/analytics/summary` | `STAFF` (assigned counters), `ADMIN` (all) | Query: `?from=&to=` | `200 OK` `{"range":{...},"station":{...},"byCategory":[...],"hourlyThroughput":[...]}` (`F-08`) | `400` Invalid/inverted dates, `401`, `403` `CUSTOMER` |

Checks run in a fixed order so every endpoint refuses predictably: `401` session -> `403` role -> `403` ownership/counter scope -> `404` -> `400` body -> `409` rule. For a `CUSTOMER`, a ticket that is not theirs returns `403` whether or not it exists.

Ids in paths and query strings are written in canonical form (`^[1-9][0-9]*$`: no sign, leading zero, exponent, hex or space) and, like body ids, must fit a PostgreSQL `INTEGER` (1 to 2147483647); anything else is `400 VALIDATION_ERROR`, never a database error. A well-formed id that does not exist is `404`, or `403` for a customer's ticket. An empty query value (`?categoryId=&status=`) counts as not given.

---

## 4. Role-Based Access Control (RBAC) & Ownership Security Matrix

All authorization checks are enforced server-side: the middleware `requireAuth` and `requireRole`, then in the route `loadTicketFor` (a customer's own ticket, or a ticket on a counter the staff member operates; `server/src/services/access.ts`) and `canOperate` (`BR-09`: an admin operates every counter, a staff member only the counters in `staff_counters`). Client-side UI controls dynamically hide or show actions based on `user.role`, but any unauthorized HTTP request is rejected with `401 Unauthorized` or `403 Forbidden`.

| System Operation | Unauthenticated | Customer (`CUSTOMER`) | Staff (`STAFF`) | Administrator (`ADMIN`) | Backend Enforcement Mechanism |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `POST /api/auth/login` | Allowed | Allowed | Allowed | Allowed | Public controller |
| `GET /api/auth/me` | `401` | Allowed | Allowed | Allowed | `requireAuth` middleware |
| `POST /api/auth/logout` | Allowed (clears the cookie) | Allowed | Allowed | Allowed | Public controller |
| `GET /api/categories` | `401` | Allowed | Allowed | Allowed | `requireAuth` middleware |
| `POST /api/tickets` (Join Queue) | `401` | Allowed | `403 Forbidden` | `403 Forbidden` | `requireRole(['CUSTOMER'])` + `BR-01` transaction |
| `GET /api/tickets/my` | `401` | Own tickets only | Own tickets only | Own tickets only | `req.user.id` query scoping |
| `GET /api/tickets/:id` | `401` | Own ticket only (`403` if foreign) | Assigned counters only | Allowed (All) | `loadTicketFor` |
| `POST /api/tickets/:id/cancel` | `401` | Own ticket only, `WAITING` only | Assigned counters (`WAITING`/`CALLED`) | Allowed (`WAITING`/`CALLED`) | `loadTicketFor` + `BR-06` status check |
| `GET /api/tickets` (Queue Console) | `401` | `403 Forbidden` | Assigned counters only | Allowed (All) | `requireRole(['STAFF', 'ADMIN'])` + `canOperate` |
| `POST /api/categories/:id/call-next` | `401` | `403 Forbidden` | Assigned counters only | Allowed (All) | `requireRole(['STAFF', 'ADMIN'])` + `canOperate` |
| `POST /api/tickets/:id/serve` | `401` | `403 Forbidden` | Assigned counters only | Allowed (All) | `requireRole(['STAFF', 'ADMIN'])` + `loadTicketFor` (`canOperate`) |
| `POST /api/tickets/:id/complete` | `401` | `403 Forbidden` | Assigned counters only | Allowed (All) | `requireRole(['STAFF', 'ADMIN'])` + `loadTicketFor` (`canOperate`) |
| `POST /api/tickets/:id/no-show` | `401` | `403 Forbidden` | Assigned counters only | Allowed (All) | `requireRole(['STAFF', 'ADMIN'])` + `loadTicketFor` (`canOperate`) |
| `POST/PATCH/PUT /api/categories/*` incl. staff assignment, `GET /api/staff` (`F-04`) | `401` | `403 Forbidden` | `403 Forbidden` | Allowed | `requireRole(['ADMIN'])` |
| `GET /api/menu` (`F-05`) | `401` | Allowed | Allowed | Allowed | `requireAuth` middleware |
| `GET /api/tickets/:id/items` (`F-05`) | `401` | Own ticket only (`403` if foreign) | Assigned counters only | Allowed (All) | `loadTicketFor` |
| `POST/DELETE /api/tickets/:id/items*` (`F-05`) | `401` | Own ticket (`WAITING`/`CALLED` only) | Assigned counters (`WAITING`/`CALLED`/`SERVING`) | Allowed (`WAITING`/`CALLED`/`SERVING`) | `loadTicketFor` + `BR-13` |
| `GET /api/tickets/:id/events` (`F-06`) | `401` | Own ticket only (`403` if foreign) | Assigned counters only | Allowed (All) | `loadTicketFor` |
| `POST /api/tickets/:id/recall` (`F-06`) | `401` | `403 Forbidden` | Assigned counters (`CALLED` only) | Allowed (`CALLED` only) | `requireRole(['STAFF', 'ADMIN'])` + `loadTicketFor` (`canOperate`) + `BR-14` |
| `POST /api/tickets/:id/feedback` (`F-07`) | `401` | Own ticket (`COMPLETED` only, once) | `403 Forbidden` | `403 Forbidden` | `requireRole(['CUSTOMER'])` + `loadTicketFor` + `BR-08` |
| `GET /api/tickets/:id/feedback` (`F-07`) | `401` | Own ticket only (`403` if foreign) | Assigned counters only | Allowed (All) | `loadTicketFor` |
| `GET /api/analytics/summary` (`F-08`) | `401` | `403 Forbidden` | Assigned counters only | Allowed (All) | `requireRole(['STAFF', 'ADMIN'])` + `assignedCategoryIds` |

---

## 5. Authentication & Session Lifecycle

| Step | Behaviour |
| :--- | :--- |
| Credentials | Passwords are stored only as salted `bcrypt` hashes (cost 10). Login compares with `bcrypt.compare`; a wrong password and an unknown email return the same `401 INVALID_CREDENTIALS` message. No response, log or error contains a password or `password_hash`. |
| Sign-in limit | `BR-17`: 5 failures for one email in 15 minutes lock it for 15 minutes (`429 TOO_MANY_ATTEMPTS`, `Retry-After`); counts are rows in `login_attempts`, cleared by a successful sign-in. Each attempt is counted in one statement before the password is checked, so parallel attempts cannot pass the limit together (issue #55, `N-01`). |
| Session creation | On success the server calls `req.session.regenerate()` (prevents session fixation), stores `userId` and `loginAt` (the role is not stored: it is read from the database on every request), and `connect-pg-simple` writes the row to `user_sessions`. |
| Cookie | `connect.sid`, signed with `SESSION_SECRET`, `httpOnly`, `SameSite=Lax`, `Secure` when `NODE_ENV=production`, `maxAge` 8 hours. The SPA is served from the same origin, so no CORS is needed. |
| Expiry | A session is valid for 8 hours from login (absolute, `rolling: false`). An expired session is treated as no session (`401`); expired rows are pruned by `connect-pg-simple`. |
| Current user | `requireAuth` loads the user by the session's `userId` on every protected request; `GET /api/auth/me` returns `{ id, email, fullName, role }`. The role always comes from the database, never from the client. |
| Logout | `POST /api/auth/logout` destroys the `user_sessions` row and clears the cookie; the old cookie then returns `401` on `GET /api/auth/me`. It needs no live session, so an expired or unknown cookie is cleared too (`200`). |

---

## 6. Configuration & Delivery Architecture

### 6.1 Environment Variable Specification (`.env.example`)
Zero credentials or sensitive secrets are committed to version control. The repository provides `server/.env.example` with the key names only (every value empty); each developer fills in `server/.env`, which Git ignores. On startup with `NODE_ENV=production` the server exits if `SESSION_SECRET` is missing or still the placeholder, and the seed exits if a `SEED_*_PASSWORD` is missing:

| Variable Name | Required | Default (Development) | Purpose |
| :--- | :---: | :--- | :--- |
| `PORT` | No | `3000` when empty | Port on which the Express HTTP server listens (bound to `0.0.0.0`). |
| `NODE_ENV` | No | `development` when empty | Runtime environment (`development`, `test`, `production`). |
| `DATABASE_URL` | Yes | none | PostgreSQL 16 connection string (`postgresql://<user>:<password>@<host>:<port>/<database>`). |
| `PG_POOL_MAX` | No | `10` when empty | Connections per server process (1 to 50); Cloud Run sets `5` so 3 instances stay under the Cloud SQL limit. |
| `TEST_DATABASE_URL` | For tests | none | Separate database for the automated tests. |
| `SESSION_SECRET` | Yes | none (each developer sets a local random value) | Secret string used by `express-session` to sign cookie hashes. |
| `APP_VERSION` | No | `dev` when empty | Release shown by `GET /api/health` and the release banner; `deploy/release.sh` sets it to the image's commit SHA. Not in `.env.example`. |
| `SEED_ADMIN_PASSWORD` | For seeding | none | Password for seeded `admin@omkoi.coffee`. |
| `SEED_STAFF_PASSWORD` | For seeding | none | Password for seeded `barista@omkoi.coffee` and `dessert@omkoi.coffee`. |
| `SEED_CUSTOMER_PASSWORD`| For seeding | none | Password for seeded customer accounts. |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Local Docker only | none | Credentials of the local PostgreSQL container (`docker-compose.yml` reads them from `server/.env`). |
| `DB_PORT` | Local Docker only | `5432` when empty | Host port the local PostgreSQL container publishes (`docker-compose.yml`). |

Test-account passwords are shared through the private course handoff, never in Git or the PDF.

### 6.2 Delivery Architecture Design
- **Local Development:** Developers run PostgreSQL 16 via Docker, run migrations/seeds using `npm run db:migrate` and `npm run db:seed` and launch the Express backend and Vite client concurrently.
- **Packaging:** Multi-stage `Dockerfile` compiles the React frontend to static assets served by the Express server on `PORT=3000` as non-root `USER node`.
- **Shutdown and database drops:** the pool logs and replaces a client the database drops, so the process keeps running and `/api/ready` returns `503` until PostgreSQL is back. On `SIGTERM` (Cloud Run scale-down) the server stops accepting connections, lets open requests finish, then closes the pool; it exits after 9 s at most.
- **Cloud Run Deployment:** Designed for serverless deployment on Google Cloud Run connected to Google Cloud SQL PostgreSQL 16 via Cloud SQL Auth Proxy Unix socket, with runtime secrets injected from Google Secret Manager.