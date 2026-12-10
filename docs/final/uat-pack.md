# Final UAT Pack (`v3.0.0`)

Independent user acceptance test of the deployed `v3.0.0` by another team (issue #42). It reruns the Sprint 1 cases accepted in Lab 6 on `v2.6.0` and adds Lab 7 (missed, restore), Release 3 (items, audit history, recall), Release 4 (rating, analytics) and the re-tests of the findings fixed for the Final Delivery.

## 1. Setup

| Item | Value |
| :--- | :--- |
| Version under test | `v3.0.0`: the commit shown by `GET /api/health` (`version`) and in the release banner. Write it in every row. |
| URL and accounts | Sent through the private course handoff only (never in Git or the PDF): 1 admin, 2 staff, 2 customers. |
| Viewports | Phone 375 px, tablet 768 px, desktop 1280 px. Any page that scrolls sideways fails its case. |
| Precondition | Before each session the Product Team clears every counter in `/staff` (filter **Active**): each `WAITING`, `CALLED` or `MISSED` ticket is cancelled with the reason "UAT reset". Each case below then starts on an empty counter. |
| Result values | `PASS` · `FAIL` · `BLOCKED` (precondition not met; not a defect). A `FAIL` is fixed, redeployed as `v3.0.{n}` and the case is run again on that version. |

## 2. Cases

Fill in **actual**, **tester**, **version** and **result** for every row.

| Case | Area | Steps | Expected | Actual | Tester | Version | Result |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| UAT-01 | Lab 6: join and serve (`F-02`, `F-03`) | Customer joins Slow Bar (party 2). Staff opens the SB tab, enters a station name, presses **Call next**, **Start serving**, **Complete** with a summary. Customer reloads `/queue`. | Ticket `SB-xxx` goes `WAITING` → `CALLED` → `SERVING` → `COMPLETED`; the customer sees it under Earlier tickets with "Served: <summary>" and the times. | | | | |
| UAT-02 | Lab 6: one active ticket per counter (`BR-01`) | Customer with a waiting SB ticket presses Join SB again (or reloads and tries). | No second ticket; the counter card says "In queue", or a `409` message is shown. | | | | |
| UAT-03 | Lab 6: paused counter (`BR-02`) | Customer opens `/queue` and finds the Roastery counter. | It shows "Closed to new guests" and has no Join button. | | | | |
| UAT-04 | Lab 6: staff counter scope (`BR-09`) | Dessert staff signs in and opens `/staff`. | Only the counters assigned to them appear as tabs; no Slow Bar tab. | | | | |
| UAT-05 | Lab 6: customer cancel (`FR-05`, `BR-05`) | Customer joins, presses **Cancel ticket**, enters a reason of 3+ characters, confirms. | Ticket `CANCELLED`; the reason is shown on the card; a reason under 3 characters is refused with a message. | | | | |
| UAT-06 | Lab 7: missed call (`BR-15`) | Staff calls a customer; nobody serves for 60 s; customer reloads. | Ticket `MISSED`; the card says "Missed · show <code> at the counter by <time>". | | | | |
| UAT-07 | Lab 7: restore (`BR-16`) | Staff opens the MISSED row and presses **Restore**, then **Call next**. | The ticket is `WAITING` at the front and is the next one called. | | | | |
| UAT-08 | Release 3: order items (`F-05`, `BR-13`) | Customer opens **Order items** on a waiting ticket, adds 2 of a menu item with a brew note. Staff opens the same ticket's items. | Both see the item, quantity, price and total; quantity 0 or 21 is refused with a message. | | | | |
| UAT-09 | Release 3: recall (`F-06`, `BR-14`) | Staff presses **Recall guest** on a `CALLED` ticket. Customer reloads. | Staff row shows "Recalled 1x"; the customer card shows "Recalled 1x · go to the counter". | | | | |
| UAT-10 | Release 3: audit history (`F-06`) | Customer and staff open **Audit history** on a completed ticket. | Each step from Joined to COMPLETED with who and when; the customer does not see staff-only notes. | | | | |
| UAT-11 | Release 4: rating (`F-07`, `BR-08`) | Customer rates a completed ticket 5 stars with a note, then tries to rate it again. | "Rated 5 of 5" is shown; no second rating form. Staff sees the rating on the row. | | | | |
| UAT-12 | Release 4: analytics (`F-08`) | Staff opens **Analytics** for today. | Totals, per-counter table and hourly throughput include today's tickets; only assigned counters appear for staff; the admin sees all. | | | | |
| UAT-13 | Admin counters (`F-04`, `BR-11`) | Admin renames a counter, pauses and resumes it, then tries to rename another counter to the same name in another case. | Rename and pause take effect for customers on reload; the duplicate name is refused ("already exists"). | | | | |
| UAT-14 | Re-test `I-02`: data survives a release | After the Product Team redeploys, the admin checks the counter renamed in UAT-13 and the customer checks a completed ticket. | The rename, the pause state and the completed ticket are unchanged. | | | | |
| UAT-15 | Re-test `I-06`: sign-in limit (`BR-17`) | Enter a wrong password 5 times for one test account, then the right one. | Even the right password is refused with "Too many failed sign-ins. Try again in 15 minutes."; sign-in works again after 15 minutes. Use a spare account. | | | | |
| UAT-16 | Re-test `I-07`, `I-09`: console and banners | Admin removes the staff member from the counter they have open; the staff member waits up to 10 s. | The console moves to a counter still assigned, with no stuck error banner. | | | | |
| UAT-17 | Re-test `I-18`: sign out | Sign out from any page, then press Back. | Signed out; protected pages send you to sign-in. | | | | |
| UAT-18 | Re-test `I-20`: ticket details and dialog | Staff cancels a guest's ticket with a reason. Customer reloads. Staff opens a note dialog and presses **Escape**. | The customer sees "Cancelled: <reason>" and the times; the dialog closes and focus returns to its button. | | | | |
| UAT-19 | Responsive (`NFR-05`) | Repeat UAT-01 on a 375 px phone and a 768 px tablet. | Every page fits without sideways scrolling; buttons are usable. | | | | |

## 3. Decision

| Item | Value |
| :--- | :--- |
| Testing team | |
| Date and time | |
| Version (commit) | |
| Decision | `ACCEPTED` · `ACCEPTED WITH MINOR LIMITATIONS` · `REJECTED` |
| Open findings | case, severity, description |
