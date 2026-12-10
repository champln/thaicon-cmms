import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useDialogFocus } from "./use-dialog-focus";
import WorkCalendar from "./WorkCalendar";
import ManagerDashboardDemo from "./ManagerDashboardDemo";
const LocalCleanRoomDemo = import.meta.env.DEV ? lazy(() => import("./CleanRoomDemo")) : null;
import { supabase } from "./supabase";
import { watchWorkOrderUpdates, type OrderUpdateConnection } from "./work-order-updates";
import { useSiteLiveUpdates } from "./use-site-live-updates";
import { prepareLiveMaintenance } from "./live-maintenance-loader";
import { mergeLiveMaintenance } from "./live-maintenance-state";
import { mergeLiveAlarms } from "./live-alarm-state";
import { mapSupabaseAlarm, type AlarmRow } from "./operations-supabase";
import type { Dispatch, FormEvent, ReactNode, SetStateAction } from "react";
import IoTMonitor from "./IoTMonitor";
import AdminWorkspace from "./AdminWorkspace";
const UserGuide = lazy(() => import("./UserGuide"));
import AssetHistory from "./AssetHistory";
import AssetQr from "./AssetQr";
import TechnicianTasks from "./TechnicianTasks";
import WorkNotifications from "./WorkNotifications";
import ExcelDownloadButton from "./ExcelDownloadButton";
import { workOrderSheets } from "./work-order-excel";
import OrderSummaryExport from "./OrderSummaryExport";
import MaterialLedgerExport from "./MaterialLedgerExport";
import SiteHistoryReport from "./SiteHistoryReport";
import type { LiveScope } from "./live-snapshot-supabase";
import AssetRegisterExport from "./AssetRegisterExport";
import { filterRegisteredAssets } from "./asset-register-report";
import { bangkokInputToInstant, orderTiming } from "./work-order-timing";
import WorkOrderPdfButton from "./WorkOrderPdfButton";
import { filterWorkOrders, orderCreatedDate } from "./work-order-filter";
import { roleLabels } from "./access";
import type { DemoUser, Jobsite, UserRole } from "./access";
import {
  MaintenancePlansPage,
  PerformanceReportsPage,
  PlanProgressOverview,
  PmDueReminderPanel,
  RepairRequestsPage,
  ServiceReportsPage,
} from "./MaintenanceWorkspace";
import ContractWorkspace from "./ContractWorkspace";
import ContractReviewerManager from "./ContractReviewerManager";
import SiteAuditBackup from "./SiteAuditBackup";
import DemoContractReport from "./DemoContractReport";
import { loadMaintenanceState, saveMaintenanceState } from "./maintenance";
import type { MaintenanceState } from "./maintenance";
import { loadSupabaseMaintenanceState, syncSupabaseMaintenanceState } from "./maintenance-supabase";
import type { AssetHealth, ManagedAsset, MasterDataState } from "./master-data";
import { loadSupabaseOperationsState, syncSupabaseOperationsState } from "./operations-supabase";
import type { OperationsState } from "./operations-supabase";
import { loadDemoOperations, saveDemoOperations } from "./operations-demo";
import WorkOrderActions from "./WorkOrderActions";
import WorkOrderMaterials from "./WorkOrderMaterials";
import { applyDemoMaterial, type MaterialRequest, type OrderMaterial } from "./work-order-materials";
import { orderStage } from "./work-order-progress";
import { applyDemoOrderCommand, type OrderHistoryItem } from "./work-order-demo";
import { createOrderCommandRepository, OrderCommandError, type OrderCommandRequest } from "./work-order-command-supabase";
import { createReportCommandRepository } from "./service-report-command-supabase";
import { createRepairCommandRepository } from "./repair-command-supabase";
import { createPlanCommandRepository, type PlanCommandState } from "./plan-command-supabase";
import { operationSiteId, operationsForSite } from "./operation-site";
import { createAlarmCommandRepository, createAlarmAcknowledgeOperation, AlarmCommandError } from "./alarm-command-supabase";
import { legacyMaintenanceSlice, mergeLegacyMaintenanceBaseline, mergeConfirmedReport, mergeConfirmedRepair, mergeConfirmedPlan } from "./maintenance-command-mode";
import type { ManagedUser } from "./master-data";

type Page =
  | "guide"
  | "dashboard"
  | "work-orders"
  | "pm"
  | "service-reports"
  | "repair-requests"
  | "assets"
  | "sites"
  | "alerts"
  | "reports"
  | "iot"
  | "admin";

type WorkStatus = "รอมอบหมาย" | "กำลังดำเนินการ" | "รอตรวจรับ" | "เสร็จสิ้น";
type Priority = "วิกฤต" | "สูง" | "ปกติ" | "ต่ำ";
type Asset = ManagedAsset & { site: string };

export type WorkOrder = {
  id: string;
  type: "PM" | "CM" | "EM";
  title: string;
  assetId: string;
  assetName: string;
  site: string;
  jobsiteId?: string;
  priority: Priority;
  status: WorkStatus;
  assignee: string;
  due: string;
  created: string;
  createdAt?: string;
  dueAt?: string | null;
  assignedAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  progress: number;
  version?: number;
  assigneeId?: string | null;
  description?: string;
  events?: OrderHistoryItem[];
  historyStatus?: "loading" | "ready" | "error";
  materials?: OrderMaterial[];
};

export type AlertItem = {
  id: string;
  level: "critical" | "warning" | "info";
  title: string;
  detail: string;
  assetId: string;
  site: string;
  jobsiteId?: string;
  time: string;
  value: string;
  acknowledged: boolean;
  version?:number;
  acknowledgedBy?:string;
  acknowledgedAt?:string;
};

type PmItem = {
  id: string;
  date: string;
  day: string;
  title: string;
  site: string;
  assets: number;
  team: string;
  status: "พร้อมดำเนินการ" | "กำลังดำเนินการ" | "รอยืนยัน";
};

const initialWorkOrders: WorkOrder[] = [
  {
    id: "WO-2607-0148",
    type: "EM",
    title: "ตรวจสอบแรงดันห้องผ่าตัดต่ำกว่าเกณฑ์",
    assetId: "CR-DP-02",
    assetName: "Clean Room Differential Pressure",
    site: "โรงพยาบาลกลาง",
    priority: "วิกฤต",
    status: "กำลังดำเนินการ",
    assignee: "อนุชา ว.",
    due: "วันนี้ 11:30",
    created: "28 ก.ค. 09:12",
    progress: 55,
  },
  {
    id: "WO-2607-0147",
    type: "PM",
    title: "PM ระบบ AHU ประจำเดือน",
    assetId: "AHU-OPD-01",
    assetName: "Air Handling Unit — OPD",
    site: "โรงพยาบาลนพรัตนราชธานี",
    priority: "สูง",
    status: "รอตรวจรับ",
    assignee: "กิตติพงษ์ ส.",
    due: "วันนี้ 15:00",
    created: "27 ก.ค. 16:40",
    progress: 90,
  },
  {
    id: "WO-2607-0146",
    type: "CM",
    title: "ตรวจสอบเสียงผิดปกติที่ Control Panel",
    assetId: "CTRL-LAB-05",
    assetName: "Laboratory Control Panel",
    site: "มหาวิทยาลัยธรรมศาสตร์",
    priority: "ปกติ",
    status: "รอมอบหมาย",
    assignee: "ยังไม่มอบหมาย",
    due: "29 ก.ค. 13:00",
    created: "27 ก.ค. 14:25",
    progress: 0,
  },
  {
    id: "WO-2607-0145",
    type: "PM",
    title: "PM ตู้แช่ยาและสอบเทียบ Sensor",
    assetId: "FREEZER-PH-03",
    assetName: "ตู้แช่ยา Pharmacy 03",
    site: "โรงพยาบาลสิรินธร",
    priority: "สูง",
    status: "เสร็จสิ้น",
    assignee: "ปิยะพงษ์ น.",
    due: "27 ก.ค. 16:00",
    created: "25 ก.ค. 10:10",
    progress: 100,
  },
  {
    id: "WO-2607-0144",
    type: "PM",
    title: "ตรวจสอบ Exhaust Fan รายไตรมาส",
    assetId: "EXF-ER-06",
    assetName: "Emergency Exhaust Fan",
    site: "โรงพยาบาลพญาไท 3",
    priority: "ปกติ",
    status: "กำลังดำเนินการ",
    assignee: "วรพล จ.",
    due: "วันนี้ 17:00",
    created: "26 ก.ค. 09:00",
    progress: 35,
  },
];

const initialAlerts: AlertItem[] = [
  {
    id: "ALT-6721",
    level: "critical",
    title: "Differential Pressure ต่ำกว่าเกณฑ์",
    detail: "ค่าต่ำกว่า 8 Pa ต่อเนื่องเกิน 5 นาที",
    assetId: "CR-DP-02",
    site: "โรงพยาบาลกลาง",
    time: "8 นาทีที่แล้ว",
    value: "7.2 Pa",
    acknowledged: false,
  },
  {
    id: "ALT-6720",
    level: "warning",
    title: "อุณหภูมิขาออก AHU สูงขึ้น",
    detail: "สูงกว่าค่าเฉลี่ย 2.4°C ในช่วงเวลาเดียวกัน",
    assetId: "AHU-OPD-01",
    site: "โรงพยาบาลนพรัตนราชธานี",
    time: "32 นาทีที่แล้ว",
    value: "24.8°C",
    acknowledged: false,
  },
  {
    id: "ALT-6718",
    level: "warning",
    title: "กระแสไฟ Control Panel แกว่ง",
    detail: "ตรวจพบความผันผวน 3 ครั้งภายใน 1 ชั่วโมง",
    assetId: "CTRL-LAB-05",
    site: "มหาวิทยาลัยธรรมศาสตร์",
    time: "1 ชม. ที่แล้ว",
    value: "±12.6%",
    acknowledged: true,
  },
  {
    id: "ALT-6714",
    level: "info",
    title: "Sensor กลับมา Online",
    detail: "การเชื่อมต่อกลับสู่ภาวะปกติ",
    assetId: "FREEZER-PH-03",
    site: "โรงพยาบาลสิรินธร",
    time: "3 ชม. ที่แล้ว",
    value: "Online",
    acknowledged: true,
  },
];

const pmSchedule: PmItem[] = [
  {
    id: "PM-721",
    date: "28",
    day: "วันนี้",
    title: "PM Clean Room และตรวจวัดแรงดัน",
    site: "โรงพยาบาลกลาง",
    assets: 8,
    team: "ทีมวิศวกร 2",
    status: "กำลังดำเนินการ",
  },
  {
    id: "PM-722",
    date: "29",
    day: "พุธ",
    title: "PM ระบบปรับอากาศอาคารผู้ป่วยนอก",
    site: "โรงพยาบาลนพรัตนราชธานี",
    assets: 14,
    team: "ทีมวิศวกร 1",
    status: "พร้อมดำเนินการ",
  },
  {
    id: "PM-723",
    date: "30",
    day: "พฤหัส",
    title: "ตรวจสอบตู้แช่ยาและ Temperature Mapping",
    site: "โรงพยาบาลสิรินธร",
    assets: 6,
    team: "ทีมวิศวกร 3",
    status: "พร้อมดำเนินการ",
  },
  {
    id: "PM-724",
    date: "01",
    day: "เสาร์",
    title: "PM Control Panel ห้องปฏิบัติการ",
    site: "มหาวิทยาลัยธรรมศาสตร์",
    assets: 5,
    team: "รอยืนยันทีม",
    status: "รอยืนยัน",
  },
];

const navItems: { id: Page; label: string; icon: IconName }[] = [
  { id: "dashboard", label: "ภาพรวม", icon: "grid" },
  { id: "work-orders", label: "ใบงาน", icon: "clipboard" },
  { id: "pm", label: "แผน PM", icon: "calendar" },
  { id: "service-reports", label: "Service Report", icon: "chart" },
  { id: "repair-requests", label: "ใบแจ้งซ่อม", icon: "warning" },
  { id: "assets", label: "เครื่องจักร", icon: "asset" },
  { id: "sites", label: "จัดการไซต์", icon: "building" },
  { id: "reports", label: "รายงาน", icon: "chart" },
  { id: "iot", label: "IoT Monitor", icon: "iot" },
  { id: "admin", label: "จัดการระบบ", icon: "user" },
  { id: "guide", label: "คู่มือการใช้งาน", icon: "clipboard" },
];

const pagesByRole: Record<UserRole, Page[]> = {
  admin: [...navItems.map((item) => item.id), "alerts"],
  engineer: ["work-orders", "service-reports", "repair-requests", "guide"],
  user: ["dashboard", "work-orders", "pm", "service-reports", "repair-requests", "assets", "reports", "guide"],
};

const pageGroups: { root: Page; label: string; sections: { id: Page; label: string }[] }[] = [
  { root: "dashboard", label: "มุมมองภาพรวม", sections: [
    { id: "dashboard", label: "สรุปสถานะ" },
    { id: "pm", label: "แผน PM" },
    { id: "reports", label: "รายงาน" },
    { id: "service-reports", label: "Service Report" },
  ] },
  { root: "assets", label: "มุมมองเครื่องจักร", sections: [
    { id: "assets", label: "ทะเบียนเครื่องจักร" },
    { id: "work-orders", label: "ใบงาน" },
    { id: "repair-requests", label: "ใบแจ้งซ่อม" },
  ] },
  { root: "sites", label: "มุมมองจัดการไซต์", sections: [
    { id: "admin", label: "ข้อมูลระบบ" },
    { id: "sites", label: "ไซต์ลูกค้า" },
  ] },
];

const pageTitles: Record<Page, { title: string; subtitle: string }> = {
  guide: { title: "คู่มือการใช้งาน", subtitle: "เริ่มใช้งานตามบทบาท หรือค้นหาวิธีทำงาน" },
  dashboard: {
    title: "ภาพรวมการบำรุงรักษา",
    subtitle: "ไซต์ที่เลือก",
  },
  "work-orders": {
    title: "ใบงานทั้งหมด",
    subtitle: "งาน PM, Corrective และ Emergency",
  },
  pm: {
    title: "แผนงานบำรุงรักษา",
    subtitle: "แผนรายปี รอบส่งงาน และผล Plan เทียบ Actual",
  },
  "service-reports": {
    title: "Service Report",
    subtitle: "รายงานผลการปฏิบัติงาน หลักฐาน และการอนุมัติ",
  },
  "repair-requests": {
    title: "ใบแจ้งซ่อม",
    subtitle: "ติดตามความผิดปกติและผลการแก้ไข",
  },
  assets: {
    title: "ทะเบียนเครื่องจักร",
    subtitle: "สถานะ ประวัติ และแผน PM รายเครื่อง",
  },
  sites: {
    title: "ไซต์ลูกค้า",
    subtitle: "สัญญาบริการและเครื่องจักรแยกตามไซต์",
  },
  alerts: {
    title: "Alarm & Events",
    subtitle: "Alarm จากอุปกรณ์ IoT",
  },
  reports: {
    title: "รายงานประสิทธิภาพ",
    subtitle: "ผล PM, SLA และสถานะเครื่องจักร",
  },
  iot: {
    title: "IoT Monitoring Center",
    subtitle: "Gateway อุปกรณ์ และ Alarm ของไซต์ที่เลือก",
  },
  admin: {
    title: "จัดการไซต์",
    subtitle: "ไซต์ ผู้ใช้ สิทธิ์ และทะเบียนเครื่องจักร",
  },
};

