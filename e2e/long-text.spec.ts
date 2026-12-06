import { expect, test } from "@playwright/test";
import { CUSTOMER, expectNoHorizontalScroll, signIn } from "./support/helpers.js";

// Issue #55, N-08 (NFR-05): text with no spaces at its length limit wraps instead of widening the page.
const PREFIX: Record<string, string> = { "mobile-375": "LTA", "tablet-768": "LTB", "desktop-1280": "LTC" };

test("TEST-68 / N-08, NFR-05: a long counter name, special request and rating comment fit every width", async ({ page, browser }, info) => {
  const prefix = PREFIX[info.project.name];
  const name = `${prefix}${"n".repeat(117)}`; // 120 characters, the name limit
  await signIn(page, "admin@omkoi.coffee", process.env.E2E_ADMIN_PASSWORD!);
  await expect(page).toHaveURL(/\/staff$/);
  const created = await page.request.post("/api/categories", { data: { code: `LONG_${prefix}`, prefix, name, estMinsPerTicket: 5 } });
  expect(created.status()).toBe(201);
  const categoryId = (await created.json()).category.id;

  const guestContext = await browser.newContext({ viewport: info.project.use.viewport, baseURL: info.project.use.baseURL });
  const guest = await guestContext.newPage();
  await signIn(guest, "hongtae@omkoi.coffee", CUSTOMER.password());
  await expect(guest).toHaveURL(/\/queue$/);
  const joined = await guest.request.post("/api/tickets", { data: { categoryId, partySize: 1, specialRequests: "r".repeat(280) } });
  expect(joined.status()).toBe(201);
  const ticketId = (await joined.json()).ticket.id;

  // The staff row shows the 280-character request.
  await page.reload();
  await page.getByRole("tab", { name: new RegExp(`^${prefix}`) }).click();
  await expect(page.getByRole("listitem", { name: new RegExp(`^Ticket ${prefix}-`) })).toBeVisible();
  await expectNoHorizontalScroll(page);

  // The guest card shows the 500-character rating comment.
  for (const [path, body] of [
    [`/api/categories/${categoryId}/call-next`, { counterName: "Long Bar 1" }],
    [`/api/tickets/${ticketId}/serve`, {}],
    [`/api/tickets/${ticketId}/complete`, { completionSummary: "Served the long order" }],
  ] as const) {
    expect((await page.request.post(path, { data: body })).status()).toBe(200);
  }
  expect((await guest.request.post(`/api/tickets/${ticketId}/feedback`, { data: { rating: 4, comment: "c".repeat(500) } })).status()).toBe(201);
  await guest.reload();
  await expect(guest.getByRole("article", { name: new RegExp(`^Ticket ${prefix}-`) })).toContainText("COMPLETED");
  await expectNoHorizontalScroll(guest);
  await guestContext.close();

  // The admin card shows the 120-character name.
  await page.getByRole("link", { name: "Counters" }).click();
  await expect(page.getByRole("article", { name: `Counter ${prefix}` })).toBeVisible();
  await expectNoHorizontalScroll(page);
});
