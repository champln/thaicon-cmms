export const measurements = [
  { key: "pressure", label: "ความดันต่าง", unit: "Pa" },
  { key: "temperature", label: "อุณหภูมิ", unit: "°C" },
  { key: "humidity", label: "ความชื้นสัมพัทธ์", unit: "%RH" },
] as const;

export const results = { normal: "ปกติ", problem: "พบปัญหา", unavailable: "วัดไม่ได้" } as const;
export type DemoScope = { siteId: string; assetId: string; roomKey: string; technicianId: string };
export type Reading = Pick<typeof measurements[number], "key" | "unit"> & {
  value: string; note: string; result: keyof typeof results | "";
};
export type InspectionPhoto = { id: string; blob: Blob };
export type Inspection = DemoScope & {
  id: string; schemaVersion: 1; templateVersion: 1; revision: number;
  measuredAt: string; status: "draft" | "confirmed"; readings: Reading[]; photos: InspectionPhoto[];
};

export function demoScope(siteId: string, technicianId: string, role: string, hasAccess: boolean): DemoScope | null {
  return siteId === "SITE-001" && technicianId && role === "engineer" && hasAccess
    ? { siteId, technicianId, assetId: "CR-DP-02", roomKey: "OR-2" } : null;
}

export function newInspection(scope: DemoScope): Inspection {
  return {
    ...scope, id: crypto.randomUUID(), schemaVersion: 1, templateVersion: 1, revision: 0,
    measuredAt: new Date().toISOString(), status: "draft", photos: [],
    readings: measurements.map(({ key, unit }) => ({ key, unit, value: "", note: "", result: "" })),
  };
}

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const imageTypes = ["image/png", "image/jpeg", "image/webp"];

export function validateInspection(value: Inspection, scope: DemoScope, complete: boolean): string[] {
  if (!value || Object.entries(scope).some(([key, expected]) => value[key as keyof DemoScope] !== expected)
    || typeof value.id !== "string" || !uuid.test(value.id) || value.schemaVersion !== 1 || value.templateVersion !== 1
    || !Number.isSafeInteger(value.revision) || value.revision < 0 || !["draft", "confirmed"].includes(value.status)
    || typeof value.measuredAt !== "string" || value.measuredAt.length !== 24
    || !Number.isFinite(Date.parse(value.measuredAt)) || new Date(value.measuredAt).toISOString() !== value.measuredAt) {
    return ["ข้อมูลใบตรวจหรือขอบเขตบัญชีไม่ถูกต้อง"];
  }
  if (!Array.isArray(value.photos) || value.photos.length > 4 || new Set(value.photos.map(p => p?.id)).size !== value.photos.length
    || value.photos.some(p => !p || typeof p.id !== "string" || !uuid.test(p.id) || !(p.blob instanceof Blob)
      || !imageTypes.includes(p.blob.type) || p.blob.size < 1 || p.blob.size > 2_000_000)) {
    return ["ข้อมูลรูปแนบไม่ถูกต้อง"];
  }
  if (!Array.isArray(value.readings) || value.readings.length !== measurements.length) return ["รายการตรวจไม่ถูกต้อง"];
  return measurements.map(({ key, unit }, i) => {
    const row = value.readings[i];
    if (!row || row.key !== key || row.unit !== unit || typeof row.note !== "string" || row.note.length > 1000
      || typeof row.value !== "string" || row.value.length > 16 || typeof row.result !== "string"
      || (row.result !== "" && !Object.hasOwn(results, row.result))) {
      return "ข้อมูลรายการตรวจไม่ถูกต้อง";
    }
    if (row.value !== "" && (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(row.value) || !Number.isFinite(Number(row.value)))) return "กรอกตัวเลขทศนิยมให้ถูกต้อง";
    if (!complete) return "";
    if (!row.result) return "เลือกผลตรวจ";
    if (row.result !== "unavailable" && !row.value) return "กรอกค่าที่วัด";
    if (row.result === "unavailable" && row.value) return "ล้างค่าที่วัดเมื่อเลือกวัดไม่ได้";
    if (row.result !== "normal" && !row.note.trim()) return "ระบุเหตุผล";
    return "";
  });
}

export function canWriteRevision(existing: Pick<Inspection, "status" | "revision"> | undefined, revision: number) {
  return existing ? existing.status === "draft" && existing.revision === revision : revision === 0;
}
