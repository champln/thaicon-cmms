import { useEffect, useRef, useState, type ReactNode } from "react";
import type { WorkOrder } from "./CMMSApp";
import { getPmDueReminders, type MaintenanceState } from "./maintenance";
import { bangkokDate, orderTiming, validCalendarDate } from "./work-order-timing";
import { readDemoContracts, readDemoEvidence } from "./contract-demo-store";
import { eligibleDemoContracts, evidenceMatches } from "./contract-demo-evidence";
import { buildDemoContractSummary, contractMonthlyTotals } from "./contract-demo-summary";
import { loadOnlineContractReport, mapOnlineContractEvidence } from "./contract-online-report";
import { readContractProgress, type ProgressLink } from "./contract-report-progress";
import "./manager-dashboard-demo.css";
import PmCycleChart from "./PmCycleChart";

const dateFormat = new Intl.DateTimeFormat("th-TH", { dateStyle: "full", timeZone: "Asia/Bangkok" });
const monthFormat = new Intl.DateTimeFormat("th-TH", { month: "long", year: "numeric", timeZone: "Asia/Bangkok" });
const timeFormat = new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
const formatNumber = new Intl.NumberFormat("th-TH");

function daysBetween(day: string, today: string) {
  return (Date.parse(today) - Date.parse(day)) / 86_400_000;
}

function monthlyProgress(site: string, month: string, contractId: string, reports: MaintenanceState["serviceReports"],
  onlineData?: NonNullable<Awaited<ReturnType<typeof loadOnlineContractReport>>> & { links: ProgressLink[] | null }) {
  const contracts = (onlineData?.contracts ?? readDemoContracts(site)).filter(({ definition }) =>
    definition.starts_on.slice(0, 7) <= month && definition.ends_on.slice(0, 7) >= month);
  const contract = contracts.find(item => item.id === contractId) ?? contracts[0];
  if (!contract) return { contracts, contract, target: null, accepted: 0, completed: 0 };

  const evidence = onlineData ? mapOnlineContractEvidence(onlineData.evidence, reports) : readDemoEvidence(site);
  const summary = buildDemoContractSummary(contract, evidence, reports);
  const total = contractMonthlyTotals([month], summary.rows)[0];
  const sourceReports = new Map(reports.filter(report => report.jobsiteId === site).map(report => [report.id, report]));
  const completed = new Set(summary.rows.filter(row => row.month === month).flatMap(row => row.reportIds));
  if (onlineData) {
    for (const link of onlineData.links ?? []) if (link.contractId === contract.id) completed.add(link.reportId);
    return { contracts, contract, target: total.target, accepted: total.actual, completed: onlineData.links ? completed.size : null };
  }
  for (const row of evidence) {
    if (row.contractId !== contract.id || !row.serviceDate.startsWith(month + "-")) continue;
    const report = sourceReports.get(row.reportId);
    if (report && (report.status === "submitted" || report.status === "approved") &&
      evidenceMatches(row, report) && eligibleDemoContracts(site, report, [contract]).length > 0) {
      completed.add(report.id);
    }
  }
  return { contracts, contract, target: total.target, accepted: total.actual, completed: completed.size };
}

