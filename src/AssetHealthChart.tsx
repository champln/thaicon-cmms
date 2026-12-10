import type { ManagedAsset } from "./master-data";

const categories = [
  { label: "ปกติ", tone: "healthy", color: "var(--cmms-green-500)" },
  { label: "เฝ้าระวัง", tone: "watch", color: "var(--cmms-amber-500)" },
  { label: "วิกฤต", tone: "critical", color: "var(--cmms-red-500)" },
  { label: "ไม่ทราบสถานะ", tone: "unknown", color: "#8293a7" },
] as const;

export function healthBreakdown(assets: ReadonlyArray<Pick<ManagedAsset, "health">>) {
  const counts = [0, 0, 0, 0];
  for (const asset of assets) {
    const index = categories.findIndex(item => item.label === asset.health);
    counts[index < 0 ? 3 : index]++;
  }
  let cumulative = 0;
  return categories.map((category, index) => {
    const count = counts[index];
    const start = cumulative;
    cumulative += count;
    const end = assets.length ? cumulative / assets.length * 100 : 0;
    return { ...category, count, start: assets.length ? start / assets.length * 100 : 0, end };
  }).filter(row => row.tone !== "unknown" || row.count);
}

export default function AssetHealthChart({ assets }: { assets: ReadonlyArray<Pick<ManagedAsset, "health">> }) {
  const rows = healthBreakdown(assets);
  const segments = rows.filter(row => row.count).map(row => `${row.color} ${row.start}% ${row.end}%`);
  return <div className="cmms-health-content">
    <div className="cmms-health-ring" style={{ background: segments.length ? `conic-gradient(${segments.join(", ")})` : "#dce5ed" }}>
      <div><strong>{assets.length.toLocaleString("th-TH")}</strong><span>เครื่อง</span></div>
    </div>
    <div className="cmms-health-legend">
      {rows.map(row => <p key={row.tone}>
        <i aria-hidden="true" className={row.tone} style={{ background: row.color }} />
        <span>{row.label}</span>
        <strong>{row.count.toLocaleString("th-TH")}</strong>
        <small>{assets.length ? (100 * row.count / assets.length).toLocaleString("th-TH", { maximumFractionDigits: 1 }) + "%" : "—"}</small>
      </p>)}
      <small>{assets.length ? "เฉพาะเครื่องที่เปิดใช้งาน" : "ไม่มีเครื่องที่เปิดใช้งานในไซต์นี้"}</small>
    </div>
  </div>;
}
