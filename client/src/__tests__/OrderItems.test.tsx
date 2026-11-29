import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { App } from "../App";
import { AuthProvider } from "../auth";
import { categories, fakeApi, ticket } from "./fakeApi";

/** TEST-29 (F-05, AC-21): the Order items panel on a ticket card. */
const boom = { id: 4, email: "boom@omkoi.coffee", fullName: "Boom", role: "CUSTOMER" };
const barista = { id: 2, email: "barista@omkoi.coffee", fullName: "Khun Noble", role: "STAFF", assignedCategoryIds: [1, 2] };
const menu = [
  { id: 1, categoryId: 1, code: "SB_DOI_MON_CHONG", name: "Doi Mon Chong Mist", description: null, priceThb: 220, isAvailable: true },
  { id: 2, categoryId: 1, code: "SB_MAE_TUEN_GESHA", name: "Mae Tuen V60 Gesha", description: null, priceThb: 190, isAvailable: true },
];
const line = (over: Record<string, unknown> = {}) => ({
  id: 50, ticketId: 10, menuItemId: 1, menuCode: "SB_DOI_MON_CHONG", menuName: "Doi Mon Chong Mist", priceThb: 220,
  quantity: 2, brewNote: "Less ice", addedByUserId: 4, addedByName: "Boom", createdAt: "2026-11-29T09:00:00Z", ...over,
});
const totals = (items: ReturnType<typeof line>[]) => ({
  items, totalItems: items.reduce((n, i) => n + i.quantity, 0), totalPriceThb: items.reduce((n, i) => n + i.quantity * i.priceThb, 0),
});

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );

describe("TEST-29 / AC-21: customer order items (component, mocked API)", () => {
  it("adds an item with quantity and note, shows totals and the badge, then removes it", async () => {
    let items: ReturnType<typeof line>[] = [];
    let sent: unknown;
    const calls = fakeApi({
      "GET /auth/me": () => ({ body: { user: boom } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets/my": () => ({ body: { tickets: [ticket({ itemCount: totals(items).totalItems })] } }),
      "GET /menu": () => ({ body: { items: menu } }),
      "GET /tickets/10/items": () => ({ body: totals(items) }),
      "POST /tickets/10/items": (body) => {
        sent = body;
        items = [line()];
        return { status: 201, body: { item: items[0] } };
      },
      "DELETE /tickets/10/items/50": () => {
        items = [];
        return { body: { deletedItemId: 50 } };
      },
    });
    renderAt("/queue");
    const card = await screen.findByRole("article", { name: "Ticket SB-001" });
    await userEvent.click(within(card).getByRole("button", { name: "Order items" }));
    expect(await within(card).findByText("No items added yet")).toBeInTheDocument();

    // An invalid quantity is stopped in the form.
    const qty = within(card).getByLabelText("Quantity");
    await userEvent.clear(qty);
    await userEvent.type(qty, "21");
    await userEvent.click(within(card).getByRole("button", { name: "Add item" }));
    expect(within(card).getByText("Quantity must be a whole number from 1 to 20.")).toBeInTheDocument();
    expect(calls).not.toContain("POST /tickets/10/items");

    await userEvent.selectOptions(within(card).getByLabelText("Menu item"), "1");
    await userEvent.clear(qty);
    await userEvent.type(qty, "2");
    await userEvent.type(within(card).getByLabelText("Brew note (optional)"), "Less ice");
    await userEvent.click(within(card).getByRole("button", { name: "Add item" }));

    const list = await within(card).findByRole("list", { name: "Items of SB-001" });
    expect(within(list).getByText(/Doi Mon Chong Mist/)).toBeInTheDocument();
    expect(within(list).getByText(/2 × 220 = 440 THB/)).toBeInTheDocument();
    expect(within(list).getByText(/Less ice/)).toBeInTheDocument();
    expect(within(card).getByText("Total: 2 items · 440 THB")).toBeInTheDocument();
    expect(await within(card).findByText("2 items")).toBeInTheDocument();
    expect(sent).toEqual({ menuItemId: 1, quantity: 2, brewNote: "Less ice" });

    await userEvent.click(within(list).getByRole("button", { name: "Remove Doi Mon Chong Mist" }));
    expect(await within(card).findByText("No items added yet")).toBeInTheDocument();
    expect(calls).toContain("DELETE /tickets/10/items/50");
  });

  it("shows the server message when the ticket is locked (409)", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: boom } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets/my": () => ({ body: { tickets: [ticket({ itemCount: 0 })] } }),
      "GET /menu": () => ({ body: { items: menu } }),
      "GET /tickets/10/items": () => ({ body: totals([]) }),
      "POST /tickets/10/items": () => ({
        status: 409, body: { error: { code: "INVALID_STATE_TRANSITION", message: "Items can no longer be changed on this ticket.", details: {} } },
      }),
    });
    renderAt("/queue");
    const card = await screen.findByRole("article", { name: "Ticket SB-001" });
    await userEvent.click(within(card).getByRole("button", { name: "Order items" }));
    await within(card).findByText("No items added yet");
    await userEvent.click(within(card).getByRole("button", { name: "Add item" }));
    expect(await within(card).findByText("Items can no longer be changed on this ticket.")).toBeInTheDocument();
  });

  it("is read-only for the customer once the ticket is SERVING", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: boom } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets/my": () => ({ body: { tickets: [ticket({ status: "SERVING", aheadCount: null, estWaitMins: null, itemCount: 2 })] } }),
      "GET /menu": () => ({ body: { items: menu } }),
      "GET /tickets/10/items": () => ({ body: totals([line()]) }),
    });
    renderAt("/queue");
    const card = await screen.findByRole("article", { name: "Ticket SB-001" });
    expect(within(card).getByText("2 items")).toBeInTheDocument();
    await userEvent.click(within(card).getByRole("button", { name: "Order items" }));
    await within(card).findByRole("list", { name: "Items of SB-001" });
    expect(within(card).queryByRole("button", { name: "Add item" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "Remove Doi Mon Chong Mist" })).toBeNull();
  });

  it("lets staff add items while SERVING", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: barista } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets": () => ({ body: { tickets: [ticket({ status: "SERVING", aheadCount: null, estWaitMins: null, itemCount: 2 })] } }),
      "GET /menu": () => ({ body: { items: menu } }),
      "GET /tickets/10/items": () => ({ body: totals([line()]) }),
    });
    renderAt("/staff");
    const row = await screen.findByRole("listitem", { name: "Ticket SB-001" });
    expect(within(row).getByText("2 items")).toBeInTheDocument();
    await userEvent.click(within(row).getByRole("button", { name: "Order items" }));
    expect(await within(row).findByRole("button", { name: "Add item" })).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Remove Doi Mon Chong Mist" })).toBeInTheDocument();
  });
});
