import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { barista, categories, fakeApi, renderAt, ticket } from "./fakeApi";

const done = (n: number) =>
  ticket({ id: 100 + n, ticketCode: `SB-${String(n).padStart(3, "0")}`, status: "COMPLETED", aheadCount: null, estWaitMins: null, completionSummary: "Served" });

describe("TEST-52 / I-11, D-9: the console loads active tickets, and finished ones 50 at a time", () => {
  it("asks for status=ACTIVE, then pages completed tickets with Load more", async () => {
    const asked: URLSearchParams[] = [];
    fakeApi({
      "GET /auth/me": () => ({ body: { user: barista } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets": (_b, url) => {
        asked.push(url.searchParams);
        const p = url.searchParams;
        if (p.get("status") === "ACTIVE") return { body: { tickets: [ticket()], nextCursor: null } };
        if (p.get("cursor") === "1-50") return { body: { tickets: [done(51)], nextCursor: null } };
        return { body: { tickets: Array.from({ length: 50 }, (_, i) => done(i + 1)), nextCursor: "1-50" } };
      },
    });
    renderAt("/staff");

    expect(await screen.findByLabelText("Waiting count")).toHaveTextContent("1");
    expect(asked[0].get("categoryId")).toBe("1");
    expect(asked[0].get("status")).toBe("ACTIVE");

    await userEvent.selectOptions(screen.getByRole("combobox"), "COMPLETED");
    expect(await screen.findByRole("listitem", { name: "Ticket SB-050" })).toBeInTheDocument();
    const history = asked.find((p) => p.get("status") === "COMPLETED")!;
    expect(history.get("limit")).toBe("50");
    expect(screen.getByLabelText("Waiting count")).toHaveTextContent("1");

    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByRole("listitem", { name: "Ticket SB-051" })).toBeInTheDocument();
    expect(screen.getByRole("listitem", { name: "Ticket SB-001" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });
});