type IconName =
  | "grid"
  | "clipboard"
  | "calendar"
  | "asset"
  | "building"
  | "bell"
  | "chart"
  | "search"
  | "plus"
  | "menu"
  | "arrow"
  | "check"
  | "clock"
  | "warning"
  | "user"
  | "close"
  | "filter"
  | "download"
  | "logout"
  | "iot";

function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, ReactNode> = {
    grid: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
      </>
    ),
    clipboard: (
      <>
        <path d="M9 5h6" />
        <path d="M9 9h6M9 13h4" />
        <path d="M8 3H6a2 2 0 0 0-2 2v16h16V5a2 2 0 0 0-2-2h-2" />
        <rect x="8" y="2" width="8" height="4" rx="2" />
      </>
    ),
    calendar: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M16 3v4M8 3v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01" />
      </>
    ),
    asset: (
      <>
        <path d="M4 8h16v10H4zM7 8V5h10v3M8 13h8M8 16h5" />
        <path d="M7 21v-3M17 21v-3" />
      </>
    ),
    building: (
      <>
        <path d="M4 21V3h11v18M15 9h5v12M8 7h3M8 11h3M8 15h3M8 19h3M18 13h.01M18 17h.01M2 21h20" />
      </>
    ),
    bell: (
      <>
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
        <path d="M10 21h4" />
      </>
    ),
    chart: (
      <>
        <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
      </>
    ),
    search: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4-4" />
      </>
    ),
    plus: <path d="M12 5v14M5 12h14" />,
    menu: <path d="M4 7h16M4 12h16M4 17h16" />,
    arrow: <path d="m9 18 6-6-6-6" />,
    check: <path d="m5 12 4 4L19 6" />,
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    warning: (
      <>
        <path d="M12 3 2.8 20h18.4L12 3Z" />
        <path d="M12 9v4M12 17h.01" />
      </>
    ),
    user: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21a8 8 0 0 1 16 0" />
      </>
    ),
    close: <path d="m6 6 12 12M18 6 6 18" />,
    filter: <path d="M4 5h16M7 12h10M10 19h4" />,
    download: (
      <>
        <path d="M12 3v12M7 10l5 5 5-5M4 21h16" />
      </>
    ),
    logout: (
      <>
        <path d="M10 5H4v14h6M14 8l4 4-4 4M8 12h10" />
      </>
    ),
    iot: (
      <>
        <circle cx="12" cy="12" r="2" />
        <path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7" />
        <path d="M5.5 5.5a9 9 0 0 0 0 13M18.5 5.5a9 9 0 0 1 0 13" />
      </>
    ),
  };

  return (
    <svg
      aria-hidden="true"
      fill="none"
      height={size}
      viewBox="0 0 24 24"
      width={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.7"
    >
      {paths[name]}
    </svg>
  );
}

function StatusBadge({ status }: { status: WorkStatus }) {
  const className =
    status === "เสร็จสิ้น"
      ? "done"
      : status === "กำลังดำเนินการ"
        ? "active"
        : status === "รอตรวจรับ"
          ? "review"
          : "waiting";
  return <span className={`cmms-status ${className}`}>{status}</span>;
}

function PriorityBadge({ priority }: { priority: Priority }) {
  return (
    <span className={`cmms-priority ${priority === "วิกฤต" ? "critical" : priority === "สูง" ? "high" : "normal"}`}>
      {priority}
    </span>
  );
}

function WorkTypeBadge({ type }: { type: WorkOrder["type"] }) {
  const label = type === "PM" ? "PM" : type === "CM" ? "Corrective" : "Emergency";
  return <span className={`cmms-work-type ${type.toLowerCase()}`}>{label}</span>;
}

function KpiCard({
  label,
  value,
  note,
  tone,
  icon,
}: {
  label: string;
  value: string;
  note: string;
  tone: string;
  icon: IconName;
}) {
  return (
    <article className={`cmms-kpi ${tone}`}>
      <div className="cmms-kpi-icon">
        <Icon name={icon} size={22} />
      </div>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{note}</small>
      </div>
    </article>
  );
}

