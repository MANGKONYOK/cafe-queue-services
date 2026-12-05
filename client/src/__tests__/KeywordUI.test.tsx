import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { admin, boom, categories, fakeApi, renderAt, ticket } from "./fakeApi";

// Issue #49 (4.7, D-11): the scope comment's keyword texts; old and new are listed in the PR.
const inSeconds = (s: number) => new Date(Date.now() + s * 1000).toISOString();
const restoreDeadline = "2026-11-29T16:00:00Z";
const hhmm = new Date(restoreDeadline).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function guestWith(tickets: unknown[], cats = categories) {
  fakeApi({
    "GET /auth/me": () => ({ body: { user: boom } }),
    "GET /categories": () => ({ body: { categories: cats } }),
    "GET /tickets/my": () => ({ body: { tickets, nextCursor: null } }),
  });
  renderAt("/queue");
}
const counterCard = (name: string) => screen.getByRole("heading", { name }).closest("article") as HTMLElement;

describe("TEST-65 / issue #49 given-when-then 1 to 4: the guest page in keywords", () => {
  it("1: a waiting ticket with nobody ahead shows '0 ahead · next'", async () => {
    guestWith([ticket({ aheadCount: 0 })]);
    const card = await screen.findByRole("article", { name: "Ticket SB-001" });
    expect(within(card).getByText("0 ahead · next")).toBeInTheDocument();
  });

  it("2: a called ticket shows 'Go to Slow Bar 1' and the countdown", async () => {
    guestWith([ticket({ status: "CALLED", counterName: "Slow Bar 1", aheadCount: null, callDeadline: inSeconds(45) })]);
    const card = await screen.findByRole("article", { name: "Ticket SB-001" });
    expect(within(card).getByText(/^Go to Slow Bar 1 ·/)).toBeInTheDocument();
    expect(within(card).getByText(/0:4\d left/)).toBeInTheDocument();
  });

  it("3: a missed ticket shows 'Missed · show <code> at the counter by <time>'", async () => {
    guestWith([ticket({ status: "MISSED", aheadCount: null, missedAt: "2026-11-29T08:00:00Z", restoreDeadline })]);
    const card = await screen.findByRole("article", { name: "Ticket SB-001" });
    expect(within(card).getByRole("status")).toHaveTextContent(`Missed · show SB-001 at the counter by ${hhmm}`);
  });

  it("4: a paused counter shows 'Closed to new guests' and no Join button", async () => {
    guestWith([]);
    await screen.findByText("No active tickets - join a counter below");
    const rc = counterCard(categories[3].name);
    expect(within(rc).getByText("Closed to new guests")).toBeInTheDocument();
    expect(within(rc).queryByRole("button", { name: /^Join/ })).toBeNull();
  });
});

describe("TEST-65 / issue #49 rows 1, 2, 4, 6, 8, 10, 11: the other keyword texts", () => {
  it("shortens the counter card, the queue line, the recall and the serving notice", async () => {
    const busy = categories.map((c) => (c.id === 1 ? { ...c, waitingCount: 3 } : c));
    guestWith(
      [
        ticket({ aheadCount: 3, estWaitMins: 24 }),
        ticket({ id: 11, ticketCode: "EB-001", categoryId: 2, status: "CALLED", counterName: "Espresso 1", recallCount: 1, aheadCount: null, callDeadline: inSeconds(50) }),
        ticket({ id: 12, ticketCode: "DL-001", categoryId: 3, status: "SERVING", aheadCount: null }),
      ],
      busy,
    );
    expect(within(await screen.findByRole("article", { name: "Ticket SB-001" })).getByText("3 ahead · ~24 min")).toBeInTheDocument();
    expect(within(screen.getByRole("article", { name: "Ticket EB-001" })).getByText("Recalled 1x · go to the counter")).toBeInTheDocument();
    expect(within(screen.getByRole("article", { name: "Ticket DL-001" })).getByText("Preparing")).toBeInTheDocument();
    const sb = counterCard(categories[0].name);
    expect(within(sb).getByText((_, el) => el?.tagName === "P" && el.textContent === "SB · 3 waiting · ~12 min/guest")).toBeInTheDocument();
    expect(within(sb).getByText("In queue")).toBeInTheDocument();
  });

  it("drops the line under the sign-in title", async () => {
    fakeApi({ "GET /auth/me": () => ({ status: 401, body: { error: { code: "UNAUTHORIZED", message: "Authentication required.", details: {} } } }) });
    renderAt("/login");
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByText("Sign in to join a counter or run the queue.")).toBeNull();
  });

  it("shows the counter prefix once on the admin card", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: admin } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /staff": () => ({ body: { staff: [] } }),
    });
    renderAt("/admin");
    const card = await screen.findByRole("article", { name: "Counter SB" });
    expect(within(card).getByText((_, el) => el?.tagName === "P" && el.textContent === "SLOW_BAR · SB · 0 waiting · 12 min per guest")).toBeInTheDocument();
  });
});
