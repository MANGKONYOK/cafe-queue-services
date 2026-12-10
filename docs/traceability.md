# Requirement Traceability Matrix

## 1. Traceability Chain Overview

Every requirement (`FR-xx`), domain business rule (`BR-xx`) and non-functional requirement (`NFR-xx`) established in `docs/srs.md` is mapped below to its parent feature or system responsibility, target sprint, Acceptance Criteria (`AC-xx`) and verification (`TEST-xx` automated, `MC-xx` manual). Requirements allocated to Sprints 2 and 3 have a feature and a sprint now; their AC and tests are specified in those sprints' contracts.

---

## 2. Master Traceability Table

| Requirement ID | Requirement Type & Summary | Mapped Feature | Planned Sprint | Acceptance Criteria (Given-When-Then) | Verification Tests (STS) | Implementation Status |
| :---: | :--- | :---: | :---: | :--- | :--- | :---: |
| **`FR-01`** | Email/password login, bcrypt hash verification, DB session persistence with 8 h expiry, `/api/auth/me`, logout. | `F-01` | **Sprint 1** | `AC-01`, `AC-02`, `AC-13` | `TEST-01`, `TEST-02`, `TEST-15`, `TEST-19` (`server/tests/auth.test.ts`, `e2e/sprint1-journey.spec.ts`) | Verified (`v1.4.0` / `v2.6.0`) |
| **`FR-02`** | List service categories, prefixes, estimated wait times, open/paused intake state and `waitingCount`. | `F-01` | **Sprint 1** | `AC-03` | `TEST-03` (`server/tests/categories-health.test.ts`) | Verified (`v1.4.0` / `v2.6.0`) |
| **`FR-03`** | Customer joins walk-in queue for open category (`partySize` 1-8, optional note), receives sequenced ticket code (`SB-001`). | `F-02` | **Sprint 1** | `AC-04`, `AC-05`, `AC-06`, `AC-07`, `AC-16` | `TEST-04`, `TEST-05`, `TEST-06`, `TEST-07`, `TEST-13`, `TEST-18`, `TEST-19` (`tickets.join.test.ts`, `concurrency.test.ts`) | Verified (`v1.4.0` / `v2.6.0`) |
| **`FR-04`** | Customer tracks own tickets (`GET /api/tickets/my`, `GET /api/tickets/:id`), view live status, queue `aheadCount` and `estWaitMins`. | `F-02` | **Sprint 1** | `AC-04`, `AC-09` | `TEST-04`, `TEST-09`, `TEST-19` (`tickets.join.test.ts`, `access.test.ts`) | Verified (`v1.4.0` / `v2.6.0`) |
| **`FR-05`** | Customer self-cancels own ticket in `WAITING` status with mandatory `cancelReason`. | `F-02` | **Sprint 1** | `AC-08`, `AC-09` | `TEST-08`, `TEST-09` (`tickets.join.test.ts`, `access.test.ts`) | Verified (`v1.4.0` / `v2.6.0`) |
| **`FR-06`** | Staff list the queue of their assigned counters (Admin: all) with category and status filters, oldest first. | `F-03` | **Sprint 1** | `AC-09`, `AC-10`, `AC-14` | `TEST-09`, `TEST-10`, `TEST-14`, `TEST-16` (`access.test.ts`, `lifecycle.test.ts`, `StaffConsole.test.tsx`) | Verified (`v1.4.0` / `v2.6.0`) |
| **`FR-07`** | Staff execute call-next, `/serve`, `/complete`, `/no-show`, `/cancel` with mandatory summaries on assigned counters. | `F-03` | **Sprint 1** | `AC-10`, `AC-11`, `AC-12`, `AC-14`, `AC-15` | `TEST-10`, `TEST-11`, `TEST-14`, `TEST-16`, `TEST-17`, `TEST-19` (`lifecycle.test.ts`, `transitions.unit.test.ts`) | Verified (`v1.4.0` / `v2.6.0`) |
| **`FR-08`** | Admin creates and edits counters, pauses/resumes intake, lists staff and assigns staff to counters. | `F-04` | **Sprint 1** | `AC-17`, `AC-18`, `AC-19`, `AC-20` | `TEST-21`, `TEST-22`, `TEST-23`, `TEST-24`, `TEST-25` (`admin-counters.test.ts`, `AdminPage.test.tsx`) | Verified (`v1.4.0` / `v2.6.0`) |
| **`FR-09`** | Menu directory (`GET /api/menu`), ticket beverage/pastry itemization (`/items`), immutable audit trail (`GET /api/tickets/:id/events`) and barista recall (`POST /api/tickets/:id/recall`). | `F-05`, `F-06` | **Sprint 2** | `AC-21`..`AC-27` | `TEST-26`..`TEST-33` (`ticket-items.test.ts`, `audit-recall.test.ts`, UI component tests) | Released `v3.0.0-rc1` (PR #40, `5c1f91a`) |
| **`FR-10`** | Post-service customer 1-5 star tasting review (`/feedback`) and counter-scoped station operational analytics dashboard (`/analytics/summary`). | `F-07`, `F-08` | **Sprint 3** | `AC-28`..`AC-33` | `TEST-34`..`TEST-36` (`feedback.test.ts`, `FeedbackCard.test.tsx` — D2 RC); `TEST-37`..`TEST-38` (`analytics.test.ts` — Final 13 Dec) | `F-07` Released `v3.0.0-rc1` (PR #40, `5c1f91a`); `F-08` merged to `staging`; release `v3.0.0` (PR #43, `dd924dd`) |
| **`BR-01`** | Single Active Ticket Invariant: Max 1 active ticket (`WAITING`/`CALLED`/`SERVING`/`MISSED`, `C-24`) per customer per category (`409 Conflict`), also under concurrency. | `F-02` | **Sprint 1** | `AC-05`, `AC-16`, `AC-M6` | `TEST-05` (Unit + API), `TEST-18`, `TEST-39` | Verified (`v1.4.0` / `v2.6.0`) |
| **`BR-02`** | Paused Category Gate: Joining a paused/closed category returns `409 Conflict` (`CATEGORY_CLOSED`). | `F-01`, `F-02`, `F-04` | **Sprint 1** | `AC-06`, `AC-18` | `TEST-06` (API), `TEST-22` | Verified (`v1.4.0` / `v2.6.0`) |
| **`BR-03`** | Input Boundaries: `partySize` must be integer `1-8` and `specialRequests` <= 280 characters (`400 Bad Request`). | `F-02` | **Sprint 1** | `AC-07` | `TEST-07` (Unit + API) | Verified (`v1.4.0` / `v2.6.0`) |
| **`BR-04`** | State Machine Invariant: Legal transitions only; jumping states or mutating terminal tickets returns `409 Conflict`. | `F-03`, `F-05`, `F-06` | **Sprint 1** | `AC-10`, `AC-11`, `AC-M6`, `AC-23`, `AC-26` | `TEST-10`, `TEST-11` (Unit + API, revised by `C-24`), `TEST-39`; Sprint 2: `TEST-27`, `TEST-31` | Verified (`v1.4.0` / `v2.6.0`) |
| **`BR-05`** | Mandatory Summaries: Trimmed notes required for `COMPLETED` (5-500 chars), `CANCELLED` (3-200 chars) and `NO_SHOW` (3-200 chars). | `F-02`, `F-03` | **Sprint 1** | `AC-08`, `AC-11`, `AC-12` | `TEST-08`, `TEST-11` (Unit + API) | Verified (`v1.4.0` / `v2.6.0`) |
| **`BR-06`** | Customer Isolation: Customers can only view/cancel/modify own tickets; self-cancel forbidden once `CALLED`/`SERVING` (`403`/`409`). | `F-02`, `F-03`, `F-05`, `F-06`, `F-07` | **Sprint 1** | `AC-08`, `AC-09`, `AC-24`, `AC-27`, `AC-30` | `TEST-08`, `TEST-09`; Sprint 2–3: `TEST-28`, `TEST-32`, `TEST-35` | Verified (`v1.4.0` / `v2.6.0`) |
| **`BR-07`** | Sequential Ticket Codes: monotonic `<PREFIX>-<NNN>` per category, never reset or reused, unique under concurrent joins. | `F-02` | **Sprint 1** | `AC-04`, `AC-16` | `TEST-04` (Unit + API), `TEST-18` | Verified (`v1.4.0` / `v2.6.0`) |
| **`BR-08`** | Single Rating Integrity: Rating allowed only on own `COMPLETED` ticket, exactly once (`409 DUPLICATE_FEEDBACK` on repeat). | `F-07` | **Sprint 3** *(D2 RC)* | `AC-28`, `AC-29`, `AC-30` | `TEST-34`, `TEST-35`, `TEST-36` (`server/tests/feedback.test.ts`, `FeedbackCard.test.tsx`) | Released `v3.0.0-rc1` (PR #40, `5c1f91a`) |
| **`BR-09`** | Staff Counter Scope: Staff act only on assigned counters (`403` otherwise), Admin on all; only customers create tickets. | `F-03`, `F-04`, `F-05`, `F-06`, `F-08` | **Sprint 1** | `AC-14`, `AC-19`, `AC-24`, `AC-27`, `AC-32` | `TEST-16`, `TEST-23`; Sprint 2–3: `TEST-28`, `TEST-32`, `TEST-37` | Verified (`v1.4.0` / `v2.6.0`) |
| **`BR-10`** | Call-Next FIFO: The server calls the oldest `WAITING` ticket; empty queue returns `409 QUEUE_EMPTY`. | `F-03` | **Sprint 1** | `AC-15`, `AC-M2`, `AC-M3` | `TEST-17` (Unit + API), `TEST-18`, `TEST-39` | Verified (`v1.4.0` / `v2.6.0`) |
| **`BR-11`** | Counter Identity: unique, immutable `code` and `prefix`; `estMinsPerTicket` 1-240 (`409 DUPLICATE_CATEGORY`, `400`). | `F-04` | **Sprint 1** | `AC-17` | `TEST-21` | Verified (`v1.4.0` / `v2.6.0`) |
| **`BR-12`** | Pause Blocks New Joins Only: queued tickets of a paused counter keep moving. | `F-04`, `F-03` | **Sprint 1** | `AC-18` | `TEST-22` | Verified (`v1.4.0` / `v2.6.0`) |
| **`BR-13`** | Ticket Itemization Invariants: available `menu_items` matching ticket counter, `quantity` 1-20, `brewNote` <= 160 chars; customer edits `WAITING`/`CALLED`, staff edits `WAITING`/`CALLED`/`SERVING`, terminal locked (`409`). | `F-05` | **Sprint 2** | `AC-21`, `AC-22`, `AC-23`, `AC-24` | `TEST-26`, `TEST-27`, `TEST-28`, `TEST-29` (`server/tests/ticket-items.test.ts`, `OrderItems.test.tsx`) | Released `v3.0.0-rc1` (PR #40, `5c1f91a`) |
| **`BR-14`** | Recall Tracking Invariant: only assigned `STAFF`/`ADMIN` can recall a `CALLED` ticket (`409` otherwise); increments `recall_count`, sets `last_recalled_at`, appends `CALLED -> CALLED` event (`note` <= 200 chars). | `F-06` | **Sprint 2** | `AC-25`, `AC-26`, `AC-27` | `TEST-30`, `TEST-31`, `TEST-32`, `TEST-33` (`server/tests/audit-recall.test.ts`, `AuditRecall.test.tsx`) | Released `v3.0.0-rc1` (PR #40, `5c1f91a`) |
| **`BR-15`** | Missed Call: a `CALLED` ticket not served within 60 s becomes `MISSED` (boundary 59 s / 61 s); one event; applied on queue requests (`C-24`). | `F-03` | **Sprint 1 maintenance (Lab 7)** | `AC-M1`, `AC-M2` | `TEST-39` (API + DB), `TEST-40` (UI) | Released `v2.7.0` (Lab 7, PR #32, `0d8c73e`) |
| **`BR-16`** | Restore: assigned staff or admin, once, within 8 h of `missed_at`; later `409 RESTORE_WINDOW_CLOSED` and `NO_SHOW`; second miss is `NO_SHOW` (`C-24`). | `F-03` | **Sprint 1 maintenance (Lab 7)** | `AC-M3`, `AC-M4`, `AC-M5`, `AC-M7` | `TEST-39` (API + DB), `TEST-40` (UI), `MC-02` (manual) | Released `v2.7.0` (Lab 7, PR #32, `0d8c73e`) |
| **`BR-17`** | Sign-in limit: 5 failed sign-ins per email in 15 min give `429 TOO_MANY_ATTEMPTS` for 15 min; counts in PostgreSQL (issue #45, `I-06`). | `F-01` | **Release 4 (Final Delivery)** | issue #45 acceptance 5 | `TEST-45` (`server/tests/security.test.ts`) | Merged to `staging`; release `v3.0.0` (PR #50, `89bb534`) |
| **`NFR-01`** | Stored passwords hashed with salted bcrypt (cost >= 10); zero hash leakage in API responses. | `F-01` | **Sprint 1** | `AC-01` | `TEST-01` | Verified (`v1.4.0` / `v2.6.0`) |
| **`NFR-02`** | Environment variable configuration, `.env.example` with placeholders, zero secrets in repository, production fails fast without a secret. | System responsibility (configuration), established by `F-01` | **Sprint 1** | *(system check, no feature AC)* | `TEST-20`, `scripts/check-secrets.sh`, clean-clone build | Verified (`v1.4.0` / `v2.6.0`) |
| **`NFR-03`** | All domain records and user sessions stored in PostgreSQL 16; zero dependency on ephemeral container disk. | `F-01`..`F-07` | **Sprint 1** (container/Cloud Run in Lab 5) | `AC-01`, `AC-04` | `TEST-01`, `TEST-04`, Docker restart (`C-03`), Cloud SQL rollback (`C-05`, `v2.6.0`) | Verified (`v2.6.0`) |
| **`NFR-04`** | `/api/health` and `/api/ready` (`SELECT 1`) respond in `< 500 ms` with `200 OK` (or `503` if DB unreachable). | `F-01` | **Sprint 1** | `AC-03` | `TEST-12`, `deploy/smoke_test.py` against Cloud Run (`C-04`, `C-06`) | Verified (`v2.6.0`) |
| **`NFR-05`** | Responsive UI across Desktop (`1280px`), Tablet (`768px`) and Mobile (`375px`) with loading, empty and error states. | `F-01`..`F-08` | **Sprint 1** (extended in Sprints 2-3) | `AC-04`, `AC-10`, `AC-21`, `AC-25`, `AC-28`, `AC-31` | `TEST-13`, `TEST-14`, `TEST-19`, `TEST-25`; Sprint 2–3: `TEST-29`, `TEST-33`, `TEST-36`, `TEST-38` | Verified Sprint 1 (`v2.6.0`); Sprints 2–4 screens in `TEST-64` at 375/768/1280 px, run in CI (issue #48) |
| **`NFR-06`** | Concurrency safety: parallel joins and call-next requests never duplicate tickets, codes or calls. | `F-02`, `F-03` | **Sprint 1** | `AC-15`, `AC-16` | `TEST-18` (`server/tests/concurrency.test.ts`) | Verified (`v1.4.0` / `v2.6.0`) |

---

## 3. Coverage Gaps

| Item | Gap | Where it is closed |
| :--- | :--- | :--- |
| `FR-09`, `BR-13`, `BR-14` (`F-05`, `F-06`) | None: implemented and verified (`TEST-26`–`TEST-33`). | Issues `#24` and `#25`, released in `v3.0.0-rc1` (PR #40). |
| `FR-10`, `BR-08` (`F-07`) | None: implemented and verified (`TEST-34`–`TEST-36`). | Issue `#26`, released in `v3.0.0-rc1` (PR #40). |
| `FR-10`, `NFR-05` (`F-08` analytics) | Implemented and verified (`TEST-37`, `TEST-38`, browser `TEST-64`); not yet on `main`. | Issue `#41`, PR #43 on `staging`; released as `v3.0.0` at Final Delivery (13 Dec 2026). |
| Sprint 1 & Lab 5 (`FR-01`..`FR-08`, `NFR-01`..`NFR-06`) | None: every Sprint 1 requirement and Lab 5 container/Cloud Run persistence & latency check (`C-01`–`C-06`) is verified on `v2.6.0`. | n/a |

---

## 4. Approved Changes

Changes to the first baseline commit (`a9c7a02`). `C-01`–`C-15` were raised in the review of PR #4 and approved by its merge; later entries are approved by the merge of the PR that records them.

| ID | Change | Reason | Affects |
| :--- | :--- | :--- | :--- |
| `C-01` | Added `BR-09` staff counter scope, the `staff_counters` table, seeded `dessert@omkoi.coffee`, `AC-14`, `TEST-16`. | Theme 9: "operators act only on authorized queues" and a test of unauthorized queue access. | SRS, SDS, `F-03`, STS |
| `C-02` | Replaced `POST /api/tickets/:id/call` with `POST /api/categories/:id/call-next`; added `BR-10`, `AC-15`, `TEST-17`. | Theme 9: the operator "calls the next eligible entry"; queue ordering must be defined. | SRS, SDS, `F-03`, STS |
| `C-03` | Join transaction locks the category row via `next_seq`; partial unique index on active tickets; added `NFR-06`, `AC-16`, `TEST-18`. | `SELECT ... FOR UPDATE` locks nothing when no active ticket exists; Theme 9 asks for safe numbering and no duplicates. | SRS, SDS, `F-02`, `F-03`, STS |
| `C-04` | Added logout and expiry `AC-13`, `TEST-15`; specified cookie flags, 8 h `maxAge` and session regeneration. | Part C asks for session creation and expiry; Part F demonstrates logout. | SRS, SDS, `F-01`, STS |
| `C-05` | Added rules, failure cases, permissions, UI, data and version-history sections to each contract. | Part E contract content. | `F-01`, `F-02`, `F-03` |
| `C-06` | Added assumptions and questions (SRS), coverage gaps and approved changes (this file), UI conventions, migrations and the session section (SDS). | Parts A, B and C content. | SRS, SDS, traceability |
| `C-07` | Added the end-to-end test `TEST-19`, the secret check `TEST-20`, missing AC branches, a TDD plan and the handout's DoD items. | Part E STS and DoD. | STS and DoD |
| `C-08` | `POST /api/tickets` is `CUSTOMER`-only; dropped "Staff on behalf of walk-ins". | The request had no field naming the guest (`Q-01`). | SRS, SDS, `F-02` |
| `C-09` | Dropped "daily" numbering; codes are never reset; added `seq_no` for ordering. | Contradicted `BR-07` and the unique `ticket_code` (`Q-03`). | SRS, SDS, `F-02` |
| `C-10` | `ticket_events` written from Sprint 1; Sprint 2 adds the read endpoint and recall. | Sprint 1 tests already asserted event rows. | SRS, features, plan |
| `C-11` | Seed upserts on natural keys without explicit ids; tests set fixture state themselves. | Explicit ids left the `SERIAL` sequences at 1. | SDS, STS |
| `C-12` | `NFR-02`, `NFR-03`, `NFR-05` verification made runnable in Sprint 1 and consistent across documents. | Verification must be allocated to an appropriate sprint. | SRS, traceability |
| `C-13` | SRS §3.3 marked as not planned; removed `ticket_type` from the Sprint 1 schema. | No FR, feature or sprint carried them. | SRS, SDS |
| `C-14` | Added the Lab 5 delivery item, the Sprint 1 scope rationale and risks to the plan. | Part D and the handout's Lab 5 timing. | Plan |
| `C-15` | Seed passwords and the session secret come only from the environment; production fails fast. | No published fallback secrets. | SRS, SDS, `F-01`, STS |
| `C-20` | PR #6 review fixes: ids above INT4 are `400`; empty query values mean "not given"; the staff console keeps the list on a repeat tab click and re-reads counters and assignments on refresh; refused cancels show the server message; the admin **Edit** form opens with the latest values and a `401` ends the session; the secret scan also checks `client/` and `e2e/` dependencies are ignored. | Comment 3.1 by @MANGKONYOK on PR #6. | SDS 3.1/3.3, `F-02` 1.3, `F-03` 1.3, `F-04` 1.1, STS 1.1 |
| `C-17` | Login and `GET /api/auth/me` return `assignedCategoryIds` for `STAFF`/`ADMIN` (customers unchanged). | The staff console needs its counter tabs; suggested in the PR #4 review. | SDS 3.3, `F-01` 1.2, `F-03` 1.2, `TEST-16` |
| `C-18` | `F-04` Admin Counter Management moved from Sprint 2 into Sprint 1 and shipped in the issue #3 PR (PR #6) with `F-02` and `F-03`; new contract `f04-admin-counters.md`, `BR-11`, `BR-12`, `AC-17`-`AC-20`, `TEST-21`-`TEST-25`; `GET /api/staff` added to `FR-08`. | The team ships Sprint 1 as three PRs; the release can then pause counters and assign staff from the UI. | SRS, features, plan, STS, SDS, `F-04` |
| `C-19` | `GET /api/categories` returns `waitingCount`; tickets return `estWaitMins` while `WAITING`. | Planned in the team's design for the queue page; lets guests and the admin see queue length and expected wait. | `FR-02`, `FR-04`, `F-01` 1.3, `F-02` 1.2, `TEST-03`, `TEST-04` |
| `C-16` | `.env.example` holds key names only (empty values); `TEST_DATABASE_URL` and the local `POSTGRES_*` keys added; `PORT`/`NODE_ENV` default when empty; `SESSION_SECRET` must be at least 32 characters in production. | A template must not carry values, not even local defaults (raised during F-01, `e844923`; recorded in the PR #5 review). | SRS `NFR-02`, SDS 6.1 |
| `C-21` | Lab 5 delivery adaptations: added configurable `PG_POOL_MAX` (`5` in Cloud Run for `db-f1-micro` connection cap), `APP_VERSION` injected by `deploy/release.sh` and returned by `GET /api/health` + global `ReleaseBanner` UI. | Lab 5 GCP deployment safety (`C-06` commit visibility and Cloud SQL micro-instance stability; shipped in `v2.5.0`–`v2.6.0`). | SDS 3.3, `deployment.md` |
| `C-22` | Specified Sprint 2 contracts & STS (`F-05`, `F-06`, `BR-13`, `BR-14`, migrations `007_ticket_items.sql` & `005_ticket_recall.sql`, `AC-21`–`AC-27`, `TEST-26`–`TEST-33`). | Contract-first baseline for Deliverable 2 Part B (`#23`). | SRS, SDS, `features.md`, `sprint-2/` |
| `C-23` | Specified Sprint 3 contracts & STS (`F-07`, `F-08`, migration `006_ticket_feedback.sql`, `AC-28`–`AC-33`, `TEST-34`–`TEST-38`); `F-07` scheduled for Deliverable 2 RC (`#26`) and `F-08` for 13 Dec Final Delivery. | Deliverable 2 Part C working Sprint 3 progress with bounded Final Delivery schedule (`#23`). | SRS, SDS, `features.md`, `sprint-3/`, `plan.md` |
| `C-24` | Lab 7 maintenance change (issue #28): a `CALLED` ticket that is not served within 60 s becomes `MISSED` instead of waiting for a manual outcome; assigned staff or an admin restore it once within 8 h to the front of the line. New `BR-15`, `BR-16`; changed `BR-01`, `BR-04`, `BR-10`, `FR-04`, `FR-07`; migration `004_missed_tickets`; `AC-M1`-`AC-M7`; `TEST-39`, `TEST-40`, `MC-02`; `TEST-11` (unit) revised. Pre-change version: `v2.6.0` / `3ac1ed9`. (`C-21`-`C-23`, `BR-13`, `BR-14` and `TEST-26`-`TEST-38` are reserved by the Sprint 2 and Sprint 3 contracts of PR #27.) | A guest who does not come held the counter until a barista acted, and a guest who came back late had lost the place with no way to return; the stakeholder asked for the queue to move on by itself and for a fair way back. | SRS `FR-04`, `FR-07`, `BR-01`, `BR-04`, `BR-10`, `BR-15`, `BR-16`; SDS 2.3; `F-02` v1.4; `F-03` v1.4; STS 1.1b |
| `C-25` | Sprint 2 and Sprint 3 migrations renumbered in implementation order: `005_ticket_recall`, `006_ticket_feedback`, `007_ticket_items` (were `004`-`006` in the 23 Nov contracts). A recall (`BR-14`) does not extend the 60-second call window of `BR-15`; a recalled ticket still becomes `MISSED` 60 s after `called_at`. | Migration `004` was taken by the Lab 7 change `C-24` (agreed in the PR #31 review). The recall rule needed a decision once `MISSED` existed; the simplest consistent rule was chosen and can be revisited. | SDS 2.3, `F-05`, `F-06`, `F-07`, Sprint 2 and 3 STS |

---

## 5. Sprint 1 Continuity & Lab 5–7 Change / Defect Register

Tracks operational findings from Lab 5 deployment, Lab 6 peer UAT, and Lab 7 maintenance for Deliverable 2 Part A continuity (Sprint 1 baseline: `v1.4.0` / `13f3527`, Cloud Run `v2.6.0` / `3ac1ed9`).

| ID | Source | Affected Req / Feature | Accepted Decision | Status | Fix / Release | Re-test Outcome |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| `CHG-L5-01` | Lab 5 (`PR #16`) | `NFR-03`, Cloud SQL `db-f1-micro` | Added `PG_POOL_MAX` env var (set to `5` on Cloud Run) so pooled connections stay under the 25-connection limit. | Resolved | `v2.3.0` (`PR #17`) | Cloud Run `/api/ready` + `C-04`/`C-05` pass |
| `CHG-L5-02` | Lab 5 (`PR #19`, `#21`) | `R-08`, `C-06`, `/api/health` | `deploy/release.sh` sets `APP_VERSION=<SHA>`; `/api/health` and global `ReleaseBanner` surface live deployed commit. | Resolved | `v2.6.0` (`PR #22`) | Verified live on `omkoi-queue-00006-8z7` |
| `UAT-L6-01` | Lab 6 (Sprint 1 UAT) | Sprint 1 (`F-01`–`F-04`) | Group QuickOrder ran the Sprint 1 UAT on `v2.6.0` (`3ac1ed9`). UAT-01 was first blocked by an older ticket on the counter (not a defect, `BR-10`); the queues were reset and UAT-01 rerun. | Accepted with minor limitations | `v2.6.0` | Final re-test on `v3.0.0`: `docs/final/uat-pack.md` |
| `MNT-L7-01` | Lab 7 (Maintenance), issue #28 | `BR-01`, `BR-04`, `BR-10`, new `BR-15`, `BR-16`; `F-02`, `F-03` | Approved change `C-24`: a `CALLED` ticket not served within 60 s becomes `MISSED`; staff restore once within 8 h. | Released | `v2.7.0` (PR #31 `9ecbb8b`, release PR #32 `0d8c73e`) | Server 112 / client 26 tests pass on `ef64e31`; post-deploy check pending |
| `DEF-I-01`..`DEF-I-22` | Team test pass on `3ac1ed9` (issues #33-#35, then #45-#48) | see 5.1 | 22 findings `I-01`..`I-22`, fixed in Release 4 (Final Delivery). | See 5.1 | See 5.1 | See 5.1 |
| `CDX-01` | Lab 6 TA controlled defect exercise, issue #29 | `BR-10`, `AC-15` | Injected on `exercise/cdx-01` only; never on `main`. | Resolved on the exercise branch | Tag `cdx-01-fixed` (PR #30) | Regression test green |

### 5.1 Final Delivery findings (`I-01` to `I-22`)

From the team test pass on `3ac1ed9`. Each fix had a failing test first, then the fix; all are merged to `staging` and released together as `v3.0.0` (Final Delivery). Re-test results are from the merge commit of each PR (`89bb534`, `eab6083`, `df3037d`).

| Finding | Severity | Problem | Fix commit | PR | Re-test |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `I-01` | High | API exits when a database connection drops | `3976aa4` | PR #50 | Passed: TEST-41 |
| `I-02` | High | Re-seed reverts admin counter edits and restores removed staff | `1953c4c` | PR #51 | Passed: TEST-50 |
| `I-03` | High | NUL character in a text field returns 500 | `3976aa4` | PR #50 | Passed: TEST-42 |
| `I-04` | Medium | Malformed URL or body encoding returns 500; oversized body reported as invalid JSON | `3976aa4` | PR #50 | Passed: TEST-43, TEST-48 |
| `I-05` | Medium | Parallel staff-assignment saves return 500 | `3976aa4` | PR #50 | Passed: TEST-44 |
| `I-06` | Medium | No limit on failed sign-ins (new `BR-17`) | `3976aa4` | PR #50 | Passed: TEST-45 |
| `I-07` | Medium | Console breaks when the selected counter is un-assigned | `3273cac` | PR #52 | Passed: TEST-56 |
| `I-08` | Medium | Late answer for the previous tab overwrites the queue | `3273cac` | PR #52 | Passed: TEST-57 |
| `I-09` | Medium | Error banners never clear | `3273cac`, `ca62095` | PR #52 | Passed: TEST-58 |
| `I-10` | Medium | Call-next can skip the oldest waiting guest (`BR-10`) | `1953c4c` | PR #51 | Passed: TEST-51 |
| `I-11` | Medium | Unbounded ticket lists; console re-downloads history every 10 s | `1953c4c` | PR #51 | Passed: TEST-52 |
| `I-12` | Low | Internal staff notes and event log returned to the customer | `1953c4c` | PR #51 | Passed: TEST-53 |
| `I-13` | Low | Estimated wait ignores guests being called or served | not fixed (decision D-6) | — | Known limitation |
| `I-14` | Low | Non-canonical ids accepted | `3976aa4` | PR #50 | Passed: TEST-46 |
| `I-15` | Low | `assigned_staff_id` keeps the caller when another staff member serves | `1953c4c` | PR #51 | Passed: TEST-54 |
| `I-16` | Low | No security response headers | `3976aa4` | PR #50 | Passed: TEST-47 |
| `I-17` | Low | Static bundle uncompressed and not cacheable | `3976aa4` | PR #50 | Passed: TEST-48 |
| `I-18` | Low | Sign-out with a dead session keeps the cookie; failures silent | `3976aa4`, `3273cac` | PR #50, #52 | Passed: TEST-49, TEST-59 |
| `I-19` | Low | Two counters can share a name | `1953c4c` | PR #51 | Passed: TEST-55 |
| `I-20` | Low | Ticket times, reasons and station not shown; note dialog accessibility | `3273cac` | PR #52 | Passed: TEST-60, TEST-61, TEST-62 |
| `I-21` | Low | Playwright not in CI; npm not in Dependabot; `npm audit` advisories | issue #48 (this change) | issue #48 | Passed: TEST-64; CI job `test-and-docker`; `npm audit` 0 |
| `I-22` | Low | Documentation does not match the code | issue #48 (this change) | issue #48 | Passed: document review (`grep` checks) |

### 5.2 Tester gate findings (`N-01` to `N-08`, `R2-01`, `R2-02`, `R3-01`, `R3-02`)

Gate run 1 on `570ab02` (6 Dec): FAIL on `N-01`. Fixed in #55 / PR #56 (`2b4e759` red, `cf6c902` fix). Gate run 2 on `05857bb`: PASS for `N-01`, `N-04`, `N-06`, `N-08`; two new Lows found, fixed in #57 / PR #58 (`ce63866` red, `8c1b5ee` fix). Gate run 3 on `c9f9183`: FAIL; `R2-02` did not cover long counter names (`R3-02`) and one lock path remained (`R3-01`); fixed in #59 (`0061f7d` red, `8bcbe79` fix). A focused gate run 4 on the merged `staging` is the last gate step before the release PR.

| Finding | Severity | Problem | Fix commit | PR | Re-test |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `N-01` | Medium | Parallel sign-ins bypass the `BR-17` limit | `cf6c902` | PR #56 | Passed: TEST-66 (repeated 5 times) |
| `N-04` | Low | Restore after a staff no-show answers `RESTORE_WINDOW_CLOSED` | `cf6c902` | PR #56 | Passed: TEST-67 |
| `N-06` | Low | SDS section 4 names a guard that does not exist | `cf6c902` | PR #56 | Passed: gate run 2 (every guard in SDS section 4 found in `server/src`) |
| `N-08` | Low | Long text without spaces widens `/staff`, `/queue`, `/admin` | `cf6c902` | PR #56 | Passed: TEST-68 at 375, 768, 1280 px |
| `N-02`, `N-03`, `N-05`, `N-07` | Low | See release notes section 3 | not fixed (known limitations) | — | Known limitation; unchanged in gate run 2 |
| `R2-01` | Low | A successful sign-in in flight clears an active `BR-17` lock | `8c1b5ee` | PR #58 | Passed: TEST-69 |
| `R2-02` | Low | `N-08` rule splits short words in the analytics table | `8c1b5ee`, completed in #59 | PR #58 | Headers passed in gate run 3; long names: see `R3-02` |
| `R3-01` | Low | A lock is not stored when a concurrent success deleted the row mid-burst | `8bcbe79` | PR for #59 | Passed: TEST-71; 18 correct-first/middle/last bursts store the lock |
| `R3-02` | Low | A 120-character counter name splits mid-word in the analytics table | `8bcbe79` | PR for #59 | Passed: TEST-70 with a 120-character name at 375, 768, 1280 px |

**Known limitations released with `v3.0.0`:** `I-13`: `aheadCount` and `estWaitMins` count `WAITING` tickets only, not guests being called or served, and there is no limit on how often a counter calls (decisions D-6, D-12). `npm audit` reports no open advisory in `server/`, `client/` or `e2e/` on `688bd8e`.

---

## 6. Sprint 2 and Sprint 3 Completion Status (updated 5 Dec 2026, `staging` `df3037d`)

"Verified" means its automated test ran and passed on the stated commit. "Released" means reviewed, merged and tagged on `main`.

| Feature | AC | Implemented | Verification (file, test ID) | Result on `df3037d` | Release |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `F-05` (Sprint 2) | `AC-21` | Yes | `server/tests/ticket-items.test.ts` `TEST-26`; `client/src/__tests__/OrderItems.test.tsx` `TEST-29` | Passed | Released `v3.0.0-rc1` (PR #39, release PR #40) |
| `F-05` | `AC-22` | Yes | `ticket-items.test.ts` `TEST-27` | Passed | Released `v3.0.0-rc1` (PR #39, release PR #40) |
| `F-05` | `AC-23` | Yes | `ticket-items.test.ts` `TEST-27` | Passed | Released `v3.0.0-rc1` (PR #39, release PR #40) |
| `F-05` | `AC-24` | Yes | `ticket-items.test.ts` `TEST-28` | Passed | Released `v3.0.0-rc1` (PR #39, release PR #40) |
| `F-06` (Sprint 2) | `AC-25` | Yes | `server/tests/audit-recall.test.ts` `TEST-30`; `client/src/__tests__/AuditRecall.test.tsx` `TEST-33` | Passed | Released `v3.0.0-rc1` (PR #37, release PR #40) |
| `F-06` | `AC-26` | Yes | `audit-recall.test.ts` `TEST-31`; `AuditRecall.test.tsx` `TEST-33` | Passed | Released `v3.0.0-rc1` (PR #37, release PR #40) |
| `F-06` | `AC-27` | Yes | `audit-recall.test.ts` `TEST-32` | Passed | Released `v3.0.0-rc1` (PR #37, release PR #40) |
| `F-07` (Sprint 3) | `AC-28` | Yes | `server/tests/feedback.test.ts` `TEST-34`; `client/src/__tests__/FeedbackCard.test.tsx` `TEST-36` | Passed | Released `v3.0.0-rc1` (PR #38, release PR #40) |
| `F-07` | `AC-29` | Yes | `feedback.test.ts` `TEST-35` | Passed | Released `v3.0.0-rc1` (PR #38, release PR #40) |
| `F-07` | `AC-30` | Yes | `feedback.test.ts` `TEST-35` | Passed | Released `v3.0.0-rc1` (PR #38, release PR #40) |
| `F-08` (Sprint 3) | `AC-31`-`AC-33` | Yes | `server/tests/analytics.test.ts` `TEST-37`; `client/src/__tests__/AnalyticsPage.test.tsx` `TEST-38`; browser `TEST-64` | Passed | On `staging` (PR #43); released as `v3.0.0` |

Whole suite on `df3037d`: server 166 passed, client 58 passed. Since issue #48 the CI job `test-and-docker` also runs Playwright `TEST-19`, `TEST-25` and `TEST-64` at 375, 768 and 1280 px; `TEST-64` covers the Sprint 2 to 4 screens (items, recall, missed and restore, rating, audit history, analytics). The manual checks `MC-01`, `MC-02` are run on the release.
