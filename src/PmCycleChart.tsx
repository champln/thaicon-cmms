import { useMemo, useState } from "react";
import { cycleDueDate, getJobsiteSummaries, type MaintenanceState } from "./maintenance";

const labels = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const number = new Intl.NumberFormat("th-TH");

export function cycleTotals(state: MaintenanceState, siteId: string) {
  const years = new Map<number, { target: number; approved: number }[]>();
  for (const { plan, cycles } of getJobsiteSummaries(state, siteId)) {
    if (plan.status === "draft") continue;
    for (const cycle of cycles) {
      const [year, month] = cycleDueDate(plan, cycle).split("-").map(Number);
      if (!years.has(year)) years.set(year, labels.map(() => ({ target: 0, approved: 0 })));
      const row = years.get(year)![month - 1];
      row.target += cycle.target;
      row.approved += cycle.actual;
    }
  }
  return years;
}

export default function PmCycleChart({ state, siteId, today }: { state: MaintenanceState; siteId: string; today: string }) {
  const data = useMemo(() => cycleTotals(state, siteId), [state, siteId]);
  const years = [...data.keys()].sort((a, b) => b - a);
  const current = Number(today.slice(0, 4));
  const [choice, setChoice] = useState(current);
  const [selected, setSelected] = useState<number>();
  const year = data.has(choice) ? choice : years[0];
  const rows = data.get(year);
  if (!rows) return <section className="manager-demo-panel pm-trend"><h3>ผลงานตามรอบ PM</h3><p>ยังไม่มีรอบ PM สำหรับไซต์นี้</p></section>;
  const peak = Math.max(1, ...rows.flatMap(row => [row.target, row.approved]));
  const month = selected ?? (year === current ? Number(today.slice(5, 7)) - 1 : rows.findIndex(row => row.target || row.approved));
  const summary = (i: number) => `${labels[i]} · อนุมัติ ${number.format(rows[i].approved)} จากเป้า ${number.format(rows[i].target)} ครั้ง`;

  return <section className="manager-demo-panel pm-trend" aria-label="ผลงานตามเดือนครบกำหนด PM">
    <header><h3>ผลงานตามรอบ PM</h3>
      {years.length === 1 ? <strong>{year + 543}</strong> :
        <select aria-label="ปีที่ครบกำหนด" value={year} onChange={event => {
          setChoice(Number(event.target.value));
          setSelected(undefined);
        }}>{years.map(y => <option key={y} value={y}>{y + 543}</option>)}</select>}
    </header>
    <div className="pm-key"><span>อนุมัติแล้ว</span><span>เหลือตามเป้า</span></div>
    <div className="pm-bars">
      {rows.map(({target, approved}, i) => <button type="button" key={i} aria-label={summary(i)} aria-pressed={month === i}
        onClick={() => setSelected(i)} onFocus={() => setSelected(i)} onMouseEnter={() => setSelected(i)}>
        <span aria-hidden="true" className="pm-column">
          <i style={{height: `${100 * Math.max(0, target - approved) / peak}%`}} />
          <b style={{height: `${100 * approved / peak}%`}} />
        </span>
        <span>{labels[i]}</span>
      </button>)}
    </div>
    <output>{summary(Math.max(0, month))}</output>
  </section>;
}
