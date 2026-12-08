import { expect, it } from "vitest";
import { demoScope, newInspection, validateInspection, canWriteRevision } from "./clean-room-demo";
import { imageSize } from "./clean-room-demo-photo";

const scope = demoScope("SITE-001", "TECH", "engineer", true)!;

it("only allows a technician assigned to the example site and asset", () => {
  expect(scope.roomKey).toBe("OR-2");
  expect(demoScope("SITE-002", "TECH", "engineer", true)).toBeNull();
  expect(demoScope("SITE-001", "TECH", "admin", true)).toBeNull();
  expect(demoScope("SITE-001", "TECH", "engineer", false)).toBeNull();
});

it("accepts zero and negative decimals, rejects invalid and cross-site records", () => {
  const record = newInspection(scope);
  record.readings.forEach((row, i) => { row.value = ["-1.5", "0", "55"][i]; row.result = "normal"; });
  expect(validateInspection(record, scope, true).filter(Boolean)).toEqual([]);
  for (const value of ["", "NaN", "Infinity", "1e999", "<script>", "   "]) {
    record.readings[0].value = value;
    expect(validateInspection(record, scope, true).filter(Boolean)).not.toEqual([]);
  }
  record.readings[0].value = "";
  record.readings[0].result = "unavailable";
  record.readings[0].note = "<b>Demo</b>";
  expect(validateInspection(record, scope, true).filter(Boolean)).toEqual([]);
  expect(validateInspection({ ...record, siteId: "SITE-002" }, scope, true)).not.toEqual([]);
  record.readings[1] = { ...record.readings[1], key: record.readings[0].key };
  expect(validateInspection(record, scope, true).filter(Boolean)).not.toEqual([]);
});

it("rejects stale revisions and immutable completed inspections", () => {
  const draft = { ...newInspection(scope), revision: 1 };
  expect(canWriteRevision(draft, 1)).toBe(true);
  expect(canWriteRevision(draft, 0)).toBe(false);
  expect(canWriteRevision({ ...draft, status: "confirmed" }, 1)).toBe(false);
  expect(canWriteRevision(undefined, 1)).toBe(false);
});

it("rejects a mismatched image signature and oversized dimensions before decoding", () => {
  const png = Uint8Array.of(137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1);
  expect(imageSize(png, "image/png")).toEqual([1, 1]);
  expect(() => imageSize(png, "image/jpeg")).toThrow();
  png[16] = 1; png[20] = 1;
  expect(() => imageSize(png, "image/png")).toThrow();
});