export default function ManagerDashboardDemo({
  annual,
  siteId, siteName, orders, maintenance, onCreate, onOpenOrder, onOrders, onRepairs, onReports, onPlans, online = false, uat = false,
}: {
  annual: ReactNode;
  online?: boolean;
  uat?: boolean;
  siteId: string;
  siteName: string;
  orders: WorkOrder[];
  maintenance: MaintenanceState;
  onCreate: () => void;
  onOpenOrder: (order: WorkOrder) => void;
  onOrders: () => void;
  onRepairs: () => void;
  onReports: () => void;
  onPlans: () => void;
}) {
  const [contractId, setContractId] = useState("");
  const tasks = useRef<HTMLElement>(null);
  const backlog = useRef<HTMLElement>(null);
  const [loaded, setLoaded] = useState<{
    month: string;
    data: (NonNullable<Awaited<ReturnType<typeof loadOnlineContractReport>>> & { links: ProgressLink[] | null }) | null;
  }>();
  const [readFailed, setReadFailed] = useState(false);
  const date = new Date();
  const now = date.toISOString();
  const today = bangkokDate(now)!;
  const month = today.slice(0, 7);
  const remote = loaded?.month === month ? loaded.data : undefined;
  useEffect(() => {
    if (!online) return;
    let cancelled = false;
    let timer: number | undefined;
    async function read() {
      try {
        const result = await loadOnlineContractReport(siteId);
        const links = result ? await readContractProgress(siteId, month) : null;
        if (!cancelled) { setLoaded({ month, data: result ? { ...result, links } : null }); setReadFailed(false); }
      } catch {
        if (!cancelled) { setLoaded(undefined); setReadFailed(true); }
      } finally {
        if (!cancelled) timer = window.setTimeout(read, 30_000);
      }
    }
    void read();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [online, siteId, month]);
  const orderTimings = orders.map(order => ({ order, timing: orderTiming(order, now) }));
  const todayOrders = orderTimings.filter(({ timing }) => timing.dueToday)
    .sort((a, b) => Number(Boolean(a.order.assigneeId)) - Number(Boolean(b.order.assigneeId)) ||
      Date.parse(a.order.dueAt!) - Date.parse(b.order.dueAt!));
  const todayPm = getPmDueReminders(maintenance, siteId, today).filter(item => item.dueDate === today);
  const overdue = orderTimings.filter(({ timing }) => timing.overdue)
    .sort((a, b) => Date.parse(a.order.dueAt!) - Date.parse(b.order.dueAt!));
  const openRepairs = maintenance.repairRequests.filter(item => item.jobsiteId === siteId &&
    (item.status === "open" || item.status === "in_progress"))
    .sort((a, b) => a.requestedDate.localeCompare(b.requestedDate));
  let monthly: ReturnType<typeof monthlyProgress> | undefined;
  try {
    if (!online || remote) monthly = monthlyProgress(siteId, month, contractId, maintenance.serviceReports, remote ?? undefined);
  } catch {
    // Leave the work lists available if saved Demo contract data cannot be read.
  }
  const series = monthly ? [
    { label: "เป้าหมาย", value: monthly.target, tone: "target" },
    { label: "ช่างทำเสร็จ", value: monthly.completed, tone: "completed" },
    { label: online ? "ตรวจรับแล้ว" : "ตรวจรับแล้ว (Demo)", value: monthly.accepted, tone: "accepted" },
  ] : [];
  const scale = Math.max(1, ...series.map(item => item.value ?? 0));

  return <section className="manager-demo" aria-label={uat ? "ภาพรวมผู้จัดการ UAT" : online ? "ภาพรวมผู้จัดการ" : "ภาพรวมผู้จัดการ Demo"}>
    <header className="manager-demo-header">
      <div>
        <h2>{siteName}</h2>
        <p>{dateFormat.format(date)}</p>
      </div>
      {uat && <span>ข้อมูลทดสอบจาก Supabase UAT</span>}
      <button type="button" onClick={onCreate}><span aria-hidden="true">+ </span>สร้างใบงาน</button>
    </header>

    <div className="manager-insights">
    {annual}
    <div className="manager-pulse">
      {[
        { label: "งานวันนี้", count: todayOrders.length + todayPm.length, ref: tasks },
        { label: "ใบงานเลยกำหนด", count: overdue.length, ref: backlog },
        { label: "แจ้งซ่อมรอปิด", count: openRepairs.length, ref: backlog },
        { label: "ใบงานทั้งหมด", count: orders.length, ref: null },
      ].map(({label, count, ref}) => <button key={label} type="button" onClick={() => {
        if (!ref) return onOrders();
        ref.current?.focus({preventScroll: true});
        ref.current?.scrollIntoView({block: "start"});
      }}>
        <span>{label}</span><strong>{formatNumber.format(count)}</strong>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d={ref ? "M10 4v12m-5-5 5 5 5-5" : "M4 10h12m-5-5 5 5-5 5"} />
        </svg>
      </button>)}
    </div>
    <PmCycleChart key={siteId} state={maintenance} siteId={siteId} today={today} />
    </div>
    <section className={`manager-demo-panel manager-demo-performance${monthly?.contract ? "" : " compact"}`} aria-label="แผนเทียบผลงานเดือนนี้">
      <div className="manager-demo-heading"><h3>แผนเทียบผลงานเดือนนี้</h3>
        <button type="button" onClick={onReports}>เปิดเมนูรายงาน</button>
      </div>
      <p className="manager-demo-period">{monthFormat.format(date)}{monthly?.contract && " · หน่วยเป็นครั้ง"}</p>
      {online && remote === undefined && !readFailed ? <p role="status">กำลังโหลดข้อมูลสัญญา…</p>
        : online && remote === null ? <p>ยังไม่เปิดใช้รายงานสัญญา</p>
        : !monthly ? <p role="alert">อ่านข้อมูลสัญญาไม่สำเร็จ</p> : !monthly.contract
        ? <p>{online ? "ยังไม่มีสัญญาที่ครอบคลุมเดือนนี้" : "ยังไม่มีสัญญา Demo ที่ครอบคลุมเดือนนี้"}</p> : <>
      <label className="manager-demo-contract">สัญญา
        <select aria-label="สัญญา" value={monthly.contract.id} onChange={event => setContractId(event.target.value)}>
          {monthly.contracts.map(item => <option key={item.id} value={item.id}>{item.definition.name}</option>)}
        </select>
      </label>
      <dl className="manager-demo-chart">
        {series.map(item => <div key={item.tone}>
          <dt>{item.label}</dt>
          <dd><span className="manager-demo-track" aria-hidden="true">
            <span className={item.tone} style={{ width: `${(item.value ?? 0) / scale * 100}%` }} />
          </span><strong>{item.value === null ? "—" : formatNumber.format(item.value)}</strong></dd>
        </div>)}
      </dl>
      <div className="manager-demo-totals">
        {monthly.target === null ? <span>ยังไม่กำหนดเป้าเดือนนี้</span> : monthly.completed !== null &&
          <span>เหลือตามแผน <strong>{Math.max(0, monthly.target - monthly.completed)} ครั้ง</strong></span>}
        {monthly.completed !== null && <span>ทำเสร็จรอตรวจรับ <strong>{monthly.completed - monthly.accepted} ครั้ง</strong></span>}
      </div>
      {monthly.completed === null ? <small>ยังเปิดอ่านยอดช่างทำเสร็จไม่ได้</small>
        : <details><summary>วิธีนับผลงาน</summary><small>นับตามวันปฏิบัติงานของ Service Report ที่เชื่อมกับสัญญา ยอดช่างทำเสร็จรวมรายงานที่ส่งแล้วและอนุมัติแล้ว</small></details>}
      </>}
    </section>
    <section ref={tasks} tabIndex={-1} className="manager-demo-panel" aria-label="งานวันนี้">
      <div className="manager-demo-heading">
        <h3>งานวันนี้ <span>{todayOrders.length + todayPm.length} รายการ</span></h3>
      </div>
      {todayOrders.length + todayPm.length ? <ul>
        {todayOrders.map(({ order }) => <li className="manager-demo-task" key={order.id}>
          <time dateTime={order.dueAt!}>{timeFormat.format(new Date(order.dueAt!))}</time>
          <div><button className="manager-demo-link" type="button" onClick={() => onOpenOrder(order)}>{order.title}</button>
            <small>{order.assetName} · {order.assignee || "ยังไม่มอบหมาย"}</small></div>
          <span className={order.status === "รอมอบหมาย" ? "manager-demo-attention" : "manager-demo-status"}>{order.status}</span>
        </li>)}
        {todayPm.map(item => <li key={item.id}>
          <strong>{item.planName}</strong><small>{item.cycleLabel} · รอบ PM ครบกำหนดวันนี้ · เหลือ {item.remaining} ครั้ง</small>
        </li>)}
      </ul> : <p>วันนี้ไม่มีใบงานหรือรอบ PM ที่ถึงกำหนด</p>}
      <div className="manager-demo-actions">
      <button type="button" onClick={onOrders}>เปิดเมนูใบงาน</button>
      {todayPm.length > 0 && <button type="button" onClick={onPlans}>เปิดแผน PM</button>}
      </div>
    </section>

    <section ref={backlog} tabIndex={-1} className="manager-demo-panel manager-demo-backlog" aria-label="งานค้างที่ต้องติดตาม">
      <div className="manager-demo-heading"><h3>งานค้างที่ต้องติดตาม</h3></div>
      <p>ใบแจ้งซ่อมยังไม่ปิด {openRepairs.length} ใบ · ใบงานเลยกำหนด {overdue.length} ใบ</p>
      {openRepairs.length + overdue.length ? <ul>
        {openRepairs.slice(0, 3).map(item => <li key={`repair:${item.id}`}>
          <strong>{item.title}</strong><small>{item.assetName}</small>
          <span className="manager-demo-attention">ใบแจ้งซ่อม · {validCalendarDate(item.requestedDate) && item.requestedDate <= today
            ? `เปิดมา ${daysBetween(item.requestedDate, today)} วัน` : "ไม่ทราบอายุงาน"}</span>
        </li>)}
        {overdue.slice(0, 3).map(({ order, timing }) => <li key={`order:${order.id}`}>
          <button className="manager-demo-link" type="button" onClick={() => onOpenOrder(order)}>{order.title}</button>
          <small>{order.assetName} · {order.assignee || "ยังไม่มอบหมาย"}</small>
          <span className="manager-demo-attention">ใบงาน · {timing.dueDate === today
            ? "เลยเวลากำหนดวันนี้" : `เลยกำหนด ${daysBetween(timing.dueDate!, today)} วัน`}</span>
        </li>)}
      </ul> : <p>ไม่มีใบแจ้งซ่อมเปิดอยู่หรือใบงานเลยกำหนด</p>}
      <div className="manager-demo-actions">
        <button type="button" onClick={onRepairs}>เปิดเมนูใบแจ้งซ่อม</button>
        <button type="button" onClick={onOrders}>เปิดเมนูใบงาน</button>
      </div>
    </section>
  </section>;
}
