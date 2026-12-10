import { expect, test } from "@playwright/test";
import { CUSTOMER, signIn } from "./support/helpers.js";

// Issue #57 R2-02, #59 R3-02 (NFR-05): headers, numbers and a 120-character counter name in "By counter" never split mid-word.
test("TEST-70 / R2-02, R3-02, NFR-05: analytics counter table headers, numbers and long names never split at every width", async ({ page, browser }, info) => {
  const prefix = { "mobile-375": "AWA", "tablet-768": "AWB", "desktop-1280": "AWC" }[info.project.name]!;
  await signIn(page, "admin@omkoi.coffee", process.env.E2E_ADMIN_PASSWORD!);
  await expect(page).toHaveURL(/\/staff$/);
  const created = await page.request.post("/api/categories", { data: { code: `WRAP_${prefix}`, prefix, name: `${prefix}${"w".repeat(117)}`, estMinsPerTicket: 5 } });
  expect(created.status()).toBe(201);
  const categoryId = (await created.json()).category.id;

  // One completed visit, so the station has activity and the table renders.
  const guestContext = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: info.project.use.viewport });
  const guest = await guestContext.newPage();
  await signIn(guest, CUSTOMER.email, CUSTOMER.password());
  await expect(guest).toHaveURL(/\/queue$/);
  const joined = await guest.request.post("/api/tickets", { data: { categoryId, partySize: 1 } });
  expect(joined.status()).toBe(201);
  const ticketId = (await joined.json()).ticket.id;
  for (const [path, body] of [
    [`/api/categories/${categoryId}/call-next`, { counterName: "Wrap check 1" }],
    [`/api/tickets/${ticketId}/serve`, {}],
    [`/api/tickets/${ticketId}/complete`, { completionSummary: "Served the visit" }],
  ] as const) {
    const step = await page.request.post(path, { data: body });
    expect(step.status(), `${path}: ${await step.text()}`).toBe(200);
  }
  await guestContext.close();

  await page.goto("/analytics");
  const table = page.getByRole("table", { name: "Counter breakdown" });
  await expect(table).toBeVisible();
  // A word is split when one word's characters sit on more than one line; breaks between words are fine.
  const split = await table.evaluate((t) => {
    const found: string[] = [];
    for (const cell of t.querySelectorAll("th, td")) {
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const m of (node.textContent ?? "").matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, m.index ?? 0);
          range.setEnd(node, (m.index ?? 0) + m[0].length);
          const lines = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
          if (lines.length > 1 && new Set(lines.map((r) => Math.round(r.top))).size > 1) found.push(m[0]);
        }
      }
    }
    return found;
  });
  expect(split, "words or numbers split across lines").toEqual([]);
  await expect(page.getByRole("columnheader", { name: "Completed" })).toHaveAttribute("title", "Completed");
  await expect(table.getByTitle(`${prefix}${"w".repeat(117)}`)).toBeVisible();
  await expect(page.locator("html")).toHaveJSProperty("scrollWidth", await page.evaluate(() => document.documentElement.clientWidth));
});
