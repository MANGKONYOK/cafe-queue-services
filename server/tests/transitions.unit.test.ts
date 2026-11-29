import { describe, expect, it } from "vitest";
import {
  ACTIVE_STATUSES, CALL_GRACE_SECONDS, CUSTOMER_CANCEL_FROM, RESTORE_WINDOW_HOURS, STATUSES, TRANSITIONS, formatTicketCode, isLegal,
} from "../src/domain/tickets.js";

describe("TEST-11 (unit) / BR-04: the transition table", () => {
  const legal = new Set([
    "WAITING>CALLED", "WAITING>CANCELLED", "CALLED>SERVING", "CALLED>NO_SHOW", "CALLED>CANCELLED", "SERVING>COMPLETED",
    // Issue #28 (BR-15, BR-16): a called guest who does not arrive is MISSED; staff can restore, cancel or no-show it.
    "CALLED>MISSED", "MISSED>WAITING", "MISSED>NO_SHOW", "MISSED>CANCELLED",
  ]);

  it("allows exactly the ten legal pairs and rejects every other pair", () => {
    expect(STATUSES).toContain("MISSED");
    for (const from of STATUSES) for (const to of STATUSES) {
      expect(isLegal(from, to), `${from} -> ${to}`).toBe(legal.has(`${from}>${to}`));
    }
  });

  it("derives every action from the legal pairs; terminal states have no way out", () => {
    for (const { from, to } of Object.values(TRANSITIONS)) for (const f of from) expect(isLegal(f, to)).toBe(true);
    for (const terminal of ["COMPLETED", "NO_SHOW", "CANCELLED"] as const) {
      expect(STATUSES.some((to) => isLegal(terminal, to))).toBe(false);
    }
  });

  it("lets a customer cancel only from WAITING (BR-06)", () => {
    expect(CUSTOMER_CANCEL_FROM).toEqual(["WAITING"]);
  });

  it("restores only from MISSED and counts MISSED as an active ticket (BR-01)", () => {
    expect(TRANSITIONS.restore).toEqual({ from: ["MISSED"], to: "WAITING" });
    expect(ACTIVE_STATUSES).toEqual(["WAITING", "CALLED", "SERVING", "MISSED"]);
    expect(CALL_GRACE_SECONDS).toBe(60);
    expect(RESTORE_WINDOW_HOURS).toBe(8);
  });
});

describe("BR-07 (unit): ticket codes", () => {
  it("pads to three digits and grows past 999 without truncating", () => {
    expect(formatTicketCode("SB", 1)).toBe("SB-001");
    expect(formatTicketCode("EB", 42)).toBe("EB-042");
    expect(formatTicketCode("DL", 999)).toBe("DL-999");
    expect(formatTicketCode("SB", 1000)).toBe("SB-1000");
  });
});
