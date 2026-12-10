# Release Notes `v3.0.0` (Final Delivery)

`v3.0.0` is the final product: `v3.0.0-rc1` (`5c1f91a`, Sprint 2 and `F-07`) plus `F-08` analytics, the fixes for the 22 findings of the team test pass, the pipeline and documentation work, and the keyword UI. The commit is the merge of the release PR `staging` → `main`; `GET /api/health` returns it as `version`.

## 1. What changed since `v3.0.0-rc1`

| PR | Issue | Change |
| :--- | :--- | :--- |
| #43, #44 | #41 | `F-08` station analytics (`GET /api/analytics/summary`, `/analytics`); code cleanup without behaviour change. |
| #50 | #45 | API robustness and security: pool errors and `SIGTERM` (`I-01`), control characters `400` (`I-03`), 4xx kept (`I-04`), parallel staff saves (`I-05`), sign-in limit `BR-17` (`I-06`), canonical ids (`I-14`), security headers (`I-16`), compressed and cached bundle (`I-17`), logout without a session (`I-18`). |
| #51 | #46 | Queue rule and data: re-seed keeps admin edits (`I-02`), call-next never skips the oldest (`I-10`), paged lists (`I-11`), no staff-only data for customers (`I-12`), serving staff recorded (`I-15`), unique counter names (`I-19`). Migrations `008`-`010`. |
| #52 | #47 | Front-end behaviour: console follows un-assigned counters (`I-07`), late answers ignored (`I-08`), banners clear (`I-09`), sign-out failure shown (`I-18`), ticket times and details, dialog focus, refresh on visible (`I-20`). |
| #53 | #48 | Playwright journeys in CI at 375, 768, 1280 px (`TEST-64` for Release 3 and 4 screens), Dependabot for npm, `npm audit` 0 (`I-21`); documents match the code (`I-22`). |
| #54 | #49 | Keyword UI: 11 shorter texts on `/login`, `/queue` and `/admin`. |
| #56 | #55 | Tester gate run 1 fixes: parallel sign-ins cannot pass the `BR-17` limit (`N-01`); restore after a staff no-show is `INVALID_STATE_TRANSITION` (`N-04`); SDS guard name (`N-06`); long words wrap (`N-08`). |
| #58 | #57 | Tester gate run 2 fixes: a successful sign-in never clears an active lock (`R2-01`, `BR-17`); analytics table headers truncate and numbers stay whole (`R2-02`, regression of `N-08`). |
| PR for `fix/59-gate-run3` | #59 | Tester gate run 3 fixes: the sign-in lock is always stored, even after a concurrent success (`R3-01`, `BR-17`); long counter names truncate in the analytics table (`R3-02`). |

The finding register with severity, fix commit and re-test is `docs/traceability.md` section 5.1.

## 2. Release steps (owner)

1. Before the deploy, on Cloud SQL: `SELECT lower(name), count(*) FROM service_categories GROUP BY 1 HAVING count(*) > 1;` returns no row (migration `010` adds a unique index on `lower(name)`).
2. Release PR `staging` → `main`, review, merge; `deploy.yml` runs `test-and-docker`, builds the image, runs the migrate job (`db:migrate` + `db:seed:prod`), deploys and smoke-tests.
3. `GET /api/health` `version` equals the merge commit; tag `v3.0.0` on that commit.
4. Final suite on the tag (server, client, Playwright, `check-secrets`), `/api/ready` under 500 ms (`NFR-04`), and the UAT pack `docs/final/uat-pack.md` run by the other team.

## 3. Known limitations

| ID | Limitation | Why it is accepted |
| :--- | :--- | :--- |
| `I-13` | `aheadCount` and `estWaitMins` count `WAITING` tickets only, not guests being called or served; a counter may call as often as it likes. | Decisions D-6, D-12: the estimate stays simple and matches `FR-04` as written. |
| `BR-17` | The sign-in limit is per email, so anyone who knows an email can lock it for 15 minutes with 5 wrong passwords. | Decision D-3: no IP limit behind Cloud Run's proxy; a lock is temporary and logs nobody out. |
| Lists | `GET /api/tickets/my` returns at most 100 tickets and the guest page has no **Load more**. | A guest holds a handful of tickets in practice; the staff console pages history 50 at a time. |
| Staging | The `test-and-docker` check is required on `main` only; a PR into `staging` can merge with a red check. | Owner decision (issue #48): the release PR into `main` and every deploy still run the full check. |
| `N-02` | A customer's audit history names the staff member and role on each staff step (`actorName`, `actorRole`), although the ticket itself no longer carries the staff name. | Low (tester gate, 6 Dec); staff names are visible at the counter anyway. Future: show "Staff" to customers. |
| `N-03` | On the staff console, a late **Load more** answer for the counter just left can fill the new counter's history until the filter changes. | Low (tester gate); needs a slow network and a tab switch during Load more. |
| `N-05` | Analytics accepts an impossible ISO timestamp (`2026-02-30T10:00:00Z` is read as 2 March) while `YYYY-MM-DD` input is checked strictly. | Low (tester gate); the dashboard sends only valid dates. |
| `N-07` | `login_attempts` keeps one row per unknown email that failed to sign in; rows are never pruned. | Low (tester gate); a periodic `DELETE` of rows older than the window is future work. |

## 4. Debt register and future work

| Item | Description | Size |
| :--- | :--- | :--- |
| Counter code from the name | Fill in the counter code and prefix from the name on the admin form (initials, then more letters on a clash, 2-5 letters), still editable. | Small: admin form, one helper, tests. |
| Counter types | A parent "bar type" (e.g. Slow Bar) with counters chosen from a dropdown. | Large: new table and migration, API, seed, SRS, SDS and `F-04` contract. |
| Wait estimate | Count `CALLED` and `SERVING` guests in the estimate (`I-13`). | Medium: query, `FR-04` and the contract. |
| Removed barista's called guests | When a staff member is un-assigned, guests they already called wait for other staff or the admin; the admin page gives no warning. | Small to medium. |
| Guest ticket history | **Load more** on `/queue` for guests with more than 100 tickets. | Small. |
