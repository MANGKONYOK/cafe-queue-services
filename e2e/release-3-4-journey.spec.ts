import { expect, test, type Page } from "@playwright/test";
import { CUSTOMER, STAFF_PASSWORD, expectNoHorizontalScroll, shot, signIn } from "./support/helpers.js";

// I-21: the Release 3 and 4 screens in a real browser. A second guest (Hongtae) keeps it apart from TEST-19.
const PLAN: Record<string, { prefix: string; staff: string }> = {
  "mobile-375": { prefix: "SB", staff: "barista@omkoi.coffee" },
  "tablet-768": { prefix: "EB", staff: "barista@omkoi.coffee" },
  "desktop-1280": { prefix: "DL", staff: "dessert@omkoi.coffee" },
};

const open = (page: Page, label: string, scope = page.locator("body")) => scope.getByRole("button", { name: label }).click();

test("TEST-64 / I-21, F-05 to F-08, BR-15, BR-16: items, recall, missed and restore, rating, audit history, analytics", async ({ page, browser }, info) => {
  test.setTimeout(180_000); // BR-15: the guest really waits out the 60 s call window
  const { prefix, staff } = PLAN[info.project.name];

  // F-05: the guest joins and adds an item.
  await signIn(page, "hongtae@omkoi.coffee", CUSTOMER.password());
  await page.getByRole("button", { name: `Join ${prefix} queue` }).click();
  const card = page.getByRole("article", { name: new RegExp(`^Ticket ${prefix}-`) });
  await expect(card).toContainText("WAITING");
  const code = (await card.getAttribute("aria-label"))!.replace("Ticket ", "");
  await open(page, "Order items", card);
  await card.getByLabel("Quantity").fill("2");
  await card.getByRole("button", { name: "Add item" }).click();
  await expect(card.getByRole("list", { name: `Items of ${code}` }).getByRole("listitem")).toHaveCount(1);
  await expect(card).toContainText("2 items");
  await expectNoHorizontalScroll(page);
  await shot(page, info, "r34-1-items");

  // F-06: staff calls and recalls; the guest sees the recall.
  const staffContext = await browser.newContext({ viewport: info.project.use.viewport, baseURL: info.project.use.baseURL });
  const desk = await staffContext.newPage();
  await signIn(desk, staff, STAFF_PASSWORD());
  await desk.getByRole("tab", { name: new RegExp(`^${prefix} `) }).click();
  await desk.getByRole("button", { name: "Call next" }).click();
  const row = desk.getByRole("listitem", { name: `Ticket ${code}` });
  await expect(row).toContainText("CALLED");
  await expect(row).toContainText("2 items");
  await row.getByRole("button", { name: "Recall guest" }).click();
  await expect(row).toContainText("Recalled 1x");
  await page.reload();
  await expect(card.getByRole("status")).toContainText("Recalled 1x · go to the counter");
  await expectNoHorizontalScroll(desk);
  await shot(desk, info, "r34-2-recalled");

  // BR-15 / BR-16: the guest misses the call, then staff restores them to the front of the line.
  await expect(async () => {
    await page.reload();
    await expect(card.getByRole("status")).toContainText(`Missed · show ${code} at the counter`, { timeout: 1_000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });
  await desk.reload();
  await desk.getByRole("tab", { name: new RegExp(`^${prefix} `) }).click();
  await expect(row).toContainText("MISSED");
  await expect(row).toContainText("restore until");
  await shot(desk, info, "r34-3-missed");
  await row.getByRole("button", { name: "Restore" }).click();
  await expect(row).toContainText("WAITING");

  // The restored guest is called first, served and completed.
  await desk.getByRole("button", { name: "Call next" }).click();
  await expect(row).toContainText("CALLED");
  await row.getByRole("button", { name: "Start serving" }).click();
  await row.getByRole("button", { name: "Complete" }).click();
  await desk.getByLabel("Completion summary").fill("Served 2 items after a restore");
  await desk.getByRole("dialog").getByRole("button", { name: "Complete" }).click();
  await expect(row).toHaveCount(0);

  // F-07: the guest rates the visit; F-06: the audit history shows every step.
  await page.reload();
  await expect(card).toContainText("COMPLETED");
  await expect(card).toContainText("Served 2 items after a restore");
  await card.getByRole("radio", { name: "5 stars" }).click();
  await card.getByRole("button", { name: "Submit rating" }).click();
  await expect(card.getByLabel("Rated 5 of 5")).toBeVisible();
  await open(page, "Audit history", card);
  const history = card.getByRole("list", { name: `Audit history of ${code}` });
  for (const step of ["Joined → WAITING", "CALLED → MISSED", "MISSED → WAITING", "SERVING → COMPLETED"]) await expect(history).toContainText(step);
  await expectNoHorizontalScroll(page);
  await shot(page, info, "r34-4-rated");

  // F-08: staff sees the visit in the station analytics.
  await desk.getByRole("link", { name: "Analytics" }).click();
  await expect(desk).toHaveURL(/\/analytics$/);
  await expect(desk.getByRole("region", { name: "Station summary" })).toBeVisible();
  await expect(desk.getByRole("table", { name: "Counter breakdown" })).toContainText(prefix);
  await expectNoHorizontalScroll(desk);
  await shot(desk, info, "r34-5-analytics");
  await staffContext.close();
});
