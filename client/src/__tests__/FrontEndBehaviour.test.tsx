import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { admin, barista, boom, categories, fakeApi, renderAt, ticket } from "./fakeApi";

const FORBIDDEN = { status: 403, body: { error: { code: "FORBIDDEN", message: "You are not allowed to do this.", details: {} } } };
const BROKEN = { status: 500, body: { error: { code: "INTERNAL_ERROR", message: "Something went wrong.", details: {} } } };
const nextRefresh = () => act(() => vi.advanceTimersByTimeAsync(10_000));

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => vi.useRealTimers());
const user = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

describe("TEST-56 / I-07: the console follows an un-assigned counter", () => {
  it("selects SB, drops the EB list and shows no 'not allowed' banner after the admin removes EB", async () => {
    let me = { ...barista, assignedCategoryIds: [1, 2] };
    fakeApi({
      "GET /auth/me": () => ({ body: { user: me } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets": (_b, url) => {
        const id = Number(url.searchParams.get("categoryId"));
        if (!me.assignedCategoryIds.includes(id)) return FORBIDDEN;
        return { body: { tickets: [ticket({ id: id * 10, ticketCode: id === 1 ? "SB-001" : "EB-001", categoryId: id })], nextCursor: null } };
      },
    });
    renderAt("/staff");
    await user().click(await screen.findByRole("tab", { name: /^EB/ }));
    expect(await screen.findByRole("listitem", { name: "Ticket EB-001" })).toBeInTheDocument();

    me = { ...barista, assignedCategoryIds: [1] };
    await nextRefresh();
    await nextRefresh();

    expect(await screen.findByRole("listitem", { name: "Ticket SB-001" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^SB/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tab", { name: /^EB/ })).toBeNull();
    expect(screen.queryByRole("listitem", { name: "Ticket EB-001" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("TEST-57 / I-08: a late answer for the previous counter is ignored", () => {
  it("keeps the EB list when the slow SB answer arrives after it", async () => {
    let answerSb: (() => void) | undefined;
    fakeApi({
      "GET /auth/me": () => ({ body: { user: barista } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets": (_b, url) =>
        url.searchParams.get("categoryId") === "2"
          ? { body: { tickets: [ticket({ id: 20, ticketCode: "EB-001", categoryId: 2 })], nextCursor: null } }
          : new Promise((resolve) => {
              answerSb = () => resolve({ body: { tickets: [ticket()], nextCursor: null } });
            }),
    });
    renderAt("/staff");
    await user().click(await screen.findByRole("tab", { name: /^EB/ }));
    expect(await screen.findByRole("listitem", { name: "Ticket EB-001" })).toBeInTheDocument();
    await act(async () => answerSb!());
    expect(screen.getByRole("listitem", { name: "Ticket EB-001" })).toBeInTheDocument();
    expect(screen.queryByRole("listitem", { name: "Ticket SB-001" })).toBeNull();
  });
});

describe("TEST-58 / I-09: an error banner clears once the page recovers", () => {
  const failOnce = () => {
    let failed = false;
    return () => (failed ? { body: { categories } } : ((failed = true), BROKEN));
  };

  it.each([
    ["/queue", boom, { "GET /tickets/my": () => ({ body: { tickets: [], nextCursor: null } }) }, "heading", "My tickets"],
    ["/staff", barista, { "GET /tickets": () => ({ body: { tickets: [], nextCursor: null } }) }, "tablist", "Counters"],
    ["/admin", admin, { "GET /staff": () => ({ body: { staff: [] } }) }, "heading", "Counters"],
  ] as const)("on %s", async (path, who, routes, readyRole, readyName) => {
    fakeApi({ "GET /auth/me": () => ({ body: { user: who } }), "GET /categories": failOnce(), ...routes });
    renderAt(path);
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong");
    await nextRefresh();
    expect(await screen.findByRole(readyRole, { name: readyName })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("TEST-59 / I-18: a failed sign-out says so", () => {
  it("shows a message and keeps the user signed in when sign-out answers 500", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: boom } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets/my": () => ({ body: { tickets: [], nextCursor: null } }),
      "POST /auth/logout": () => BROKEN,
    });
    renderAt("/queue");
    await user().click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/sign-out failed/i);
    expect(screen.getByText("Boom")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  });
});

describe("TEST-60 / I-20, FR-04: ticket details on the guest card and the staff row", () => {
  it("shows the times, the staff cancel reason and the completion summary to the guest", async () => {
    const times = { createdAt: "2026-12-05T03:00:00Z", calledAt: "2026-12-05T03:10:00Z" };
    fakeApi({
      "GET /auth/me": () => ({ body: { user: boom } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets/my": () => ({
        body: {
          tickets: [
            ticket({ id: 11, ticketCode: "SB-002", status: "CANCELLED", ...times, cancelledAt: "2026-12-05T03:12:00Z", cancelReason: "Bar closing early", aheadCount: null }),
            ticket({ id: 12, ticketCode: "EB-001", categoryId: 2, status: "COMPLETED", ...times, completedAt: "2026-12-05T03:30:00Z", completionSummary: "Served 2x Dirty", aheadCount: null }),
          ],
          nextCursor: null,
        },
      }),
    });
    renderAt("/queue");
    const cancelled = await screen.findByRole("article", { name: "Ticket SB-002" });
    expect(within(cancelled).getByText(/Bar closing early/)).toBeInTheDocument();
    expect(within(cancelled).getByText(/Joined \d{1,2}:\d{2}/)).toBeInTheDocument();
    expect(within(cancelled).getByText(/Called \d{1,2}:\d{2}/)).toBeInTheDocument();
    const completed = screen.getByRole("article", { name: "Ticket EB-001" });
    expect(within(completed).getByText(/Served 2x Dirty/)).toBeInTheDocument();
    expect(within(completed).getByText(/Completed \d{1,2}:\d{2}/)).toBeInTheDocument();
  });

  it("shows the station and the staff member on a staff row", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: barista } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets": () => ({
        body: { tickets: [ticket({ status: "CALLED", counterName: "Slow Bar 1", assignedStaffName: "Khun Noble", aheadCount: null })], nextCursor: null },
      }),
    });
    renderAt("/staff");
    const row = await screen.findByRole("listitem", { name: "Ticket SB-001" });
    expect(within(row).getByText(/Slow Bar 1/)).toBeInTheDocument();
    expect(within(row).getByText(/Khun Noble/)).toBeInTheDocument();
  });
});

describe("TEST-61 / I-20: the note dialog handles focus", () => {
  it("moves focus in, keeps Tab inside, and closes on Escape back to its button", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: barista } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets": () => ({ body: { tickets: [ticket()], nextCursor: null } }),
    });
    renderAt("/staff");
    const u = user();
    const row = await screen.findByRole("listitem", { name: "Ticket SB-001" });
    const opener = within(row).getByRole("button", { name: "Cancel" });
    await u.click(opener);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("textbox")).toHaveFocus();
    for (let i = 0; i < 6; i++) {
      await u.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
    await u.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener).toHaveFocus();
  });
});

describe("TEST-62 / I-20: a tab that becomes visible refreshes at once", () => {
  it("loads again on visibilitychange without waiting 10 s", async () => {
    const calls = fakeApi({
      "GET /auth/me": () => ({ body: { user: boom } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets/my": () => ({ body: { tickets: [], nextCursor: null } }),
    });
    renderAt("/queue");
    await screen.findByText(/No active tickets/);
    const before = calls.filter((c) => c === "GET /tickets/my").length;
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    await vi.waitFor(() => expect(calls.filter((c) => c === "GET /tickets/my").length).toBe(before + 1));
  });
});

describe("TEST-63 / 4.2 warning 2: the join form ends the session on 401", () => {
  it("sends the guest to sign-in instead of showing the 401 message", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: boom } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets/my": () => ({ body: { tickets: [], nextCursor: null } }),
      "POST /tickets": () => ({ status: 401, body: { error: { code: "UNAUTHORIZED", message: "Authentication required.", details: {} } } }),
    });
    renderAt("/queue");
    await user().click((await screen.findAllByRole("button", { name: /^Join/ }))[0]);
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByText("Authentication required.")).toBeNull();
  });
});

describe("TEST-58 / I-09 (PR #52 review): a failed counter action keeps its banner on /admin", () => {
  it.each([
    ["Pause", 500, "Something went wrong"],
    ["Pause", 409, "A counter with this code, prefix or name already exists."],
  ])("%s answering %i", async (button, status, message) => {
    const error = { code: status === 409 ? "DUPLICATE_CATEGORY" : "INTERNAL_ERROR", message, details: {} };
    fakeApi({
      "GET /auth/me": () => ({ body: { user: admin } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /staff": () => ({ body: { staff: [] } }),
      "PATCH /categories/1": () => ({ status, body: { error } }),
    });
    renderAt("/admin");
    const card = await screen.findByRole("article", { name: "Counter SB" });
    await user().click(within(card).getByRole("button", { name: button }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.getByRole("alert")).toHaveTextContent(message);
  });
});