function WorkOrderTable({
  orders,
  onSelect,
}: {
  orders: WorkOrder[];
  onSelect: (order: WorkOrder) => void;
}) {
  return (
    <div className="cmms-table-wrap">
      <table className="cmms-table">
        <thead>
          <tr>
            <th>ใบงาน</th>
            <th>เครื่องจักร / ไซต์</th>
            <th>ความสำคัญ</th>
            <th>ผู้รับผิดชอบ</th>
            <th>กำหนดเสร็จ</th>
            <th>สถานะ</th>
            <th aria-label="เปิดรายละเอียด" />
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => (
            <tr key={order.id} onClick={() => onSelect(order)}>
              <td>
                <div className="cmms-order-title">
                  <WorkTypeBadge type={order.type} />
                  <div>
                    <strong>{order.title}</strong>
                    <small>{order.id}</small>
                  </div>
                </div>
              </td>
              <td>
                <strong className="cmms-cell-main">{order.assetId}</strong>
                <small className="cmms-cell-sub">{order.site}</small>
              </td>
              <td>
                <PriorityBadge priority={order.priority} />
              </td>
              <td>
                <span className="cmms-assignee">
                  <i>{order.assignee === "ยังไม่มอบหมาย" ? "—" : order.assignee.charAt(0)}</i>
                  {order.assignee}
                </span>
              </td>
              <td>
                <span className="cmms-due">{order.due}</span>
              </td>
              <td>
                <StatusBadge status={order.status} />
              </td>
              <td>
                <button className="cmms-row-open" type="button" aria-label={`เปิด ${order.id}`}>
                  <Icon name="arrow" size={17} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {orders.length === 0 && (
        <div className="cmms-empty">
          <Icon name="search" size={28} />
          <strong>ไม่พบใบงาน</strong>
          <span>ลองเปลี่ยนคำค้นหาหรือตัวกรองสถานะ</span>
        </div>
      )}
    </div>
  );
}

function DashboardPage({
  orders,
  alerts,
  schedule,
  siteAssets,
  pmCompliance,
  maintenanceState,
  jobsiteId,
  managerDemoSite,
  managerUat,
  managerOnline,
  canOperate,
  onSelectOrder,
  onNavigate,
  onCreate,
}: {
  orders: WorkOrder[];
  alerts: AlertItem[];
  schedule: PmItem[];
  siteAssets: Asset[];
  pmCompliance: number | null;
  maintenanceState: MaintenanceState;
  jobsiteId: string;
  managerDemoSite?: string;
  managerUat?: boolean;
  managerOnline?: boolean;
  canOperate: boolean;
  onSelectOrder: (order: WorkOrder) => void;
  onNavigate: (page: Page) => void;
  onCreate: () => void;
}) {
  const [calendarVisited, setCalendarVisited] = useState(false);
  const openOrders = orders.filter((order) => order.status !== "เสร็จสิ้น");
  const criticalAlerts = alerts.filter((alert) => alert.level === "critical" && !alert.acknowledged);
  const watchedAssets = siteAssets.filter((asset) => asset.health !== "ปกติ");
  const evaluatedAt = new Date().toISOString();
  const dueToday = openOrders.filter((order) => orderTiming(order, evaluatedAt).dueToday);
  const unknownDue = openOrders.filter((order) => orderTiming(order, evaluatedAt).unknownDue).length;

  return (
    <div className="cmms-dashboard-page">
      <PlanProgressOverview
        state={maintenanceState}
        jobsiteId={jobsiteId}
        onOpenPlans={() => onNavigate("pm")}
      />

      {managerDemoSite && <ManagerDashboardDemo key={jobsiteId} siteId={jobsiteId} siteName={managerDemoSite} online={managerOnline} uat={managerUat}
        orders={orders} maintenance={maintenanceState} onOpenOrder={onSelectOrder} onPlans={() => onNavigate("pm")}
        onCreate={onCreate} onReports={() => onNavigate("reports")}
        onOrders={() => onNavigate("work-orders")} onRepairs={() => onNavigate("repair-requests")} />}
      {!managerDemoSite && <>
      <section className="cmms-action-banner">
        <div>
          <span className="cmms-live-label">
            <i />
            {canOperate ? "สรุปวันนี้" : "สิทธิ์ดูข้อมูล"}
          </span>
          <h2>{canOperate ? `ต้องติดตาม ${openOrders.length + criticalAlerts.length} รายการ` : "ดูข้อมูลเท่านั้น"}</h2>
          <p>{canOperate ? `Alarm วิกฤต ${criticalAlerts.length} รายการ • ใบงานครบกำหนดวันนี้ ${dueToday.length} รายการ` : "ดูแผน PM และรายงานได้ แต่แก้ไขข้อมูลไม่ได้"}</p>
        </div>
        {canOperate && (
          <button className="cmms-primary-button" type="button" onClick={onCreate}>
            <Icon name="plus" size={18} />
            สร้างใบงาน
          </button>
        )}
      </section>

      <section className={`cmms-kpi-grid ${canOperate ? "" : "viewer"}`} aria-label="ตัวชี้วัดหลัก">
        {canOperate && (
          <KpiCard
            icon="clipboard"
            label="ใบงานที่เปิดอยู่"
            value={String(openOrders.length)}
            note={`${dueToday.length} งานครบกำหนดวันนี้ • ไม่ทราบวันกำหนด ${unknownDue} งาน`}
            tone="blue"
          />
        )}
        <KpiCard
          icon="calendar"
          label={pmCompliance == null ? "PM เดือนนี้" : "PM (ค่าที่กำหนด)"}
          value={pmCompliance == null ? "—" : `${pmCompliance}%`}
          note={pmCompliance == null ? "ยังไม่มีผลคำนวณ PM ประจำเดือนที่ยืนยันแล้ว" : "ค่า PM ตัวอย่างในโหมด Demo"}
          tone="cyan"
        />
        {canOperate && (
          <KpiCard
            icon="warning"
            label="Alarm วิกฤต"
            value={String(criticalAlerts.length)}
            note="ต้องตอบสนองภายใน SLA"
            tone="red"
          />
        )}
        <KpiCard
          icon="asset"
          label="เครื่องจักรเฝ้าระวัง"
          value={String(watchedAssets.length)}
          note={`ทั้งหมด ${siteAssets.length} เครื่อง`}
          tone="amber"
        />
      </section>
      </>}

      <details className="cmms-calendar-disclosure" onToggle={(event) => {
        if (event.currentTarget.open) setCalendarVisited(true);
      }}>
        <summary>
          <Icon name="calendar" size={20} />
          <span>ปฏิทินงานซ่อมบำรุง</span>
        </summary>
        {calendarVisited && <WorkCalendar key={jobsiteId} site={jobsiteId} orders={orders} state={maintenanceState}
          onOrder={onSelectOrder} onReports={() => onNavigate("service-reports")} onPlans={() => onNavigate("pm")} />}
      </details>

      <PmDueReminderPanel
        state={maintenanceState}
        jobsiteId={jobsiteId}
        onOpenReports={() => onNavigate("service-reports")}
      />

      {canOperate && (
        <section className="cmms-dashboard-grid">
          <article className="cmms-panel cmms-work-panel">
            <div className="cmms-panel-heading">
              <div>
                <span>WORK ORDERS</span>
                <h3>ใบงานที่ต้องติดตาม</h3>
              </div>
              <button type="button" onClick={() => onNavigate("work-orders")}>
                ดูทั้งหมด <Icon name="arrow" size={15} />
              </button>
            </div>
            <WorkOrderTable orders={openOrders.slice(0, 4)} onSelect={onSelectOrder} />
          </article>

          <article className="cmms-panel cmms-alert-panel">
            <div className="cmms-panel-heading">
              <div>
                <span>IOT EVENTS</span>
                <h3>เหตุการณ์ล่าสุด</h3>
              </div>
              <button type="button" onClick={() => onNavigate("alerts")}>
                ดูทั้งหมด <Icon name="arrow" size={15} />
              </button>
            </div>
            <div className="cmms-alert-list">
              {alerts.slice(0, 3).map((alert) => (
                <div className="cmms-alert-item" key={alert.id}>
                  <span className={`cmms-alert-dot ${alert.level}`} />
                  <div>
                    <strong>{alert.title}</strong>
                    <p>{alert.assetId} • {alert.site}</p>
                    <small>{alert.time}</small>
                  </div>
                  <b>{alert.value}</b>
                </div>
              ))}
            </div>
          </article>
        </section>
      )}

      <section className="cmms-dashboard-grid bottom">
        <article className="cmms-panel">
          <div className="cmms-panel-heading">
            <div>
              <span>PM SCHEDULE</span>
              <h3>แผนงาน 4 วันข้างหน้า</h3>
            </div>
            <button type="button" onClick={() => onNavigate("pm")}>
              ดูแผน PM <Icon name="arrow" size={15} />
            </button>
          </div>
          <div className="cmms-mini-schedule">
            {schedule.slice(0, 3).map((item) => (
              <div key={item.id}>
                <time>
                  <strong>{item.date}</strong>
                  <span>{item.day}</span>
                </time>
                <p>
                  <strong>{item.title}</strong>
                  <span>{item.site} • {item.assets} เครื่อง</span>
                </p>
                <em className={item.status === "กำลังดำเนินการ" ? "active" : ""}>
                  {item.status}
                </em>
              </div>
            ))}
          </div>
        </article>

        <article className="cmms-panel cmms-health-panel">
          <div className="cmms-panel-heading">
            <div>
              <span>ASSET HEALTH</span>
              <h3>สถานะเครื่องจักร</h3>
            </div>
            {canOperate && (
              <button type="button" onClick={() => onNavigate("assets")}>
                ดูทะเบียน <Icon name="arrow" size={15} />
              </button>
            )}
          </div>
          <div className="cmms-health-content">
            <div className="cmms-health-ring">
              <div>
                <strong>98.7%</strong>
                <span>Connected</span>
              </div>
            </div>
            <div className="cmms-health-legend">
              <p><i className="healthy" /><span>ปกติ</span><strong>{siteAssets.filter((asset) => asset.health === "ปกติ").length}</strong></p>
              <p><i className="watch" /><span>เฝ้าระวัง</span><strong>{siteAssets.filter((asset) => asset.health === "เฝ้าระวัง").length}</strong></p>
              <p><i className="critical" /><span>วิกฤต</span><strong>{siteAssets.filter((asset) => asset.health === "วิกฤต").length}</strong></p>
              <small>ข้อมูลของไซต์ที่เลือก</small>
            </div>
          </div>
        </article>
      </section>
    </div>
  );
}

function WorkOrdersPage({
  orders,
  canOperate,
  onSelect,
  onCreate,
  reportSite,
  reportScope,
  reportMode,
  reportActor,
  materialVerified,
}: {
  orders: WorkOrder[];
  canOperate: boolean;
  onSelect: (order: WorkOrder) => void;
  onCreate: () => void;
  reportSite: Jobsite;
  reportScope: string;
  reportMode: "online" | "demo";
  reportActor: Pick<LiveScope, "userId" | "role">;
  materialVerified: boolean;
}) {
  const [status, setStatus] = useState<"ทั้งหมด" | WorkStatus>("ทั้งหมด");
  const [query, setQuery] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const filters = { query, status, from, to, assigneeId };
  const filtered = filterWorkOrders(orders, filters);
  const assignees = [...new Map(orders.filter(o => o.assigneeId).map(o => [o.assigneeId!, o.assignee])).entries()];
  const unknownDates = orders.filter(o => !orderCreatedDate(o)).length;

  return (
    <section className="cmms-panel cmms-page-panel cmms-work-orders-page">
      <div className="cmms-list-toolbar">
        <div className="cmms-tabs" role="group" aria-label="กรองสถานะใบงาน">
          {(["ทั้งหมด", "รอมอบหมาย", "กำลังดำเนินการ", "รอตรวจรับ", "เสร็จสิ้น"] as const).map(
            (item) => (
              <button
                className={status === item ? "active" : ""}
                aria-pressed={status === item}
                key={item}
                onClick={() => setStatus(item)}
                type="button"
              >
                {item}
                <span>
                  {item === "ทั้งหมด"
                    ? orders.length
                    : orders.filter((order) => order.status === item).length}
                </span>
              </button>
            ),
          )}
        </div>
        <div className="cmms-list-actions">
          <label className="cmms-inline-search">
            <Icon name="search" size={17} />
            <input
              aria-label="ค้นหาใบงาน"
              placeholder="ค้นหาใบงาน เครื่องจักร หรือไซต์"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <button className="cmms-secondary-button" type="button" aria-expanded={showFilters} aria-controls="wo-filters" onClick={() => setShowFilters(value => !value)}>
            <Icon name="filter" size={17} />
            ตัวกรอง
          </button>
          {canOperate && (
            <button className="cmms-primary-button" type="button" onClick={onCreate}>
              <Icon name="plus" size={17} />
              สร้างใบงาน
            </button>
          )}
        </div>
      </div>
      {showFilters && <div className="wo-search-filters" id="wo-filters">
        <label>สร้างตั้งแต่วันที่ (ไทย)<input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label>ถึงวันที่ (ไทย)<input type="date" value={to} onChange={e => setTo(e.target.value)} /></label>
        <label>ผู้รับผิดชอบ<select value={assigneeId} onChange={e => setAssigneeId(e.target.value)}><option value="">ทุกคน</option>{assignees.map(([id,name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <button className="cmms-secondary-button" type="button" onClick={() => { setFrom(""); setTo(""); setAssigneeId(""); setQuery(""); setStatus("ทั้งหมด"); }}>ล้างตัวกรอง</button>
      </div>}
      {from && to && from > to && <p role="alert">วันที่เริ่มต้องไม่เกินวันที่สิ้นสุด</p>}
      {(from || to) && unknownDates > 0 && <p role="status">ใบงานเดิม {unknownDates} รายการไม่มีเวลาสร้างที่ยืนยันได้ จึงไม่รวมในตัวกรองวันที่ ล้างวันที่เพื่อดูทั้งหมด</p>}
      <p className="wo-result-count" role="status">พบ {filtered.length} ใบงาน</p>
      <details className="wo-export-panel">
      <summary>ดาวน์โหลดรายงานใบงานและวัสดุ <span>Excel / PDF</span></summary>
      <OrderSummaryExport orders={orders} filters={filters} siteId={reportSite.id} siteName={reportSite.name} scopeKey={reportScope} mode={reportMode} />
      <MaterialLedgerExport orders={orders} filters={filters} siteName={reportSite.name} scope={{ ...reportActor, siteId: reportSite.id }} mode={reportMode} verified={materialVerified} />
      </details>
      <WorkOrderTable orders={filtered} onSelect={onSelect} />
    </section>
  );
}

function PMPage({ schedule }: { schedule: PmItem[] }) {
  return (
    <div className="cmms-pm-layout">
      <section className="cmms-panel cmms-pm-summary">
        <div className="cmms-panel-heading">
          <div>
            <span>JULY 2026</span>
            <h3>สถานะแผน PM ประจำเดือน</h3>
          </div>
          <button type="button">
            กรกฎาคม 2569 <Icon name="calendar" size={16} />
          </button>
        </div>
        <div className="cmms-pm-progress">
          <div className="cmms-progress-ring">
            <strong>94.2%</strong>
            <span>PM Compliance</span>
          </div>
          <div className="cmms-pm-metrics">
            <div><strong>86</strong><span>แผนทั้งหมด</span></div>
            <div><strong>81</strong><span>เสร็จแล้ว</span></div>
            <div><strong>4</strong><span>กำลังดำเนินการ</span></div>
            <div><strong>1</strong><span>เกินกำหนด</span></div>
          </div>
        </div>
      </section>

      <section className="cmms-panel cmms-calendar-panel">
        <div className="cmms-panel-heading">
          <div>
            <span>UPCOMING</span>
            <h3>กำหนดการถัดไป</h3>
          </div>
          <button className="cmms-secondary-button" type="button">
            <Icon name="download" size={16} /> ส่งออกแผน
          </button>
        </div>
        <div className="cmms-pm-list">
          {schedule.map((item) => (
            <article key={item.id}>
              <time>
                <strong>{item.date}</strong>
                <span>{item.day}</span>
                <small>{Number(item.date) < 5 ? "ส.ค." : "ก.ค."}</small>
              </time>
              <div className="cmms-pm-item-main">
                <span>{item.id}</span>
                <h4>{item.title}</h4>
                <p><Icon name="building" size={14} /> {item.site}</p>
              </div>
              <div className="cmms-pm-item-meta">
                <span>{item.assets} เครื่อง</span>
                <strong>{item.team}</strong>
              </div>
              <em className={item.status === "กำลังดำเนินการ" ? "active" : item.status === "รอยืนยัน" ? "pending" : ""}>
                {item.status}
              </em>
              <button type="button" aria-label={`เปิด ${item.id}`}><Icon name="arrow" size={18} /></button>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function AssetsPage({ initialAssetId, siteAssets, workOrders, maintenance, loading, historyError, onSelectOrder, reportSite, reportScope, reportMode, registerVerified }: { initialAssetId?: string; siteAssets: Asset[]; workOrders: WorkOrder[]; maintenance: MaintenanceState; loading: boolean; historyError: boolean; onSelectOrder: (order: WorkOrder) => void; reportSite: Jobsite; reportScope: string; reportMode: "online" | "demo"; registerVerified: boolean }) {
  const [query, setQuery] = useState("");
  const [health, setHealth] = useState<"ทั้งหมด" | AssetHealth>("ทั้งหมด");
  const [selected, setSelected] = useState<Asset | null>(null);
  const resolvedTarget = useRef(false);
  useEffect(() => {
    if (!resolvedTarget.current && initialAssetId && registerVerified) {
      resolvedTarget.current = true;
      setSelected(siteAssets.find(asset => asset.id === initialAssetId) ?? null);
    }
  }, [initialAssetId, registerVerified, siteAssets]);

  const filtered = filterRegisteredAssets(siteAssets, { query, health }, reportSite.name);

  return (
    <>
      <section className="cmms-panel cmms-page-panel cmms-assets-page">
        {initialAssetId && !siteAssets.some(asset => asset.id === initialAssetId) && <p role="alert">ไม่พบเครื่องจักรจากลิงก์ในไซต์นี้ หรือเครื่องจักรถูกปิดใช้งาน</p>}
        <AssetRegisterExport assets={siteAssets} filters={{ query, health }} siteId={reportSite.id} siteName={reportSite.name} scopeKey={reportScope} mode={reportMode} verified={registerVerified} />
        <div className="cmms-list-toolbar">
          <div className="cmms-asset-stats">
            <span><i className="healthy" />ปกติ <strong>{siteAssets.filter((asset) => asset.health === "ปกติ").length}</strong></span>
            <span><i className="watch" />เฝ้าระวัง <strong>{siteAssets.filter((asset) => asset.health === "เฝ้าระวัง").length}</strong></span>
            <span><i className="critical" />วิกฤต <strong>{siteAssets.filter((asset) => asset.health === "วิกฤต").length}</strong></span>
          </div>
          <div className="cmms-list-actions">
            <label className="cmms-inline-search">
              <Icon name="search" size={17} />
              <input
                aria-label="ค้นหาเครื่องจักร"
                placeholder="ค้นหารหัส ชื่อ รุ่น Serial หรือตำแหน่ง"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <select
              className="cmms-select"
              aria-label="กรองสถานะเครื่องจักร"
              value={health}
              onChange={(event) => setHealth(event.target.value as "ทั้งหมด" | AssetHealth)}
            >
              <option>ทั้งหมด</option>
              <option>ปกติ</option>
              <option>เฝ้าระวัง</option>
              <option>วิกฤต</option>
            </select>
          </div>
        </div>
        <div className="cmms-asset-grid">
          {filtered.map((asset) => (
            <button className="cmms-asset-card" key={asset.id} type="button" onClick={() => setSelected(asset)}>
              <div className="cmms-asset-card-top">
                <span className="cmms-asset-icon"><Icon name="asset" size={21} /></span>
                <span className={`cmms-health-badge ${asset.health === "ปกติ" ? "healthy" : asset.health === "เฝ้าระวัง" ? "watch" : "critical"}`}>
                  <i />{asset.health}
                </span>
              </div>
              <span className="cmms-asset-id">{asset.id}</span>
              <h3>{asset.name}</h3>
              <p><Icon name="building" size={14} /> {asset.site}</p>
              <small>{asset.location}</small>
              <div className="cmms-asset-card-bottom">
                <span><small>Sensor</small><strong>{asset.sensor}</strong></span>
                <span><small>PM ครั้งถัดไป</small><strong>{asset.nextPm}</strong></span>
              </div>
            </button>
          ))}
        </div>
      </section>
      {selected && (
        <div className="cmms-drawer-backdrop" onClick={() => setSelected(null)}>
          <aside className="cmms-drawer" onClick={(event) => event.stopPropagation()}>
            <button className="cmms-close-button" type="button" onClick={() => setSelected(null)} aria-label="ปิด">
              <Icon name="close" size={20} />
            </button>
            <span className="cmms-drawer-eyebrow">ASSET PROFILE</span>
            <div className="cmms-drawer-title">
              <span className="cmms-asset-icon"><Icon name="asset" size={23} /></span>
              <div><small>{selected.id}</small><h2>{selected.name}</h2></div>
            </div>
            <span className={`cmms-health-badge large ${selected.health === "ปกติ" ? "healthy" : selected.health === "เฝ้าระวัง" ? "watch" : "critical"}`}><i />{selected.health}</span>
            <dl className="cmms-detail-list">
              <div><dt>ประเภท</dt><dd>{selected.type}</dd></div>
              <div><dt>ไซต์</dt><dd>{selected.site}</dd></div>
              <div><dt>ตำแหน่ง</dt><dd>{selected.location}</dd></div>
              <div><dt>อาคาร / ชั้น / ห้อง</dt><dd>{[selected.building, selected.floor, selected.room].filter(Boolean).join(" / ") || "ยังไม่ระบุ"}</dd></div>
              <div><dt>ผู้ผลิต</dt><dd>{selected.manufacturer || "ยังไม่ระบุ"}</dd></div>
              <div><dt>รุ่น</dt><dd>{selected.model || "ยังไม่ระบุ"}</dd></div>
              <div><dt>Serial Number</dt><dd>{selected.serialNumber || "ยังไม่ระบุ"}</dd></div>
              <div><dt>ข้อมูลล่าสุด</dt><dd>{selected.sensor}</dd></div>
              <div><dt>PM ล่าสุด</dt><dd>{selected.lastPm}</dd></div>
              <div><dt>PM ครั้งถัดไป</dt><dd>{selected.nextPm}</dd></div>
            </dl>
            <AssetHistory asset={selected} siteName={selected.site} orders={workOrders} maintenance={maintenance} loading={loading} error={historyError || !registerVerified} onSelectOrder={onSelectOrder} scopeKey={reportScope} mode={reportMode} />
            {registerVerified && <AssetQr siteId={reportSite.id} assetId={selected.id} demo={reportMode === "demo"} />}
          </aside>
        </div>
      )}
    </>
  );
}

function SitesPage({ sites }: { sites: Jobsite[] }) {
  return (
    <section className="cmms-site-grid cmms-sites-page">
      {sites.map((site) => (
        <article className="cmms-panel cmms-site-card" key={site.name}>
          <div className="cmms-site-card-top">
            <span><Icon name="building" size={22} /></span>
            <small>{site.id}</small>
          </div>
          <h3>{site.name}</h3>
          <p>{site.type} • สัญญาบริการ Active</p>
          <div className="cmms-site-metrics">
            <span><small>เครื่องจักร</small><strong>{site.assetCount ?? "—"}</strong></span>
            <span><small>ใบงานเปิด</small><strong>{site.openWorkOrders ?? "—"}</strong></span>
            <span><small>PM (ค่าที่กำหนด)</small><strong>{site.pmCompliance == null ? "—" : `${site.pmCompliance}%`}</strong></span>
          </div>
          <div className="cmms-site-footer">
            <span>{site.province}</span>
            <button type="button">ดูไซต์ <Icon name="arrow" size={15} /></button>
          </div>
        </article>
      ))}
    </section>
  );
}

function AlertsPage({
  alerts,
  canOperate,
  onAcknowledge,
  onCreateOrder,
  locked = false,
}: {
  alerts: AlertItem[];
  canOperate: boolean;
  onAcknowledge: (id: string) => void;
  onCreateOrder: (alert: AlertItem) => void;
  locked?:boolean;
}) {
  return (
    <section className="cmms-panel cmms-page-panel">
      <div className="cmms-alert-summary">
        <div><span className="critical" /><strong>{alerts.filter((a) => a.level === "critical").length}</strong><small>Critical</small></div>
        <div><span className="warning" /><strong>{alerts.filter((a) => a.level === "warning").length}</strong><small>Warning</small></div>
        <div><span className="info" /><strong>{alerts.filter((a) => a.level === "info").length}</strong><small>Information</small></div>
        <p><i className="cmms-live-dot" /> IoT Gateway เชื่อมต่อปกติ</p>
      </div>
      <div className="cmms-event-list">
        {alerts.map((alert) => (
          <article className={alert.acknowledged ? "acknowledged" : ""} key={alert.id}>
            <span className={`cmms-event-icon ${alert.level}`}>
              <Icon name={alert.level === "critical" || alert.level === "warning" ? "warning" : "bell"} size={20} />
            </span>
            <div className="cmms-event-main">
              <div><span>{alert.id}</span><small>{alert.time}</small></div>
              <h3>{alert.title}</h3>
              <p>{alert.detail}</p>
              <small>{alert.assetId} • {alert.site}</small>
            </div>
            <strong className="cmms-event-value">{alert.value}</strong>
            <div className="cmms-event-actions">
              {canOperate && !alert.acknowledged ? (
                <>
                  <button className="cmms-secondary-button" type="button" disabled={locked} onClick={() => onAcknowledge(alert.id)}>
                    รับทราบ
                  </button>
                  <button className="cmms-primary-button compact" type="button" disabled={locked} onClick={() => onCreateOrder(alert)}>
                    สร้างใบงาน
                  </button>
                </>
              ) : alert.acknowledged ? (
                <span><Icon name="check" size={15} /> รับทราบแล้ว</span>
              ) : (
                <span>สิทธิ์ดูข้อมูล</span>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function ReportsPage({ siteAssets }: { siteAssets: Asset[] }) {
  const bars = [72, 84, 78, 91, 88, 94];
  return (
    <div className="cmms-report-grid">
      <section className="cmms-panel cmms-report-wide">
        <div className="cmms-panel-heading">
          <div><span>PM PERFORMANCE</span><h3>อัตราการดำเนินงานตามแผน</h3></div>
          <button type="button">6 เดือนล่าสุด <Icon name="calendar" size={16} /></button>
        </div>
        <div className="cmms-bar-chart" aria-label="PM compliance หกเดือนล่าสุด">
          {bars.map((value, index) => (
            <div key={value}>
              <i style={{ height: `${value}%` }}>
                <span>{value}%</span>
              </i>
              <small>{["ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค."][index]}</small>
            </div>
          ))}
        </div>
      </section>
      <section className="cmms-panel cmms-sla-panel">
        <div className="cmms-panel-heading">
          <div><span>SLA</span><h3>การตอบสนอง</h3></div>
        </div>
        <div className="cmms-sla-score"><strong>92%</strong><span>ภายใน SLA</span></div>
        <dl>
          <div><dt>เวลาตอบรับเฉลี่ย</dt><dd>18 นาที</dd></div>
          <div><dt>เวลาแก้ไขเฉลี่ย</dt><dd>3.4 ชม.</dd></div>
          <div><dt>งานเกิน SLA</dt><dd>2 งาน</dd></div>
        </dl>
      </section>
      <section className="cmms-panel cmms-report-wide">
        <div className="cmms-panel-heading">
          <div><span>ASSET RELIABILITY</span><h3>เครื่องจักรที่ควรติดตาม</h3></div>
          <button type="button"><Icon name="download" size={16} /> ส่งออกรายงาน</button>
        </div>
        <div className="cmms-risk-list">
          {siteAssets.filter((asset) => asset.health !== "ปกติ").map((asset, index) => (
            <div key={asset.id}>
              <span>{index + 1}</span>
              <p><strong>{asset.name}</strong><small>{asset.id} • {asset.site}</small></p>
              <em className={asset.health === "วิกฤต" ? "critical" : "watch"}>{asset.health}</em>
              <b>{index === 0 ? "2 Alarm / 30 วัน" : "1 Alarm / 30 วัน"}</b>
            </div>
          ))}
        </div>
      </section>
      <section className="cmms-panel cmms-report-note">
        <Icon name="chart" size={24} />
        <h3>หมายเหตุ</h3>
        <p>รายงานนี้ใช้ข้อมูลจำลอง</p>
      </section>
    </div>
  );
}

function CreateWorkOrderModal({
  siteAssets,
  onClose,
  onSubmit,
  presetAlert,
}: {
  siteAssets: Asset[];
  onClose: () => void;
  onSubmit: (order: WorkOrder) => Promise<void>;
  presetAlert: AlertItem | null;
}) {
  const [assetId, setAssetId] = useState(presetAlert?.assetId ?? siteAssets[0].id);
  const selectedAsset = siteAssets.find((asset) => asset.id === assetId) ?? siteAssets[0];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pendingOrder = useRef<WorkOrder | null>(null);
  const dialogRef = useDialogFocus<HTMLDivElement>(() => { if (!busy) onClose(); });

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const now = new Date();
    let dueAt: string | null = null;
    if (!pendingOrder.current) {
      try { dueAt = bangkokInputToInstant(String(form.get("dueAt") ?? "")); }
      catch (error) { setError(error instanceof Error ? error.message : "วันกำหนดเสร็จไม่ถูกต้อง"); return; }
    }
    const order: WorkOrder = pendingOrder.current ?? {
      id: `WO-${crypto.randomUUID()}`,
      type: form.get("type") as WorkOrder["type"],
      title: String(form.get("title")),
      assetId,
      assetName: selectedAsset.name,
      site: selectedAsset.site,
      jobsiteId: selectedAsset.jobsiteId,
      priority: form.get("priority") as Priority,
      status: "รอมอบหมาย",
      assignee: "ยังไม่มอบหมาย",
      due: String(form.get("due")),
      dueAt,
      created: new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(now),
      createdAt: now.toISOString(),
      progress: 0,
      description: String(form.get("detail") ?? ""),
    };
    pendingOrder.current = order; setBusy(true); setError("");
    try { await onSubmit(order); pendingOrder.current = null; }
    catch (e) {
      if (e instanceof OrderCommandError && e.kind !== "failed") pendingOrder.current = null;
      setError(e instanceof Error ? e.message : "สร้างใบงานไม่สำเร็จ");
    } finally { setBusy(false); }
  };

  return (
    <div className="cmms-modal-backdrop" onMouseDown={() => { if (!busy) onClose(); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="create-work-order-title" tabIndex={-1} className="cmms-modal" onMouseDown={(event) => event.stopPropagation()}>
        <div className="cmms-modal-heading">
          <div><span>NEW WORK ORDER</span><h2 id="create-work-order-title">สร้างใบงานใหม่</h2><p>ระบุงาน เครื่องจักร และระดับการตอบสนอง</p></div>
          <button type="button" disabled={busy} onClick={onClose} aria-label="ปิด"><Icon name="close" size={20} /></button>
        </div>
        <form onSubmit={handleSubmit}>
          <fieldset disabled={busy || !!pendingOrder.current} style={{ border: 0, padding: 0, margin: 0 }}>
          <label>
            ชื่องาน
            <input
              name="title"
              required
              maxLength={300}
              defaultValue={presetAlert ? `ตรวจสอบ: ${presetAlert.title}` : ""}
              placeholder="เช่น PM ระบบ AHU ประจำเดือน"
            />
          </label>
          <div className="cmms-form-row">
            <label>
              ประเภทงาน
              <select name="type" defaultValue={presetAlert ? "EM" : "PM"}>
                <option value="PM">PM — Preventive Maintenance</option>
                <option value="CM">CM — Corrective Maintenance</option>
                <option value="EM">EM — Emergency Maintenance</option>
              </select>
            </label>
            <label>
              ระดับความสำคัญ
              <select name="priority" defaultValue={presetAlert?.level === "critical" ? "วิกฤต" : "ปกติ"}>
                <option>วิกฤต</option>
                <option>สูง</option>
                <option>ปกติ</option>
                <option>ต่ำ</option>
              </select>
            </label>
          </div>
          <label>
            เครื่องจักร
            <select value={assetId} onChange={(event) => setAssetId(event.target.value)}>
              {siteAssets.map((asset) => (
                <option key={asset.id} value={asset.id}>{asset.id} — {asset.name}</option>
              ))}
            </select>
          </label>
          <div className="cmms-selected-asset">
            <Icon name="building" size={17} />
            <p><strong>{selectedAsset.site}</strong><span>{selectedAsset.location}</span></p>
            <em>{selectedAsset.health}</em>
          </div>
          <div className="cmms-form-row">
            <label>
              กำหนดเสร็จ
              <input aria-label="กำหนดเสร็จ" name="due" maxLength={200} placeholder="ระบุวันและเวลาที่ต้องการให้เสร็จ" required />
              <span>ข้อความกำหนดเสร็จสำหรับแสดงในใบงาน</span>
            </label>
            <p>เลือกผู้รับผิดชอบได้ในรายละเอียดหลังสร้างใบงาน</p>
          </div>
          <label>วันและเวลากำหนดเสร็จ (เวลาไทย)<input aria-label="วันและเวลากำหนดเสร็จ (เวลาไทย)" name="dueAt" type="datetime-local" /><span>ใช้คำนวณครบกำหนดและเกินกำหนด หากไม่ระบุ ระบบจะแสดงว่าไม่ทราบวันกำหนด ไม่ตีความจากข้อความข้างต้น</span></label>
          <label>
            รายละเอียด
            <textarea name="detail" rows={4} maxLength={4000} defaultValue={presetAlert?.detail ?? ""} placeholder="ระบุอาการ ขอบเขตงาน หรือข้อควรระวัง" />
          </label>
          </fieldset>
          {error && <p role="alert">{error}</p>}
          <div className="cmms-modal-actions">
            <button className="cmms-secondary-button" type="button" disabled={busy} onClick={onClose}>ยกเลิก</button>
            <button className="cmms-primary-button" type="submit" disabled={busy}><Icon name="plus" size={17} />{busy ? "กำลังบันทึก…" : pendingOrder.current ? "ลองคำสั่งเดิมอีกครั้ง" : "สร้างใบงาน"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function WorkOrderDrawer({
  order,
  siteAssets,
  canOperate,
  onClose,
  onUpdateStatus,
  user, assignees, commands, onExecute, onRefresh, onMaterial,
  unavailable = false,
}: {
  order: WorkOrder;
  siteAssets: Asset[];
  canOperate: boolean;
  onClose: () => void;
  onUpdateStatus: (id: string, status: WorkStatus) => void;
  user: DemoUser;
  assignees: Array<{ id: string; displayName: string }>;
  commands: boolean;
  onExecute: (request: OrderCommandRequest) => Promise<void>;
  onRefresh: () => Promise<void>;
  onMaterial: (request: MaterialRequest) => Promise<void>;
  unavailable?:boolean;
}) {
  const asset = siteAssets.find((item) => item.id === order.assetId);
  const dialogRef = useDialogFocus<HTMLElement>(onClose);
  const [exportNotice, setExportNotice] = useState("");
  const stage = orderStage(({ รอมอบหมาย: "waiting", กำลังดำเนินการ: "in_progress", รอตรวจรับ: "review", เสร็จสิ้น: "completed" } as const)[order.status]);
  const nextAction =
    order.status === "รอมอบหมาย"
      ? { label: "เริ่มดำเนินการ", status: "กำลังดำเนินการ" as WorkStatus }
      : order.status === "กำลังดำเนินการ"
        ? { label: "ส่งตรวจรับ", status: "รอตรวจรับ" as WorkStatus }
        : order.status === "รอตรวจรับ"
          ? { label: "ปิดใบงาน", status: "เสร็จสิ้น" as WorkStatus }
          : null;

  return (
    <div className="cmms-drawer-backdrop" onMouseDown={onClose}>
      <aside ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="work-order-title" tabIndex={-1} className="cmms-drawer order" onMouseDown={(event) => event.stopPropagation()}>
        <button className="cmms-close-button" type="button" onClick={onClose} aria-label="ปิด">
          <Icon name="close" size={20} />
        </button>
        <span className="cmms-drawer-eyebrow">WORK ORDER</span>
        <div className="cmms-order-drawer-id">
          <WorkTypeBadge type={order.type} />
          <strong>{order.id}</strong>
        </div>
        <h2 id="work-order-title">{order.title}</h2>
        <div className="cmms-order-drawer-badges">
          <StatusBadge status={order.status} />
          <PriorityBadge priority={order.priority} />
        </div>
        <div className="cmms-progress-block">
          <div><span>{commands ? "ขั้นตอนใบงาน" : "ความคืบหน้า"}</span><strong>{commands ? stage.label : `${order.progress}%`}</strong></div>
          <i><span style={{ width: `${commands ? stage.value : order.progress}%` }} /></i>
          {commands && <p>แถบนี้แสดงขั้นตอนงาน ไม่ใช่เปอร์เซ็นต์งานที่ทำจริง</p>}
        </div>
        <dl className="cmms-detail-list">
          <div><dt>เครื่องจักร</dt><dd>{order.assetId}<small>{order.assetName}</small></dd></div>
          <div><dt>ไซต์</dt><dd>{order.site}</dd></div>
          <div><dt>ผู้รับผิดชอบ</dt><dd>{order.assignee}</dd></div>
          <div><dt>กำหนดเสร็จ</dt><dd>{order.due}</dd></div>
          <div><dt>สร้างเมื่อ</dt><dd>{order.created}</dd></div>
          {order.description && <div><dt>รายละเอียด</dt><dd>{order.description}</dd></div>}
          {asset && <div><dt>Sensor (ข้อมูลจำลอง)</dt><dd>{asset.sensor}</dd></div>}
        </dl>
        <div className="cmms-drawer-section">
          {unavailable ? <p role="alert">ยังตรวจข้อมูลใบงานใหม่ไม่ได้ คงข้อมูลและร่างเดิมไว้ หยุดแก้ไขและส่งออกจนโหลดสำเร็จ</p> : <><ExcelDownloadButton filename={`${order.id}.xlsx`} sheets={() => workOrderSheets(order, commands)} onToast={setExportNotice} /><WorkOrderPdfButton order={order} advanced={commands} /></>}
          {exportNotice && <p role="status">{exportNotice}</p>}
          {user.role === "user" && <p>ดูข้อมูลได้ แต่แก้ไขหรืออนุมัติใบงานไม่ได้</p>}
          <h3>กิจกรรม</h3>
          <div className="cmms-timeline">
            {(order.events ?? []).map(event => <p key={event.id}><i /><span><strong>{({ create: "สร้างใบงาน", assign: "มอบหมายงาน", start: "เริ่มงาน", submit: "ส่งตรวจรับ", approve: "ตรวจรับงาน", return: "ส่งกลับแก้ไข", material: "บันทึกวัสดุ", void_material: "ยกเลิกรายการวัสดุ", note: "เพิ่มบันทึก" } as Record<string, string>)[event.command] ?? event.command}</strong><small>{new Date(event.at).toLocaleString("th-TH")} • {event.actorName}</small>{event.note && <span>{event.note}</span>}</span></p>)}
            {order.historyStatus === "loading" ? <p role="status">กำลังโหลดประวัติ…</p> : order.historyStatus === "error" ? <p role="alert">โหลดประวัติไม่สำเร็จ กดโหลดข้อมูลล่าสุดเพื่อลองใหม่</p> : !order.events?.length && <p>ยังไม่มีบันทึกกิจกรรมสำหรับใบงานนี้</p>}
          </div>
        </div>
        <fieldset disabled={unavailable} style={{border:0,padding:0,margin:0}}>
        {commands && <WorkOrderMaterials key={`materials:${order.id}`} order={order} user={user} onRecord={onMaterial} onRefresh={onRefresh} />}
        {commands ? <WorkOrderActions key={order.id} order={order} user={user} assignees={assignees} onExecute={onExecute} onRefresh={onRefresh} /> : canOperate && user.role === "admin" && (
          <div className="cmms-drawer-actions">
            {nextAction && (
              <button className="cmms-primary-button" type="button" onClick={() => onUpdateStatus(order.id, nextAction.status)}>
                <Icon name="check" size={17} />{nextAction.label}
              </button>
            )}
          </div>
        )}
        </fieldset>
      </aside>
    </div>
  );
}

function UserProfileModal({
  user,
  activeJobsite,
  allowedJobsiteCount,
  onClose,
  onLogout,
}: {
  user: DemoUser;
  activeJobsite: Jobsite;
  allowedJobsiteCount: number;
  onClose: () => void;
  onLogout: () => void;
}) {
  return (
    <div className="cmms-modal-backdrop" onMouseDown={onClose}>
      <section
        aria-labelledby="cmms-user-profile-title"
        aria-modal="true"
        className="cmms-user-profile-modal"
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="cmms-user-profile-heading">
          <div className="cmms-user-profile-avatar">{user.initials}</div>
          <div>
            <span>USER PROFILE</span>
            <h2 id="cmms-user-profile-title">{user.displayName}</h2>
            <p>{user.title}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="ปิดข้อมูลผู้ใช้งาน">
            <Icon name="close" size={20} />
          </button>
        </div>
        <dl className="cmms-user-profile-details">
          <div><dt>ชื่อเข้าสู่ระบบ</dt><dd>{user.username}</dd></div>
          <div><dt>บทบาท</dt><dd>{roleLabels[user.role]}</dd></div>
          <div><dt>สิทธิ์การใช้งาน</dt><dd>{user.title}</dd></div>
          <div><dt>ไซต์ปัจจุบัน</dt><dd>{activeJobsite.name}</dd></div>
          <div><dt>พื้นที่ที่เข้าถึงได้</dt><dd>{allowedJobsiteCount} Jobsite</dd></div>
          <div><dt>สถานะบัญชี</dt><dd><span><i />ใช้งานอยู่</span></dd></div>
        </dl>
        <div className="cmms-user-profile-actions">
          <button className="cmms-secondary-button" type="button" onClick={onClose}>ปิด</button>
          <button className="cmms-user-profile-logout" type="button" onClick={onLogout}>
            <Icon name="logout" size={18} />ออกจากระบบ
          </button>
        </div>
      </section>
    </div>
  );
}

export default function CMMSApp({
  currentUser,
  activeJobsite,
  allowedJobsites,
  masterData,
  onMasterDataChange,
  onChangeJobsite,
  onLogout,
  onlineMode,
  initialAssetId,
}: {
  currentUser: DemoUser;
  activeJobsite: Jobsite;
  allowedJobsites: Jobsite[];
  masterData: MasterDataState;
  onMasterDataChange: Dispatch<SetStateAction<MasterDataState>>;
  onChangeJobsite: () => void;
  onLogout: () => void;
  onlineMode: boolean;
  initialAssetId?: string;
}) {
  const [activePage, setActivePage] = useState<Page>(() => initialAssetId && pagesByRole[currentUser.role].includes("assets") ? "assets" : currentUser.role === "engineer" ? "service-reports" : "dashboard");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [contractReportSource, setContractReportSource] = useState<{scope:string;id:string} | null>(null);
  const [initialOperations] = useState(() => onlineMode ? { workOrders: [], alerts: [] } : loadDemoOperations({ workOrders: initialWorkOrders, alerts: initialAlerts }));
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>(initialOperations.workOrders);
  const [alerts, setAlerts] = useState<AlertItem[]>(initialOperations.alerts);
  const [maintenanceState, setMaintenanceState] = useState<MaintenanceState>(() => onlineMode ? { plans: [], serviceReports: [], repairRequests: [] } : loadMaintenanceState());
  const [maintenanceRemoteLoading, setMaintenanceRemoteLoading] = useState(onlineMode);
  const remoteMaintenanceBaseline = useRef<MaintenanceState | null>(null);
  const maintenanceSyncTimer = useRef<number | null>(null);
  const maintenanceSyncQueue = useRef(Promise.resolve());
  const [reportCommandsReady, setReportCommandsReady] = useState<boolean | null>(onlineMode ? null : false);
  const [maintenanceLoadAttempt, setMaintenanceLoadAttempt] = useState(0);
  const reportRepository = useMemo(() => createReportCommandRepository(), []);
  const repairRepository = useMemo(() => createRepairCommandRepository(), []);
  const planRepository = useMemo(() => createPlanCommandRepository(), []);
  const planConfirmations = useRef(new Map<string,PlanCommandState>());
  const [planCommandsReady, setPlanCommandsReady] = useState<boolean | null>(onlineMode ? null : false);
  const [repairCommandsReady, setRepairCommandsReady] = useState<boolean | null>(onlineMode ? null : false);
  const reportPending = useRef(false);
  const contractPending = useRef(false);
  const reportScope = `${onlineMode}:${currentUser.id}:${currentUser.role}:${activeJobsite.id}`;
  const reportScopeRef = useRef(reportScope);
  reportScopeRef.current = reportScope;
  useEffect(() => { reportScopeRef.current = reportScope; return () => { reportScopeRef.current = "closed"; }; }, [reportScope]);
  useEffect(() => {
    const preventExit = (event: BeforeUnloadEvent) => { if (reportPending.current || contractPending.current) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", preventExit);
    return () => window.removeEventListener("beforeunload", preventExit);
  }, []);
  const [operationsRemoteLoading, setOperationsRemoteLoading] = useState(onlineMode);
  const [operationsReadError,setOperationsReadError] = useState(false);
  const remoteOperationsBaseline = useRef<OperationsState | null>(null);
  const operationsSyncTimer = useRef<number | null>(null);
  const operationsSyncQueue = useRef(Promise.resolve());
  const [commandsReady, setCommandsReady] = useState<boolean | null>(onlineMode ? null : true);
  const [orderAssignees, setOrderAssignees] = useState<Array<{ id: string; displayName: string }>>([]);
  const orderRepository = useMemo(() => createOrderCommandRepository(), []);
  const alarmRepository = useMemo(() => createAlarmCommandRepository(), []);
  const [alarmReady,setAlarmReady] = useState<boolean|null>(onlineMode ? null:false);
  const [alarmLoadAttempt,setAlarmLoadAttempt] = useState(0);
  const alarmOperation = useRef<ReturnType<typeof createAlarmAcknowledgeOperation>|null>(null);
  const alarmBusyRef = useRef(false);
  const [alarmBusy,setAlarmBusy] = useState(false),[alarmError,setAlarmError] = useState(""),[alarmLocked,setAlarmLocked] = useState(false);
  const [orderUpdateConnection, setOrderUpdateConnection] = useState<OrderUpdateConnection>("connecting");
  const latestOrderRefresh = useRef<() => Promise<void>>(async () => {});
  const [selectedOrder, setSelectedOrder] = useState<WorkOrder | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [presetAlert, setPresetAlert] = useState<AlertItem | null>(null);
  const [toast, setToast] = useState("");
  const [globalSearch, setGlobalSearch] = useState("");
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const liveScope={siteId:activeJobsite.id,userId:currentUser.id,role:currentUser.role};
  // Never replace dirty legacy datasets: automatic maintenance refresh is
  // enabled only when every owning command gate is confirmed ON.
  const maintenanceLive=useSiteLiveUpdates(supabase,
    onlineMode && reportCommandsReady===true && repairCommandsReady===true && planCommandsReady===true && !maintenanceRemoteLoading,
    "maintenance",liveScope, snapshot=>prepareLiveMaintenance(supabase!,snapshot), result=>{
      const baseline=remoteMaintenanceBaseline.current;
      if(!baseline)throw new Error("Maintenance baseline unavailable");
      const merged=mergeLiveMaintenance(baseline,result.state,result.tombstones,planConfirmations.current,activeJobsite.id);
      planConfirmations.current=merged.confirmations;
      remoteMaintenanceBaseline.current=merged.state;
      setMaintenanceState(current=>mergeLiveMaintenance(current,result.state,result.tombstones,merged.confirmations,activeJobsite.id).state);
    });
  const alarmLive=useSiteLiveUpdates(supabase,
    onlineMode && alarmReady===true && commandsReady!==null && !operationsRemoteLoading,
    "alarms",liveScope, async snapshot=>snapshot.alarms!.map(row=>mapSupabaseAlarm(row as unknown as AlarmRow,
      new Map(masterData.jobsites.map(site=>[site.id,site.name])))), received=>{
      if(!remoteOperationsBaseline.current)throw new Error("Operations baseline unavailable");
      remoteOperationsBaseline.current={...remoteOperationsBaseline.current,
        alerts:mergeLiveAlarms(remoteOperationsBaseline.current.alerts,received,activeJobsite.id)};
      setAlerts(current=>mergeLiveAlarms(current,received,activeJobsite.id));
    });
  const liveAccessDenied=maintenanceLive.denied || alarmLive.denied;
  const livePermissions=useRef({maintenanceBlocked:false,alarmBlocked:false,denied:false});
  livePermissions.current={maintenanceBlocked:maintenanceLive.blocked,alarmBlocked:alarmLive.blocked,denied:!!liveAccessDenied};

  useEffect(() => {
    const previousTitle = document.title;
    document.title = "ThaiCon CMMS — Maintenance Operations";
    document.documentElement.lang = "th";
    return () => {
      document.title = previousTitle;
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(""), 2800);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    if (!onlineMode) saveMaintenanceState(maintenanceState);
  }, [maintenanceState, onlineMode]);

  useEffect(() => {
    if (!onlineMode && !saveDemoOperations({ workOrders, alerts })) {
      setToast("บันทึก Demo ไม่ได้ ข้อมูลเดิมอาจไม่สมบูรณ์หรือพื้นที่ไม่พอ หยุดแก้ไขและสำรองข้อมูลเดิมก่อน");
    }
  }, [workOrders, alerts, onlineMode]);

  const allowedJobsiteKey = allowedJobsites.map((site) => site.id).sort().join(",");
  const orderReadGeneration = useRef(0);
  const orderScope = `${onlineMode}:${currentUser.id}:${activeJobsite.id}:${allowedJobsiteKey}`;
  useEffect(() => {
    orderReadGeneration.current++;
    setSelectedOrder(null);
    return () => { orderReadGeneration.current++; };
  }, [orderScope]);

  useEffect(() => {
    let cancelled = false;
    if (!onlineMode) {
      setCommandsReady(true);
      setOrderAssignees(masterData.users.filter(u => u.active && (u.role === "admin" || (u.role === "engineer" && u.jobsiteIds.includes(activeJobsite.id)))).map(u => ({ id: u.id, displayName: u.displayName })));
      return;
    }
    setCommandsReady(null); setOrderAssignees([]);setOperationsRemoteLoading(true);setOperationsReadError(false);
    orderRepository.ready().then(async ready => {
      const users = ready && currentUser.role === "admin" ? await orderRepository.assignees(activeJobsite.id) : [];
      if (!cancelled) { setOrderAssignees(users); setCommandsReady(ready); }
    }).catch(() => { if (!cancelled) { setOperationsRemoteLoading(false);setOperationsReadError(true);setToast("ตรวจการบันทึกใบงานไม่สำเร็จ กดโหลดใบงานและ Alarm อีกครั้ง"); } });
    return () => { cancelled = true; };
  }, [onlineMode, currentUser.id, currentUser.role, activeJobsite.id, masterData.users, orderRepository,alarmLoadAttempt]);

  useEffect(() => {
    if (!onlineMode) return;
    let cancelled = false;
    setMaintenanceRemoteLoading(true);
    setReportCommandsReady(null);
    setRepairCommandsReady(null);
    setPlanCommandsReady(null);
    planConfirmations.current.clear();
    remoteMaintenanceBaseline.current = null;
    setMaintenanceState({ plans: [], serviceReports: [], repairRequests: [] });
    Promise.all([loadSupabaseMaintenanceState(allowedJobsiteKey.split(",").filter(Boolean)), reportRepository.ready(), repairRepository.ready(), planRepository.ready()])
      .then(([remoteState, ready, repairReady, planReady]) => {
        if (cancelled) return;
        setReportCommandsReady(ready);
        setRepairCommandsReady(repairReady);
        setPlanCommandsReady(planReady);
        remoteMaintenanceBaseline.current = structuredClone(remoteState);
        setMaintenanceState(remoteState);
        setMaintenanceRemoteLoading(false);
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("Unable to load maintenance workflow", error);
        remoteMaintenanceBaseline.current = null;
        setMaintenanceRemoteLoading(false);
        setToast("โหลดข้อมูลงานจาก Supabase ไม่สำเร็จ ระบบยังไม่บันทึกการแก้ไข");
      });
    return () => {
      cancelled = true;
    };
  }, [allowedJobsiteKey, currentUser.id, onlineMode, maintenanceLoadAttempt, reportRepository, repairRepository, planRepository]);

  useEffect(() => {
    if (!onlineMode || reportCommandsReady === null || repairCommandsReady === null || planCommandsReady === null || maintenanceRemoteLoading || !remoteMaintenanceBaseline.current) return;
    if (maintenanceSyncTimer.current) window.clearTimeout(maintenanceSyncTimer.current);
    const snapshot = structuredClone(maintenanceState);
    maintenanceSyncTimer.current = window.setTimeout(() => {
      maintenanceSyncQueue.current = maintenanceSyncQueue.current
        .then(async () => {
          const previous = remoteMaintenanceBaseline.current;
          if (!previous) return;
          await syncSupabaseMaintenanceState(legacyMaintenanceSlice(previous, reportCommandsReady === true, repairCommandsReady === true, planCommandsReady === true), legacyMaintenanceSlice(snapshot, reportCommandsReady === true, repairCommandsReady === true, planCommandsReady === true), currentUser.id);
          if (remoteMaintenanceBaseline.current) remoteMaintenanceBaseline.current = structuredClone(mergeLegacyMaintenanceBaseline(remoteMaintenanceBaseline.current, snapshot, reportCommandsReady === true, repairCommandsReady === true, planCommandsReady === true));
        })
        .catch((error) => {
          console.error("Unable to sync maintenance workflow", error);
          setToast("บันทึกข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง");
        });
    }, 450);
    return () => {
      if (maintenanceSyncTimer.current) window.clearTimeout(maintenanceSyncTimer.current);
    };
  }, [currentUser.id, maintenanceRemoteLoading, maintenanceState, onlineMode, reportCommandsReady, repairCommandsReady, planCommandsReady]);

  useEffect(() => {
    if (!onlineMode || commandsReady === null) return;
    let cancelled = false;
    setOperationsRemoteLoading(true);
    setOperationsReadError(false);
    setAlarmReady(null);
    alarmRepository.ready().then(async ready => ({ready,remoteState:await loadSupabaseOperationsState(allowedJobsiteKey.split(",").filter(Boolean), masterData.jobsites, masterData.assets, commandsReady,ready)}))
      .then(({remoteState,ready}) => {
        if (cancelled) return;
        setAlarmReady(ready);
        remoteOperationsBaseline.current = structuredClone(remoteState);
        setWorkOrders(remoteState.workOrders);
        setAlerts(remoteState.alerts);
        setOperationsRemoteLoading(false);
        setOperationsReadError(false);
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("Unable to load operations workflow", error);
        setOperationsReadError(true); // Retain last confirmed snapshot; do not invent zero totals.
        setOperationsRemoteLoading(false);
        setToast("โหลด Work Order และ Alarm จาก Supabase ไม่สำเร็จ");
      });
    return () => { cancelled = true; };
  }, [allowedJobsiteKey, currentUser.id, masterData.assets, masterData.jobsites, onlineMode, commandsReady,alarmRepository,alarmLoadAttempt]);

  useEffect(() => { latestOrderRefresh.current = refreshOrders; });
  useEffect(() => {
    if (!onlineMode || !commandsReady || operationsRemoteLoading || !supabase) return;
    return watchWorkOrderUpdates(supabase, activeJobsite.id, currentUser.id, {
      refresh: () => latestOrderRefresh.current(),
      connection: setOrderUpdateConnection,
      failure: () => setOrderUpdateConnection("degraded"),
    });
  }, [onlineMode, commandsReady, operationsRemoteLoading, activeJobsite.id, currentUser.id]);

  useEffect(() => {
    if (!onlineMode || commandsReady === null || alarmReady === null || operationsRemoteLoading || !remoteOperationsBaseline.current) return;
    if (operationsSyncTimer.current) window.clearTimeout(operationsSyncTimer.current);
    const snapshot: OperationsState = structuredClone({ workOrders, alerts });
    operationsSyncTimer.current = window.setTimeout(() => {
      operationsSyncQueue.current = operationsSyncQueue.current
        .then(async () => {
          const previous = remoteOperationsBaseline.current;
          if (!previous) return;
          // Online acknowledgement is always narrow/confirmed (RPC when ON,
          // boolean-only qualified PATCH on old deployments). Never autosync
          // cached Alarm title/detail/value back, even when its gate is OFF.
          await syncSupabaseOperationsState(previous, snapshot, currentUser.id, masterData.jobsites, commandsReady,true);
          if(remoteOperationsBaseline.current) remoteOperationsBaseline.current = structuredClone({...snapshot,alerts:remoteOperationsBaseline.current.alerts});
        })
        .catch((error) => {
          console.error("Unable to sync operations workflow", error);
          setToast("บันทึก Work Order หรือ Alarm ไปยัง Supabase ไม่สำเร็จ");
        });
    }, 450);
    return () => {
      if (operationsSyncTimer.current) window.clearTimeout(operationsSyncTimer.current);
    };
  }, [alerts, currentUser.id, masterData.jobsites, onlineMode, operationsRemoteLoading, workOrders, commandsReady,alarmReady]);

  useEffect(() => {
    if (!profileMenuOpen) return;

    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!profileMenuRef.current?.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProfileMenuOpen(false);
    };

    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [profileMenuOpen]);

  const logout = () => {
    if (reportPending.current || contractPending.current) { setToast("กรุณาตรวจผลบันทึกก่อนออกจากระบบ"); return; }
    setProfileMenuOpen(false);
    setProfileModalOpen(false);
    onLogout();
  };

  const cleanRoomAvailable = import.meta.env.DEV && !onlineMode && currentUser.role === "engineer"
    && activeJobsite.id === "SITE-001" && allowedJobsites.some(site => site.id === activeJobsite.id)
    && masterData.assets.some(asset => asset.active && asset.id === "CR-DP-02" && asset.jobsiteId === activeJobsite.id);
  const allowedPages: Page[] = cleanRoomAvailable ? [...pagesByRole.engineer, "pm"] : pagesByRole[currentUser.role];

  const navigate = (page: Page, sourceId?: string) => {
    if (reportPending.current || contractPending.current) { setToast("กรุณาตรวจผลบันทึกก่อนเปลี่ยนหน้า"); return; }
    if (!allowedPages.includes(page)) {
      setToast("บัญชีนี้ไม่มีสิทธิ์เปิดเมนูดังกล่าว");
      return;
    }
    setContractReportSource(sourceId ? {scope:reportScope,id:sourceId} : null);
    setActivePage(page);
    setSidebarOpen(false);
    setGlobalSearch("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const returnToJobsiteSelection = () => {
    if (reportPending.current || contractPending.current) { setToast("กรุณาตรวจผลบันทึกก่อนเปลี่ยนไซต์"); return; }
    setSidebarOpen(false);
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    onChangeJobsite();
  };

  const assertReportScope = () => {
    if (reportScopeRef.current !== reportScope || livePermissions.current.denied || livePermissions.current.maintenanceBlocked)
      throw new Error("ยังตรวจข้อมูลหรือสิทธิ์รายงานล่าสุดไม่ได้ กรุณาลองโหลดอีกครั้ง");
  };
  const assertAlarmScope = () => {
    if(reportScopeRef.current!==reportScope || livePermissions.current.denied || livePermissions.current.alarmBlocked)
      throw new Error("ยังตรวจข้อมูลหรือสิทธิ์ Alarm ล่าสุดไม่ได้ กรุณาลองโหลดอีกครั้ง");
  };
  async function refreshReport(id: string, minVersion = 1) {
    assertReportScope();
    const remote = await loadSupabaseMaintenanceState([activeJobsite.id]);
    assertReportScope();
    const baseline = remoteMaintenanceBaseline.current;
    if (!baseline) throw new Error("ยังไม่พร้อมยืนยันข้อมูลรายงาน");
    const confirmed = mergeConfirmedReport(baseline, remote, id, activeJobsite.id, minVersion);
    remoteMaintenanceBaseline.current = confirmed.state;
    setMaintenanceState(current => mergeConfirmedReport(current, remote, id, activeJobsite.id, minVersion).state);
    return confirmed.report;
  }
  async function refreshRepair(id: string, minVersion = 1) {
    assertReportScope();
    const remote = await loadSupabaseMaintenanceState([activeJobsite.id]);
    assertReportScope();
    const baseline = remoteMaintenanceBaseline.current;
    if (!baseline) throw new Error("ยังไม่พร้อมยืนยันใบแจ้งซ่อม");
    const confirmed = mergeConfirmedRepair(baseline, remote, id, activeJobsite.id, minVersion);
    remoteMaintenanceBaseline.current = confirmed.state;
    setMaintenanceState(current => mergeConfirmedRepair(current, remote, id, activeJobsite.id, minVersion).state);
    return confirmed.repair;
  }
  async function refreshPlan(id: string, minVersion = 1) {
    assertReportScope();
    const received = await planRepository.read(id,activeJobsite.id,minVersion);
    assertReportScope();
    const baseline = remoteMaintenanceBaseline.current;
    if (!baseline) throw new Error("ยังไม่พร้อมยืนยันแผน");
    const merged = mergeConfirmedPlan(baseline,received,planConfirmations.current.get(id),activeJobsite.id,minVersion);
    planConfirmations.current.set(id,merged.confirmed);
    remoteMaintenanceBaseline.current = merged.state;
    setMaintenanceState(current => mergeConfirmedPlan(current,merged.confirmed,planConfirmations.current.get(id),activeJobsite.id,minVersion).state);
    return merged.confirmed;
  }

  const createOrder = async (order: WorkOrder) => {
    if (onlineMode && commandsReady === null) throw new OrderCommandError("failed", "กำลังตรวจการบันทึกใบงาน กรุณาลองใหม่");
    if (onlineMode && commandsReady) {
      await orderRepository.create({ orderId: order.id, requestId: order.id.slice(3), siteId: activeJobsite.id, assetId: order.assetId,
        title: order.title, workType: order.type, priority: ({ วิกฤต: "critical", สูง: "high", ปกติ: "normal", ต่ำ: "low" } as const)[order.priority],
        dueLabel: order.due, description: order.description ?? "", dueAt: order.dueAt });
      await refreshOrders();
    } else if (!onlineMode) {
      const created = { ...order, version: 1, assigneeId: null, events: [{ id: crypto.randomUUID(), command: "create", actorName: currentUser.displayName, at: new Date().toISOString(), note: null, version: 1 }] };
      const next = { workOrders: [created, ...workOrders], alerts };
      if (!saveDemoOperations(next)) throw new OrderCommandError("failed", "บันทึกในเบราว์เซอร์ไม่ได้ กรุณาตรวจพื้นที่จัดเก็บ");
      setWorkOrders(next.workOrders);
    } else setWorkOrders((current) => [order, ...current]);
    setCreateOpen(false);
    setPresetAlert(null);
    setToast(`สร้างใบงาน ${order.id} แล้ว`);
    setActivePage("work-orders");
  };

  async function refreshOrders() {
    const generation = ++orderReadGeneration.current;
    if (!onlineMode) {
      const latest = loadDemoOperations({ workOrders, alerts });
      setWorkOrders(latest.workOrders); setAlerts(latest.alerts);
      if (selectedOrder) setSelectedOrder(current => current?.id === selectedOrder.id ? operationsForSite(latest.workOrders,activeJobsite.id,masterData.jobsites).find(o => o.id === current.id) ?? null : current);
      return;
    }
    const remote = await loadSupabaseOperationsState(allowedJobsiteKey.split(",").filter(Boolean), masterData.jobsites, masterData.assets, commandsReady === true,alarmReady === true);
    if (generation !== orderReadGeneration.current) return;
    // Refresh only orders; preserve unsaved alarm acknowledgement state.
    setWorkOrders(remote.workOrders);
    if (selectedOrder) {
      const current = operationsForSite(remote.workOrders,activeJobsite.id,masterData.jobsites).find(o => o.id === selectedOrder.id);
      if (current && commandsReady) {
        const [events, materials] = await Promise.all([orderRepository.history(current.id), orderRepository.materials(current.id)]);
        current.events = events.map(e => ({ id: String(e.event_no), command: e.command, actorName: e.actor_name, at: e.recorded_at, note: e.note, version: e.order_version }));
        current.materials = materials;
        current.historyStatus = "ready";
      }
      if (generation !== orderReadGeneration.current) return;
      setSelectedOrder(open => open?.id === selectedOrder.id ? current ?? null : open);
    }
  }

  async function executeOrderCommand(request: OrderCommandRequest) {
    if (onlineMode) { await orderRepository.execute(request); await refreshOrders(); return; }
    const latest = loadDemoOperations({ workOrders, alerts });
    const order = operationsForSite(latest.workOrders,activeJobsite.id,masterData.jobsites).find(o => o.id === request.orderId);
    const actor = masterData.users.find(u => u.id === currentUser.id);
    if (!order || !actor || !masterData.jobsites.find(s => s.id === activeJobsite.id)?.active) throw new OrderCommandError("denied", "ไม่มีสิทธิ์ดำเนินการใบงานนี้");
    const assignee = masterData.users.find(u => u.id === request.assigneeId);
    if (request.command === "assign" && !assignee) throw new OrderCommandError("invalid", "เลือกผู้รับผิดชอบ");
    let updated: WorkOrder;
    try {
      updated = applyDemoOrderCommand(order, activeJobsite.id, actor, request.expectedVersion,
        request.command === "assign" ? { kind: "assign", assignee: { id: assignee!.id, role: assignee!.role, active: assignee!.active, siteIds: assignee!.jobsiteIds } }
          : request.command === "note" ? { kind: "note", text: request.note ?? "" } : request.command === "return" ? { kind: "return", reason: request.note ?? "" } : { kind: request.command }, new Date().toISOString());
    } catch (e) { throw new OrderCommandError((order.version ?? 1) !== request.expectedVersion ? "conflict" : "invalid", e instanceof Error ? e.message : "คำสั่งไม่ถูกต้อง"); }
    if (assignee) updated.assignee = assignee.displayName;
    const next = { ...latest, workOrders: latest.workOrders.map(o => o.id === order.id ? updated : o) };
    if (!saveDemoOperations(next)) throw new OrderCommandError("failed", "บันทึกในเบราว์เซอร์ไม่ได้");
    setWorkOrders(next.workOrders); setSelectedOrder({ ...updated, historyStatus: "ready" });
    setToast("บันทึกใบงานแล้ว");
  }

  async function executeMaterialCommand(request: MaterialRequest) {
    if (onlineMode) { await orderRepository.material(request); await refreshOrders(); return; }
    const latest = loadDemoOperations({ workOrders, alerts });
    const order = operationsForSite(latest.workOrders,activeJobsite.id,masterData.jobsites).find(o => o.id === request.orderId);
    const actor = masterData.users.find(u => u.id === currentUser.id);
    if (!order || !actor || !masterData.jobsites.find(s => s.id === activeJobsite.id)?.active) throw new OrderCommandError("denied", "ไม่มีสิทธิ์บันทึกวัสดุ");
    let updated: WorkOrder;
    try { updated = applyDemoMaterial(order, activeJobsite.id, actor, request, new Date().toISOString()); }
    catch (e) { throw new OrderCommandError((order.version ?? 1) !== request.expectedVersion ? "conflict" : "invalid", e instanceof Error ? e.message : "ข้อมูลวัสดุไม่ถูกต้อง"); }
    const next = { ...latest, workOrders: latest.workOrders.map(o => o.id === order.id ? updated : o) };
    if (!saveDemoOperations(next)) throw new OrderCommandError("failed", "บันทึกวัสดุในเบราว์เซอร์ไม่ได้");
    setWorkOrders(next.workOrders); setSelectedOrder({ ...updated, historyStatus: "ready" }); setToast("บันทึกรายการวัสดุแล้ว");
  }

  function openOrder(order: WorkOrder) {
    if (operationSiteId(order,masterData.jobsites)!==activeJobsite.id) { setToast("ใบงานนี้ไม่อยู่ในไซต์ที่เลือก"); return; }
    const generation = ++orderReadGeneration.current;
    setSelectedOrder({ ...order, historyStatus: onlineMode && commandsReady ? "loading" : "ready" });
    if (onlineMode && commandsReady) Promise.all([orderRepository.history(order.id), orderRepository.materials(order.id)]).then(([events, materials]) => {
      if (generation !== orderReadGeneration.current) return;
      setSelectedOrder(current => current?.id === order.id ? { ...current, historyStatus: "ready", materials, events: events.map(e => ({ id: String(e.event_no), command: e.command, actorName: e.actor_name, at: e.recorded_at, note: e.note, version: e.order_version })) } : current);
    }).catch(() => { if (generation === orderReadGeneration.current) setSelectedOrder(current => current?.id === order.id ? { ...current, historyStatus: "error" } : current); });
  }

  const updateOrderStatus = (id: string, status: WorkStatus) => {
    setWorkOrders((current) =>
      current.map((order) =>
        order.id === id && operationSiteId(order,masterData.jobsites)===activeJobsite.id
          ? {
              ...order,
              jobsiteId: activeJobsite.id,
              site: activeJobsite.name,
              status,
              progress:
                status === "กำลังดำเนินการ"
                  ? Math.max(order.progress, 15)
                  : status === "รอตรวจรับ"
                    ? 90
                    : status === "เสร็จสิ้น"
                      ? 100
                      : order.progress,
            }
          : order,
      ),
    );
    setSelectedOrder((current) =>
      current?.id === id
        ? {
            ...current,
            status,
            progress:
              status === "กำลังดำเนินการ"
                ? Math.max(current.progress, 15)
                : status === "รอตรวจรับ"
                  ? 90
                  : status === "เสร็จสิ้น"
                    ? 100
                    : current.progress,
          }
        : current,
    );
    if (status === "รอตรวจรับ") {
      setSelectedOrder(null);
      setActivePage("service-reports");
      setToast(`อัปเดต ${id} แล้ว กรุณาสร้าง Service Report เพื่อส่งอนุมัติ`);
    } else {
      setToast(`อัปเดต ${id} เป็น “${status}” แล้ว`);
    }
  };

  const openOrderFromAlert = (alert: AlertItem) => {
    setPresetAlert(alert);
    setCreateOpen(true);
  };
  async function runAlarmAcknowledgement() {
    if(!alarmOperation.current || alarmBusyRef.current)return;
    alarmBusyRef.current=true;setAlarmBusy(true);setAlarmError("");
    try {
      const confirmed=await alarmOperation.current.run();assertAlarmScope();
      const merge=(rows:AlertItem[])=>rows.map(a=>a.id===confirmed.id && a.jobsiteId===confirmed.jobsiteId ? (a.version??0)>(confirmed.version??0)?a:{...confirmed,site:activeJobsite.name}:a);
      if(!remoteOperationsBaseline.current)throw new AlarmCommandError("failed","ยังไม่พร้อมยืนยันรายการ Alarm");
      remoteOperationsBaseline.current={...remoteOperationsBaseline.current,alerts:merge(remoteOperationsBaseline.current.alerts)};
      setAlerts(merge);alarmOperation.current=null;reportPending.current=false;setAlarmLocked(false);setToast("เซิร์ฟเวอร์ยืนยันการรับทราบ Alarm แล้ว");
    }catch(e){
      if(reportScopeRef.current!==reportScope)return;
      setAlarmError(e instanceof Error?e.message:"ยังยืนยันการรับทราบไม่ได้");
      if(e instanceof AlarmCommandError && e.kind!=="failed"){alarmOperation.current=null;reportPending.current=false;setAlarmLocked(false);}
    }finally{alarmBusyRef.current=false;if(reportScopeRef.current===reportScope)setAlarmBusy(false);}
  }
  function acknowledgeAlarm(id:string) {
    if(alarmBusyRef.current||reportPending.current||!scopedAlerts.some(a=>a.id===id)||currentUser.role==="user")return;
    if(onlineMode){
      if(alarmReady===null||commandsReady===null||operationsRemoteLoading||operationsReadError||alarmLive.blocked){setAlarmError("ยังตรวจระบบ Alarm ไม่สำเร็จ กรุณาลองโหลดอีกครั้ง");return;}
      alarmOperation.current=createAlarmAcknowledgeOperation(id,activeJobsite.id,alarmRepository,assertAlarmScope,!alarmReady);
      reportPending.current=true;setAlarmLocked(true);void runAlarmAcknowledgement();return;
    }
    setAlerts(current=>current.map(alert=>alert.id===id && operationSiteId(alert,masterData.jobsites)===activeJobsite.id ? {...alert,jobsiteId:activeJobsite.id,site:activeJobsite.name,acknowledged:true}:alert));
    setToast("รับทราบ Alarm ใน Demo แล้ว");
  }

  const activeGroup = allowedPages.includes(activePage)
    ? pageGroups.find((group) => group.sections.some((section) => section.id === activePage))
    : undefined;
  const visibleNavItems = navItems.flatMap((item) => {
    const group = pageGroups.find((entry) => entry.sections.some((section) => section.id === item.id));
    if (!group) return allowedPages.includes(item.id) ? [{ ...item, target: item.id, active: item.id === activePage }] : [];
    if (group.root !== item.id) return [];
    const target = group.sections.find((section) => allowedPages.includes(section.id));
    return target ? [{ ...item, target: target.id, active: activeGroup === group }] : [];
  });
  const canOperate = currentUser.role !== "user";
  const scopedWorkOrders = operationsForSite(workOrders,activeJobsite.id,masterData.jobsites);
  const scopedAlerts = operationsForSite(alerts,activeJobsite.id,masterData.jobsites);
  const unacknowledgedAlarms = scopedAlerts.filter((alarm) => !alarm.acknowledged).length;
  const unidentifiedOperations = [...workOrders,...alerts].filter(r => operationSiteId(r,masterData.jobsites) === null).length;
  const scopedAssets: Asset[] = masterData.assets
    .filter((asset) => asset.active && asset.jobsiteId === activeJobsite.id)
    .map((asset) => ({ ...asset, site: activeJobsite.name }));
  const scopedSchedule = onlineMode ? [] : operationsForSite(pmSchedule,activeJobsite.id,masterData.jobsites);
  const pageMeta = pageTitles[activePage];
  const currentPage = {
    ...pageMeta,
    subtitle: `${pageMeta.subtitle} • ${activeJobsite.name}`,
  };

  if(onlineMode && liveAccessDenied) return <main className="cmms-shell"><section className="maint-form-error" role="alert">
    <h1>สิทธิ์บัญชีหรือไซต์เปลี่ยนไป</h1><p>หยุดแสดงข้อมูลและการบันทึกของไซต์นี้ กรุณาตรวจสิทธิ์กับผู้ดูแล หรือเข้าสู่ระบบใหม่</p>
    <button type="button" className="cmms-secondary-button" onClick={()=>{maintenanceLive.retry();alarmLive.retry();}}>ตรวจสิทธิ์อีกครั้ง</button>
    <button type="button" className="cmms-secondary-button" disabled={reportPending.current} onClick={onLogout}>ออกจากระบบ</button>
    {reportPending.current && <p>ยังมีคำขอที่ไม่ยืนยันผล ให้ผู้ดูแลตรวจประวัติก่อนเริ่มคำขอใหม่</p>}
  </section></main>;

  return (
    <main className="cmms-shell">
      <aside className={`cmms-sidebar ${sidebarOpen ? "open" : ""}`}>
        <a className="cmms-brand" href="#/cmms" aria-label="ThaiCon CMMS">
          <img src={`${import.meta.env.BASE_URL}brand/thaicon-logo.jpg`} alt="" />
          <span><strong>ThaiCon</strong><small>MAINTENANCE CLOUD</small></span>
        </a>
        <div className="cmms-sidebar-caption">OPERATIONS</div>
        <nav aria-label="เมนูหลัก">
          {visibleNavItems.map((item) => (
            <button
              className={item.active ? "active" : ""}
              aria-current={item.active ? "page" : undefined}
              key={item.id}
              type="button"
              onClick={() => navigate(item.target)}
            >
              <Icon name={item.icon} size={19} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="cmms-sidebar-bottom">
          <button className="cmms-active-jobsite" type="button" onClick={returnToJobsiteSelection}>
            <span><i />JOBSITE ปัจจุบัน</span>
            <strong>{activeJobsite.name}</strong>
            <small>{activeJobsite.id} • เปลี่ยนไซต์</small>
          </button>
          <button className="cmms-back-to-sites" type="button" onClick={returnToJobsiteSelection}>
            <Icon name="logout" size={18} /><span>กลับสู่หน้าเลือกไซต์</span>
          </button>
        </div>
      </aside>
      {sidebarOpen && <button className="cmms-mobile-overlay" aria-label="ปิดเมนู" type="button" onClick={() => setSidebarOpen(false)} />}

      <div className="cmms-main">
        <header className="cmms-topbar">
          <div className="cmms-topbar-title">
            <button className="cmms-mobile-menu" type="button" onClick={() => setSidebarOpen(true)} aria-label="เปิดเมนู">
              <Icon name="menu" size={21} />
            </button>
            <div><h1>{currentPage.title}</h1><p>{currentPage.subtitle}</p></div>
          </div>
          <div className="cmms-topbar-actions">
            <label className="cmms-global-search">
              <Icon name="search" size={18} />
              <input
                aria-label="ค้นหาในระบบ"
                placeholder={activePage === "iot" ? "ค้นหาไซต์, Device, Alarm..." : "ค้นหาใบงาน, Asset, ไซต์..."}
                value={globalSearch}
                onChange={(event) => setGlobalSearch(event.target.value)}
              />
              <kbd>⌘ K</kbd>
            </label>
            {canOperate && (
              <WorkNotifications key={reportScope} actorId={currentUser.id} role={currentUser.role} siteId={activeJobsite.id} online={onlineMode} verified={!onlineMode || !(operationsRemoteLoading || operationsReadError || liveAccessDenied || alarmLive.blocked || !remoteOperationsBaseline.current)} orders={scopedWorkOrders} onSelect={openOrder} />
            )}
            {allowedPages.includes("alerts") && (
              <button
                type="button"
                className="cmms-topbar-alarm"
                aria-label={unacknowledgedAlarms ? `Alarm ยังไม่รับทราบ ${unacknowledgedAlarms} รายการ` : "Alarm"}
                aria-current={activePage === "alerts" ? "page" : undefined}
                title="Alarm"
                onClick={() => navigate("alerts")}
              >
                <Icon name="warning" size={19} />
                <span className="cmms-topbar-alarm-label">Alarm</span>
                {unacknowledgedAlarms > 0 && <span className="cmms-topbar-alarm-count" aria-hidden="true">
                  {unacknowledgedAlarms > 99 ? "99+" : unacknowledgedAlarms}
                </span>}
              </button>
            )}
            <div className="cmms-user-menu-wrap" ref={profileMenuRef}>
              <button
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
                aria-label="เปิดเมนูผู้ใช้งาน"
                className={`cmms-profile ${profileMenuOpen ? "open" : ""}`}
                type="button"
                onClick={() => setProfileMenuOpen((current) => !current)}
              >
                <span>{currentUser.initials}</span>
                <p><strong>{currentUser.displayName}</strong><small>{roleLabels[currentUser.role]}</small></p>
                <Icon name="arrow" size={14} />
              </button>
              {profileMenuOpen && (
                <div className="cmms-user-menu" role="menu">
                  <div className="cmms-user-menu-summary">
                    <span>{currentUser.initials}</span>
                    <p><strong>{currentUser.displayName}</strong><small>{currentUser.username} • {currentUser.title}</small></p>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setProfileModalOpen(true);
                    }}
                  >
                    <Icon name="user" size={18} />
                    <span><strong>ข้อมูลผู้ใช้งาน</strong><small>ดูชื่อ บทบาท และสิทธิ์</small></span>
                  </button>
                  <button className="danger" type="button" role="menuitem" onClick={logout}>
                    <Icon name="logout" size={18} />
                    <span><strong>ออกจากระบบ</strong><small>กลับไปยังหน้าเข้าสู่ระบบ</small></span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="cmms-mobile-page-title">
          <h1>{currentPage.title}</h1>
          <p>{currentPage.subtitle}</p>
        </div>

        {onlineMode && (
          <div className="cmms-demo-note">
            <span>ระบบออนไลน์</span>
            {maintenanceRemoteLoading || operationsRemoteLoading ? "กำลังโหลดข้อมูล" : "Supabase"}
          </div>
        )}

        <div className="cmms-content">
          {activeGroup && <nav className="cmms-section-nav" aria-label={activeGroup.label}>
            {activeGroup.sections.filter((item) => allowedPages.includes(item.id)).map((item) => <button key={item.id} type="button"
              aria-current={activePage === item.id ? "page" : undefined} onClick={() => {
                if (activePage !== item.id) navigate(item.id);
              }}>
              {item.label}
            </button>)}
          </nav>}
          {maintenanceLive.enabled && ["dashboard","pm","service-reports","repair-requests","reports","assets"].includes(activePage) && <aside className="wo-update-status" role={maintenanceLive.error?"alert":"status"}>
            <p>{maintenanceLive.blocked ? maintenanceLive.error ? "ตรวจข้อมูลงานล่าสุดไม่สำเร็จ เก็บร่างเดิมไว้ หยุดแก้ไขและส่งออกจนกว่าจะยืนยันข้อมูลได้" : "กำลังตรวจข้อมูลงานและสิทธิ์ไซต์ล่าสุด ยังไม่เปิดให้บันทึกหรือส่งออก" : maintenanceLive.connection==="connected" ? "ติดตามการเปลี่ยนแปลง PM รายงาน และใบแจ้งซ่อม • ตรวจซ้ำทุก 30 วินาที" : "การเชื่อมต่ออัปเดตงานยังไม่พร้อม • ใช้ข้อมูลที่ยืนยันล่าสุดและตรวจซ้ำทุก 30 วินาที"}</p>
            {maintenanceLive.error && <button type="button" className="cmms-secondary-button" onClick={maintenanceLive.retry}>โหลดข้อมูลงานล่าสุดอีกครั้ง</button>}
          </aside>}
          {alarmLive.enabled && ["dashboard","alerts"].includes(activePage) && <aside className="wo-update-status" role={alarmLive.error?"alert":"status"}>
            <p>{alarmLive.blocked ? alarmLive.error ? "ตรวจ Alarm ล่าสุดไม่สำเร็จ ยังไม่เปิดรับทราบ กรุณาลองโหลดอีกครั้ง" : "กำลังตรวจ Alarm และสิทธิ์ไซต์ล่าสุด" : alarmLive.connection==="connected" ? "ติดตามการเปลี่ยนแปลง Alarm • ตรวจซ้ำทุก 30 วินาที" : "การเชื่อมต่อ Alarm ยังไม่พร้อม • ตรวจซ้ำทุก 30 วินาที"}</p>
            {alarmLive.error && <button type="button" className="cmms-secondary-button" onClick={alarmLive.retry}>โหลด Alarm ล่าสุดอีกครั้ง</button>}
          </aside>}
          {onlineMode && (operationsRemoteLoading || operationsReadError) && ["dashboard","work-orders"].includes(activePage) && <aside className="maint-form-error" role={operationsRemoteLoading?"status":"alert"}><p>{operationsRemoteLoading?"กำลังโหลดใบงานและ Alarm ยังไม่แสดงยอดหรือเปิดให้แก้ไข":"โหลดใบงานหรือ Alarm ไม่สำเร็จ ยังยืนยันข้อมูลใหม่ไม่ได้ ไม่ใช้ยอดศูนย์หรือข้อมูล Demo แทน"}</p><button type="button" className="cmms-secondary-button" disabled={operationsRemoteLoading} onClick={()=>setAlarmLoadAttempt(v=>v+1)}>โหลดใบงานและ Alarm อีกครั้ง</button></aside>}
          {unidentifiedOperations > 0 && <p role="alert">มีใบงานหรือ Alarm {unidentifiedOperations} รายการที่ยังยืนยันรหัสไซต์ไม่ได้ จึงไม่แสดงในไซต์นี้ กรุณาตรวจข้อมูลเดิม ชื่อไซต์ที่ซ้ำกันจะไม่ถูกเลือกให้อัตโนมัติ</p>}
          {onlineMode && (maintenanceRemoteLoading || reportCommandsReady === null) && ["dashboard", "pm", "service-reports", "repair-requests", "reports"].includes(activePage) && <aside className="maint-form-error" role={maintenanceRemoteLoading ? "status" : "alert"}><p>{maintenanceRemoteLoading ? "กำลังโหลดข้อมูลงานออนไลน์ ยังไม่แสดงยอดหรือเปิดให้แก้ไขและส่งออก" : "โหลดข้อมูลงานหรือตรวจระบบบันทึกรายงานไม่สำเร็จ ยังยืนยันยอดไม่ได้ จึงหยุดการแก้ไขและส่งออก ไม่ใช้ข้อมูล Demo แทน"}</p><button type="button" className="maint-button secondary" disabled={maintenanceRemoteLoading} onClick={() => setMaintenanceLoadAttempt(value => value + 1)}>ตรวจระบบบันทึกรายงานอีกครั้ง</button></aside>}
          {activePage === "dashboard" && !(onlineMode && (maintenanceRemoteLoading || reportCommandsReady === null || operationsRemoteLoading || operationsReadError || maintenanceLive.blocked || alarmLive.blocked)) && (
            <DashboardPage
              alerts={scopedAlerts}
              orders={scopedWorkOrders}
              schedule={scopedSchedule}
              siteAssets={scopedAssets}
              pmCompliance={onlineMode ? null : activeJobsite.pmCompliance}
              maintenanceState={maintenanceState}
              jobsiteId={activeJobsite.id}
              managerOnline={onlineMode}
              managerUat={onlineMode && import.meta.env.VITE_SUPABASE_URL === "https://ddpoeszoedbtibgtqxmu.supabase.co"}
              managerDemoSite={currentUser.role === "admin" ? activeJobsite.name : undefined}
              canOperate={canOperate}
              onCreate={() => setCreateOpen(true)}
              onNavigate={navigate}
              onSelectOrder={openOrder}
            />
          )}
          {activePage === "work-orders" && !(onlineMode && (operationsRemoteLoading || operationsReadError)) && (
            <>
              {currentUser.role === "engineer" && !(onlineMode && (alarmLive.blocked || liveAccessDenied || !remoteOperationsBaseline.current)) && <TechnicianTasks key={reportScope} orders={scopedWorkOrders} userId={currentUser.id} siteId={activeJobsite.id} onSelect={openOrder} />}
              {onlineMode && commandsReady && <p className="wo-update-status" role="status">{orderUpdateConnection === "connecting" ? "กำลังเชื่อมต่อการติดตามใบงาน…" : orderUpdateConnection === "connected" ? "ติดตามการเปลี่ยนแปลงใบงาน • ตรวจซ้ำทุก 30 วินาที" : "การอัปเดตอัตโนมัติขัดข้อง • จะตรวจข้อมูลใหม่ทุก 30 วินาที"}</p>}
              <WorkOrdersPage key={`${currentUser.id}:${currentUser.role}:${activeJobsite.id}`} reportActor={{ userId: currentUser.id, role: currentUser.role }} materialVerified={!onlineMode || (commandsReady === true && !liveAccessDenied && !alarmLive.blocked)} reportSite={activeJobsite} reportScope={`${currentUser.id}:${currentUser.role}:${activeJobsite.id}`} reportMode={onlineMode ? "online" : "demo"} orders={scopedWorkOrders} canOperate={currentUser.role === "admin"} onSelect={openOrder} onCreate={() => setCreateOpen(true)} />
            </>
          )}
          {import.meta.env.DEV && LocalCleanRoomDemo && cleanRoomAvailable && activePage === "pm" && (
              <Suspense fallback={<p>กำลังเปิดแบบตรวจ Clean Room</p>}>
                <LocalCleanRoomDemo key={currentUser.id} technician={currentUser.displayName} technicianId={currentUser.id} />
              </Suspense>
            )}
          {activePage === "pm" && onlineMode && currentUser.role === "admin" && (
            <ContractReviewerManager key={`reviewers:${reportScope}`} site={activeJobsite.id} siteName={activeJobsite.name} />
          )}
          {activePage === "pm" && (
            <ContractWorkspace key={`contracts:${reportScope}`} site={activeJobsite.id} assets={scopedAssets} online={onlineMode}
              canEdit={currentUser.role === "admin"} assertScope={() => {
                if (reportScopeRef.current !== reportScope || livePermissions.current.denied) throw new Error("สิทธิ์ไซต์เปลี่ยนไป");
              }}
              onPendingChange={pending => { contractPending.current = pending; }} />
          )}
          {activePage === "pm" && !(onlineMode && (maintenanceRemoteLoading || reportCommandsReady === null)) && (
            <fieldset className="cmms-live-fieldset" disabled={maintenanceLive.blocked}>
            <MaintenancePlansPage
              liveRead={{blocked:maintenanceLive.blocked,error:!!maintenanceLive.error,retry:maintenanceLive.retry}}
              activeJobsite={activeJobsite}
              currentUser={currentUser}
              assets={scopedAssets}
              state={maintenanceState}
              setState={setMaintenanceState}
              onToast={setToast}
              planCommands={onlineMode && planCommandsReady ? { repository: planRepository, refresh: refreshPlan, assertCurrent: assertReportScope, onPendingChange: active => { reportPending.current = active; } } : undefined}
            />
            </fieldset>
          )}
          {activePage === "service-reports" && !(onlineMode && (maintenanceRemoteLoading || reportCommandsReady === null)) && (
            <fieldset className="cmms-live-fieldset" disabled={maintenanceLive.blocked}>
            <ServiceReportsPage
              key={`service-reports:${reportScope}`}
              initialReportId={contractReportSource?.scope === reportScope ? contractReportSource.id : undefined}
              onReturnToContractReport={contractReportSource?.scope === reportScope ? () => navigate("reports") : undefined}
              demoContractEvidence={!onlineMode}
              liveRead={{blocked:maintenanceLive.blocked,error:!!maintenanceLive.error,retry:maintenanceLive.retry}}
              activeJobsite={activeJobsite}
              currentUser={currentUser}
              assets={scopedAssets}
              state={maintenanceState}
              setState={setMaintenanceState}
              onToast={setToast}
              reportWritesLocked={onlineMode && (reportCommandsReady === null || maintenanceRemoteLoading)}
              reportReadinessLoading={maintenanceRemoteLoading}
              onRetryReportReadiness={() => setMaintenanceLoadAttempt(value => value + 1)}
              reportCommands={onlineMode && reportCommandsReady ? { repository: reportRepository, refresh: refreshReport, onPendingChange: active => { reportPending.current = active; }, assertCurrent: assertReportScope, isPending: () => reportPending.current } : undefined}
              onReportApproved={(report) => {
                if (commandsReady || reportCommandsReady) return; // Report approval counts Actual; work order acceptance is a separate explicit command.
                if (!report.workOrderId) return;
                setWorkOrders((current) => current.map((order) => order.id === report.workOrderId ? { ...order, status: "เสร็จสิ้น", progress: 100 } : order));
              }}
            />
            </fieldset>
          )}
          {activePage === "repair-requests" && !(onlineMode && (maintenanceRemoteLoading || reportCommandsReady === null)) && (
            <fieldset className="cmms-live-fieldset" disabled={maintenanceLive.blocked}>
            <div className="cmms-repair-requests-page">
              <RepairRequestsPage
                liveRead={{blocked:maintenanceLive.blocked,error:!!maintenanceLive.error,retry:maintenanceLive.retry}}
                activeJobsite={activeJobsite}
                currentUser={currentUser}
                assets={scopedAssets}
                state={maintenanceState}
                setState={setMaintenanceState}
                onToast={setToast}
                linkedRepairsLocked={onlineMode && reportCommandsReady === true && !repairCommandsReady}
                repairCommands={onlineMode && repairCommandsReady ? { repository: repairRepository, refresh: refreshRepair, assertCurrent: assertReportScope, onPendingChange: active => { reportPending.current = active; } } : undefined}
              />
            </div>
            </fieldset>
          )}
          {activePage === "assets" && <AssetsPage initialAssetId={initialAssetId} key={reportScope} siteAssets={scopedAssets} workOrders={scopedWorkOrders} maintenance={maintenanceState} loading={maintenanceRemoteLoading || operationsRemoteLoading} historyError={onlineMode && (maintenanceLive.blocked || operationsReadError || !remoteMaintenanceBaseline.current || !remoteOperationsBaseline.current)} onSelectOrder={openOrder} reportSite={activeJobsite} reportScope={reportScope} reportMode={onlineMode ? "online" : "demo"} registerVerified={!onlineMode || !(maintenanceLive.blocked || alarmLive.blocked || liveAccessDenied)} />}
          {activePage === "sites" && currentUser.role === "admin" && <SitesPage sites={allowedJobsites} />}
          {activePage === "alerts" && <>
            {onlineMode && (operationsRemoteLoading || alarmReady===null || commandsReady===null || operationsReadError) && <aside role={operationsRemoteLoading?"status":"alert"} className="maint-form-error"><p>{operationsRemoteLoading?"กำลังตรวจระบบ Alarm ยังไม่เปิดรับทราบ":"โหลดหรือตรวจระบบ Alarm ไม่สำเร็จ ยังไม่ยืนยันข้อมูลใหม่"}</p><button type="button" className="cmms-secondary-button" disabled={operationsRemoteLoading} onClick={()=>setAlarmLoadAttempt(v=>v+1)}>ตรวจระบบ Alarm อีกครั้ง</button></aside>}
            {alarmBusy && <p role="status">กำลังบันทึกและตรวจการรับทราบจากเซิร์ฟเวอร์…</p>}
            {alarmLocked && <p role="status">เก็บคำขอรับทราบเดิมไว้ กรุณาอย่าเปลี่ยนหน้า บัญชี หรือไซต์จนตรวจผลได้</p>}
            {alarmError && <div role="alert" className="maint-form-error"><p>{alarmError}</p>{alarmLocked && <button className="cmms-secondary-button" disabled={alarmBusy} onClick={()=>void runAlarmAcknowledgement()}>ลองคำขอรับทราบเดิมอีกครั้ง</button>}</div>}
            {(!onlineMode || remoteOperationsBaseline.current) && (
            <AlertsPage
              alerts={scopedAlerts}
              canOperate={canOperate}
              locked={alarmLocked || (onlineMode && (alarmLive.blocked || alarmReady===null || commandsReady===null || operationsRemoteLoading || operationsReadError))}
              onAcknowledge={acknowledgeAlarm}
              onCreateOrder={openOrderFromAlert}
            />
            )}</>}
          {activePage === "guide" && <Suspense fallback={<p role="status">กำลังเปิดคู่มือ…</p>}><UserGuide key={reportScope} role={currentUser.role} sessionKey={reportScope} onNavigate={navigate} /></Suspense>}
          {activePage === "reports" && (!onlineMode || (!maintenanceRemoteLoading && !maintenanceLive.blocked && reportCommandsReady !== null && remoteMaintenanceBaseline.current)) && (
            <DemoContractReport key={`contract-report:${reportScope}`} site={activeJobsite.id} siteName={activeJobsite.name}
              canIssue={currentUser.role === "admin"} online={onlineMode} reports={maintenanceState.serviceReports}
              repairs={maintenanceState.repairRequests} onOpenReport={id=>navigate("service-reports",id)} />
          )}
          {activePage === "reports" && !(onlineMode && (maintenanceRemoteLoading || reportCommandsReady === null || maintenanceLive.blocked)) && <><PerformanceReportsPage key={reportScope} activeJobsite={activeJobsite} state={maintenanceState} mode={onlineMode ? "online" : "demo"} scopeKey={reportScope} /><SiteHistoryReport key={`history:${reportScope}`} orders={scopedWorkOrders} maintenance={maintenanceState} siteId={activeJobsite.id} siteName={activeJobsite.name} scopeKey={reportScope} mode={onlineMode ? "online" : "demo"} verified={!onlineMode || !(operationsRemoteLoading || operationsReadError || liveAccessDenied || alarmLive.blocked || !remoteMaintenanceBaseline.current || !remoteOperationsBaseline.current)} /></>}
          {activePage === "iot" && <IoTMonitor jobsiteId={activeJobsite.id} searchTerm={globalSearch} onNotify={setToast} />}
          {activePage === "admin" && onlineMode && currentUser.role === "admin" && (
            <SiteAuditBackup key={`audit-backup:${reportScope}`} site={activeJobsite.id} siteName={activeJobsite.name} />
          )}
          {activePage === "admin" && currentUser.role === "admin" && (
            <AdminWorkspace
              currentUser={currentUser}
              state={masterData}
              setState={onMasterDataChange}
              onToast={setToast}
              onlineMode={onlineMode}
            />
          )}
        </div>
      </div>

      {createOpen && currentUser.role === "admin" && scopedAssets.length > 0 && (
        <CreateWorkOrderModal
          siteAssets={scopedAssets}
          onClose={() => {
            setCreateOpen(false);
            setPresetAlert(null);
          }}
          onSubmit={createOrder}
          presetAlert={presetAlert}
        />
      )}
      {selectedOrder && (
        <WorkOrderDrawer
          order={selectedOrder}
          siteAssets={scopedAssets}
          canOperate={canOperate && commandsReady !== null}
          unavailable={onlineMode && (operationsRemoteLoading || operationsReadError)}
          onClose={() => setSelectedOrder(null)}
          onUpdateStatus={updateOrderStatus}
          user={currentUser} assignees={orderAssignees} commands={commandsReady === true}
          onExecute={executeOrderCommand} onRefresh={refreshOrders} onMaterial={executeMaterialCommand}
        />
      )}
      {profileModalOpen && (
        <UserProfileModal
          user={currentUser}
          activeJobsite={activeJobsite}
          allowedJobsiteCount={allowedJobsites.length}
          onClose={() => setProfileModalOpen(false)}
          onLogout={logout}
        />
      )}
      {toast && <div className="cmms-toast"><Icon name="check" size={18} />{toast}</div>}
    </main>
  );
}
