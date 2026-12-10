import { describe, expect, it } from "vitest";
import { healthBreakdown } from "./AssetHealthChart";
import type { AssetHealth } from "./master-data";

describe("asset health proportions", () => {
  it("uses the same counts for the legend and the ring", () => {
    const rows = healthBreakdown([{health:"ปกติ"}, {health:"วิกฤต"}, {health:"ปกติ"}, {health:"เฝ้าระวัง"}]);
    expect(rows.map(r => [r.count, r.start, r.end])).toEqual([[2,0,50],[1,50,75],[1,75,100]]);
  });
  it.each(["ปกติ", "เฝ้าระวัง", "วิกฤต"] as const)("fills a single-status ring for %s", health => {
    expect(healthBreakdown([{health}]).filter(r => r.count)).toMatchObject([{label: health, start:0, end:100}]);
  });
  it("has no segments when empty", () => {
    expect(healthBreakdown([]).every(r => r.count === 0 && r.start === 0 && r.end === 0)).toBe(true);
  });
  it("keeps unknown runtime values separate", () => {
    expect(healthBreakdown([{health: "other" as AssetHealth}]).at(-1)).toMatchObject({tone:"unknown", count:1, end:100});
  });
});
