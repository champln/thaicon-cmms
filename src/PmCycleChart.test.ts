import { describe, expect, it } from "vitest";
import { buildDemoMaintenanceState } from "./maintenance";
import { cycleTotals } from "./PmCycleChart";

describe("PM overview by cycle due month", () => {
  it("matches annual approvals without submitted reports, drafts or other sites", () => {
    const state = buildDemoMaintenanceState();
    state.plans.push({ ...state.plans[0], id: "draft", status: "draft" });
    const rows = cycleTotals(state, "SITE-001").get(2026)!;
    expect(rows).toHaveLength(12);
    expect(rows.reduce((n, row) => n + row.target, 0)).toBe(1200);
    expect(rows.reduce((n, row) => n + row.approved, 0)).toBe(528);
    expect(rows[6]).toEqual({ target: 100, approved: 0 });
    expect(cycleTotals(state, "missing").size).toBe(0);
  });

  it("counts a two-month cycle once in the year it falls due", () => {
    const state = buildDemoMaintenanceState();
    state.plans[1].startMonth = 12;
    const years = cycleTotals(state, "SITE-002");
    expect(years.has(2026)).toBe(false);
    expect(years.get(2027)!.map(row => row.target)).toEqual([30,0,30,0,30,0,30,0,30,0,30,0]);
  });

  it("sums plans without clipping above-target approvals", () => {
    const state = buildDemoMaintenanceState();
    state.serviceReports[0].quantity = 215;
    state.plans.push({ ...state.plans[0], id: "second" });
    expect(cycleTotals(state, "SITE-001").get(2026)![0]).toEqual({target: 200, approved: 215});
  });
});
