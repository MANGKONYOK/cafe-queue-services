import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { App } from "../App";
import { AuthProvider } from "../auth";
import { categories, fakeApi, ticket } from "./fakeApi";

/** TEST-36 (F-07, AC-28): rating form on a completed ticket and the read-only rating afterwards. */
const boom = { id: 4, email: "boom@omkoi.coffee", fullName: "Boom", role: "CUSTOMER" };
const barista = { id: 2, email: "barista@omkoi.coffee", fullName: "Khun Noble", role: "STAFF", assignedCategoryIds: [1, 2] };
const done = (over: Record<string, unknown> = {}) =>
  ticket({ status: "COMPLETED", aheadCount: null, estWaitMins: null, completionSummary: "Served V60", feedback: null, ...over });

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );

describe("TEST-36 / AC-28: customer rating (component, mocked API)", () => {
  it("submits 5 stars with a note and then shows the rating read-only", async () => {
    let mine = [done()];
    let sent: unknown;
    const calls = fakeApi({
      "GET /auth/me": () => ({ body: { user: boom } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets/my": () => ({ body: { tickets: mine } }),
      "POST /tickets/10/feedback": (body) => {
        sent = body;
        const feedback = { id: 1, ticketId: 10, customerId: 4, rating: 5, comment: "Clean floral finish", createdAt: "2026-11-29T09:00:00Z" };
        mine = [done({ feedback })];
        return { status: 201, body: { feedback } };
      },
    });
    renderAt("/queue");
    const card = await screen.findByRole("article", { name: "Ticket SB-001" });
    const submit = within(card).getByRole("button", { name: "Submit rating" });

    // No star chosen yet: nothing is sent.
    await userEvent.click(submit);
    expect(within(card).getByText("Choose 1 to 5 stars.")).toBeInTheDocument();
    expect(calls).not.toContain("POST /tickets/10/feedback");

    await userEvent.click(within(card).getByRole("radio", { name: "5 stars" }));
    await userEvent.type(within(card).getByLabelText("Tasting note (optional)"), "Clean floral finish");
    await userEvent.click(submit);

    expect(await within(card).findByLabelText("Rated 5 of 5")).toBeInTheDocument();
    expect(within(card).getByText("“Clean floral finish”")).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Submit rating" })).toBeNull();
    expect(sent).toEqual({ rating: 5, comment: "Clean floral finish" });
  });

  it("shows the server message when the ticket was already rated (409)", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: boom } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets/my": () => ({ body: { tickets: [done()] } }),
      "POST /tickets/10/feedback": () => ({
        status: 409, body: { error: { code: "DUPLICATE_FEEDBACK", message: "This ticket has already been rated.", details: {} } },
      }),
    });
    renderAt("/queue");
    const card = await screen.findByRole("article", { name: "Ticket SB-001" });
    await userEvent.click(within(card).getByRole("radio", { name: "3 stars" }));
    await userEvent.click(within(card).getByRole("button", { name: "Submit rating" }));
    expect(await within(card).findByText("This ticket has already been rated.")).toBeInTheDocument();
  });

  it("offers no rating form on a ticket that is not completed", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: boom } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets/my": () => ({ body: { tickets: [ticket({ status: "CANCELLED", aheadCount: null, estWaitMins: null, cancelReason: "Left" })] } }),
    });
    renderAt("/queue");
    const card = await screen.findByRole("article", { name: "Ticket SB-001" });
    expect(within(card).queryByRole("button", { name: "Submit rating" })).toBeNull();
  });

  it("shows the guest's rating to staff on a completed row", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: barista } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets": () => ({
        body: { tickets: [done({ feedback: { rating: 4, comment: "Bright and sweet", createdAt: "2026-11-29T09:00:00Z" } })] },
      }),
    });
    renderAt("/staff");
    await userEvent.selectOptions(await screen.findByRole("combobox"), "COMPLETED");
    const row = await screen.findByRole("listitem", { name: "Ticket SB-001" });
    expect(within(row).getByLabelText("Rated 4 of 5")).toBeInTheDocument();
    expect(within(row).getByText("“Bright and sweet”")).toBeInTheDocument();
  });
});
