import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { App } from "../App";
import { AuthProvider } from "../auth";
import { categories, fakeApi, ticket } from "./fakeApi";

/** Issue #28 (minor-docs 3.6): the 60 s call countdown, the MISSED notice and staff Restore. */
const boom = { id: 4, email: "boom@omkoi.coffee", fullName: "Boom", role: "CUSTOMER" };
const barista = { id: 2, email: "barista@omkoi.coffee", fullName: "Khun Noble", role: "STAFF", assignedCategoryIds: [1, 2] };

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );

const inSeconds = (s: number) => new Date(Date.now() + s * 1000).toISOString();
const missedAt = "2026-11-29T08:00:00Z";
const restoreDeadline = "2026-11-29T16:00:00Z";
const deadlineLabel = new Date(restoreDeadline).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

describe("AC-M6: customer page for a called or missed ticket (component, mocked API)", () => {
  it("shows a countdown to come to the counter while CALLED", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: boom } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets/my": () => ({
        body: { tickets: [ticket({ status: "CALLED", counterName: "Slow Bar 1", aheadCount: null, estWaitMins: null, callDeadline: inSeconds(45) })] },
      }),
    });
    renderAt("/queue");
    const card = await screen.findByRole("article", { name: "Ticket SB-001" });
    expect(within(card).getByText(/Please go to Slow Bar 1 now/)).toBeInTheDocument();
    expect(within(card).getByText(/0:4\d left/)).toBeInTheDocument();
  });

  it("shows the missed notice with the code and the restore deadline, and no cancel button", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: boom } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets/my": () => ({
        body: { tickets: [ticket({ status: "MISSED", aheadCount: null, estWaitMins: null, missedAt, restoreDeadline })] },
      }),
    });
    renderAt("/queue");
    const card = await screen.findByRole("article", { name: "Ticket SB-001" });
    expect(within(card).getByText("MISSED")).toBeInTheDocument();
    expect(within(card).getByText(`You missed your call. Show SB-001 to the barista before ${deadlineLabel} to get back in line.`)).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Cancel ticket" })).toBeNull();
  });
});

describe("AC-M3, AC-M6: staff console restore (component, mocked API)", () => {
  it("shows MISSED rows in the Active view with Restore, and restoring returns the ticket to WAITING", async () => {
    let queue = [
      ticket({ status: "MISSED", aheadCount: null, estWaitMins: null, missedAt, restoreDeadline }),
      ticket({ id: 11, ticketCode: "SB-002", customerName: "Hongtae", status: "CALLED", aheadCount: null, callDeadline: inSeconds(30) }),
    ];
    const calls = fakeApi({
      "GET /auth/me": () => ({ body: { user: barista } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets": () => ({ body: { tickets: queue } }),
      "POST /tickets/10/restore": () => {
        queue = queue.map((t) => (t.id === 10 ? { ...t, status: "WAITING", aheadCount: 0, restoreCount: 1 } : t));
        return { body: { ticket: queue[0] } };
      },
    });
    renderAt("/staff");

    const missed = await screen.findByRole("listitem", { name: "Ticket SB-001" });
    expect(within(missed).getByText("MISSED")).toBeInTheDocument();
    expect(within(missed).getByText(`restore until ${deadlineLabel}`)).toBeInTheDocument();
    const called = screen.getByRole("listitem", { name: "Ticket SB-002" });
    expect(within(called).getByText(/0:[23]\d left/)).toBeInTheDocument();

    await userEvent.click(within(missed).getByRole("button", { name: "Restore" }));
    expect(await within(missed).findByText("WAITING")).toBeInTheDocument();
    expect(calls).toContain("POST /tickets/10/restore");
  });

  it("offers MISSED in the status filter", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: barista } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets": () => ({ body: { tickets: [] } }),
    });
    renderAt("/staff");
    expect(await screen.findByRole("option", { name: "missed" })).toBeInTheDocument();
  });
});
