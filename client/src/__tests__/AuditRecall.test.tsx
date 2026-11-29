import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { App } from "../App";
import { AuthProvider } from "../auth";
import { categories, fakeApi, ticket } from "./fakeApi";

/** TEST-33 (F-06, AC-25, AC-26): Recall guest with its badge, and the Audit History list. */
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

const event = (id: number, fromStatus: string | null, toStatus: string, actorName: string, actorRole: string, note: string | null = null) => ({
  id, ticketId: 10, fromStatus, toStatus, note, actorId: actorRole === "STAFF" ? 2 : 4, actorName, actorRole, createdAt: "2026-11-29T08:00:00Z",
});
const trail = [
  event(1, null, "WAITING", "Boom", "CUSTOMER"),
  event(2, "WAITING", "CALLED", "Khun Noble", "STAFF", "Slow Bar 1"),
];

describe("TEST-33 / AC-26: staff recall (component, mocked API)", () => {
  it("shows Recall guest on a CALLED row and the Recalled 1x badge after the click", async () => {
    let queue = [ticket({ status: "CALLED", aheadCount: null, estWaitMins: null, recallCount: 0, lastRecalledAt: null })];
    const calls = fakeApi({
      "GET /auth/me": () => ({ body: { user: barista } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets": () => ({ body: { tickets: queue } }),
      "POST /tickets/10/recall": () => {
        queue = queue.map((t) => ({ ...t, recallCount: 1, lastRecalledAt: "2026-11-29T08:01:00Z" }));
        return { body: { ticket: queue[0], event: event(3, "CALLED", "CALLED", "Khun Noble", "STAFF", "Customer re-called at counter") } };
      },
    });
    renderAt("/staff");

    const row = await screen.findByRole("listitem", { name: "Ticket SB-001" });
    expect(within(row).queryByText(/Recalled/)).toBeNull();
    await userEvent.click(within(row).getByRole("button", { name: "Recall guest" }));
    expect(await within(row).findByText("Recalled 1x")).toBeInTheDocument();
    expect(calls).toContain("POST /tickets/10/recall");
  });

  it("does not offer Recall guest on a WAITING row", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: barista } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets": () => ({ body: { tickets: [ticket()] } }),
    });
    renderAt("/staff");
    const row = await screen.findByRole("listitem", { name: "Ticket SB-001" });
    expect(within(row).queryByRole("button", { name: "Recall guest" })).toBeNull();
  });
});

describe("TEST-33 / AC-25: audit history (component, mocked API)", () => {
  it("lists the events in order with actor name, role and note on the staff row", async () => {
    const calls = fakeApi({
      "GET /auth/me": () => ({ body: { user: barista } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets": () => ({ body: { tickets: [ticket({ status: "CALLED", aheadCount: null, estWaitMins: null })] } }),
      "GET /tickets/10/events": () => ({ body: { events: trail } }),
    });
    renderAt("/staff");
    const row = await screen.findByRole("listitem", { name: "Ticket SB-001" });
    await userEvent.click(within(row).getByRole("button", { name: "Audit history" }));

    const list = await within(row).findByRole("list", { name: "Audit history of SB-001" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Joined → WAITING");
    expect(items[0]).toHaveTextContent("Boom (CUSTOMER)");
    expect(items[1]).toHaveTextContent("WAITING → CALLED");
    expect(items[1]).toHaveTextContent("Khun Noble (STAFF)");
    expect(items[1]).toHaveTextContent("Slow Bar 1");
    expect(calls).toContain("GET /tickets/10/events");
  });

  it("shows the recall notice and the audit history on the customer's ticket", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: boom } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets/my": () => ({
        body: { tickets: [ticket({ status: "CALLED", counterName: "Slow Bar 1", aheadCount: null, estWaitMins: null, recallCount: 2 })] },
      }),
      "GET /tickets/10/events": () => ({ body: { events: trail } }),
    });
    renderAt("/queue");
    const card = await screen.findByRole("article", { name: "Ticket SB-001" });
    expect(within(card).getByText("Recalled 2x - please proceed to the counter")).toBeInTheDocument();
    await userEvent.click(within(card).getByRole("button", { name: "Audit history" }));
    const list = await within(card).findByRole("list", { name: "Audit history of SB-001" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
  });

  it("shows the server message when the history cannot be loaded", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: barista } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets": () => ({ body: { tickets: [ticket({ status: "CALLED", aheadCount: null, estWaitMins: null })] } }),
      "GET /tickets/10/events": () => ({ status: 403, body: { error: { code: "FORBIDDEN", message: "You are not allowed to do this.", details: {} } } }),
    });
    renderAt("/staff");
    const row = await screen.findByRole("listitem", { name: "Ticket SB-001" });
    await userEvent.click(within(row).getByRole("button", { name: "Audit history" }));
    expect(await within(row).findByText("You are not allowed to do this.")).toBeInTheDocument();
  });
});
