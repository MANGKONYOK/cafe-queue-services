import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { App } from "../App";
import { AuthProvider } from "../auth";
import { categories, fakeApi } from "./fakeApi";

/** TEST-38 (F-08, AC-31, AC-33, NFR-05): operational analytics dashboard (component, mocked API). */
const admin = { id: 1, email: "admin@omkoi.coffee", fullName: "Khun Mee", role: "ADMIN", assignedCategoryIds: [1, 2, 3, 4] };
const barista = { id: 2, email: "barista@omkoi.coffee", fullName: "Khun Noble", role: "STAFF", assignedCategoryIds: [1, 2] };
const boom = { id: 4, email: "boom@omkoi.coffee", fullName: "Boom", role: "CUSTOMER" };

const sampleSummary = (over: Record<string, unknown> = {}) => ({
  range: { from: null, to: null },
  station: {
    totalTickets: 24,
    completedCount: 18,
    noShowCount: 2,
    cancelledCount: 1,
    activeCount: 3,
    noShowRatePct: 10,
    avgWaitMins: 8.4,
    avgServiceMins: 11.2,
    avgRating: 4.7,
    ratingCount: 15,
  },
  byCategory: [
    {
      categoryId: 1,
      code: "SLOW_BAR",
      name: "Omkoi Specialty Slow Bar (Pour-Over & Syphon)",
      prefix: "SB",
      totalTickets: 12,
      completedCount: 10,
      noShowCount: 1,
      cancelledCount: 0,
      activeCount: 1,
      noShowRatePct: 9.1,
      avgWaitMins: 10.5,
      avgServiceMins: 12.1,
      avgRating: 4.8,
      ratingCount: 8,
    },
  ],
  hourlyThroughput: [
    { hour: 9, count: 4 },
    { hour: 10, count: 7 },
  ],
  ...over,
});

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );

describe("TEST-38 / AC-31, AC-33, NFR-05: analytics dashboard (component, mocked API)", () => {
  it("renders KPI cards, counter breakdown and hourly throughput for ADMIN", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: admin } }),
      "GET /analytics/summary": () => ({ body: sampleSummary() }),
    });
    renderAt("/analytics");

    expect(await screen.findByRole("link", { name: "Analytics" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Counters" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Console" })).toBeInTheDocument();

    expect(await screen.findByText("24")).toBeInTheDocument();
    expect(screen.getByText("18")).toBeInTheDocument();
    expect(screen.getByText("10%")).toBeInTheDocument();
    expect(screen.getByText("8.4 mins")).toBeInTheDocument();
    expect(screen.getByText("11.2 mins")).toBeInTheDocument();
    expect(screen.getByText("4.7 ★")).toBeInTheDocument();

    const table = screen.getByRole("table", { name: "Counter breakdown" });
    expect(within(table).getByText("SB")).toBeInTheDocument();
    expect(within(table).getByText("10.5 mins")).toBeInTheDocument();

    const hourly = screen.getByRole("list", { name: "Hourly throughput" });
    expect(within(hourly).getByText("09:00")).toBeInTheDocument();
    expect(within(hourly).getByText("7")).toBeInTheDocument();
  });

  it("shows Console and Analytics links (without Counters) for STAFF", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: barista } }),
      "GET /analytics/summary": () => ({ body: sampleSummary() }),
    });
    renderAt("/analytics");

    expect(await screen.findByRole("link", { name: "Analytics" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Console" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Counters" })).toBeNull();
    expect(await screen.findByText("24")).toBeInTheDocument();
  });

  it("shows validation error on inverted dates and reloads cleanly on Reset", async () => {
    const queries: string[] = [];
    const calls = fakeApi({
      "GET /auth/me": () => ({ body: { user: admin } }),
      "GET /analytics/summary": (_b, url) => {
        queries.push(url.search);
        return { body: sampleSummary() };
      },
    });
    renderAt("/analytics");
    await screen.findByText("24");

    await userEvent.type(screen.getByLabelText("From"), "2026-12-10");
    await userEvent.type(screen.getByLabelText("To"), "2026-12-01");
    await userEvent.click(screen.getByRole("button", { name: "Apply" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/on or before/i);
    expect(calls.filter((c) => c === "GET /analytics/summary")).toHaveLength(1);

    await userEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(calls.filter((c) => c === "GET /analytics/summary")).toHaveLength(2);
    expect(queries.at(-1)).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("renders the empty banner when zero tickets match", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: admin } }),
      "GET /analytics/summary": () => ({
        body: sampleSummary({
          range: { from: "2099-01-01", to: "2099-01-02" },
          station: {
            totalTickets: 0,
            completedCount: 0,
            noShowCount: 0,
            cancelledCount: 0,
            activeCount: 0,
            noShowRatePct: 0,
            avgWaitMins: null,
            avgServiceMins: null,
            avgRating: null,
            ratingCount: 0,
          },
          hourlyThroughput: [],
        }),
      }),
    });
    renderAt("/analytics");

    expect(await screen.findByText("No ticket activity in selected date range")).toBeInTheDocument();
  });

  it("redirects CUSTOMER away from /analytics and hides the Analytics nav link", async () => {
    fakeApi({
      "GET /auth/me": () => ({ body: { user: boom } }),
      "GET /categories": () => ({ body: { categories } }),
      "GET /tickets/my": () => ({ body: { tickets: [] } }),
    });
    renderAt("/analytics");

    expect(await screen.findByText("No active tickets - join a counter below")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Analytics" })).toBeNull();
  });
});
