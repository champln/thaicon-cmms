import { useRef, useState } from "react";
import { roleLabels, type UserRole } from "./access";
import { filterGuideTopics, walkthroughFor, type GuideDestination, type GuideTopic } from "./user-guide";
import "./user-guide.css";

const destinationLabels: Record<GuideDestination, string> = {
  dashboard: "ภาพรวม", "work-orders": "ใบงาน", pm: "แผน PM",
  "service-reports": "Service Report", "repair-requests": "ใบแจ้งซ่อม", assets: "ทะเบียนเครื่องจักร",
  sites: "ไซต์ลูกค้า", alerts: "Alarm", reports: "รายงาน", iot: "IoT Monitor", admin: "จัดการไซต์",
};

const faq = [
  ["ไม่เห็นไซต์ที่ต้องใช้", "ตรวจบัญชีและโหมดที่ใช้งาน หากเป็นบัญชีออนไลน์ ให้ผู้ดูแลตรวจสิทธิ์ไซต์ของคุณ"],
  ["สร้าง Service Report ไม่ได้", "ตรวจว่าบัญชีเป็น Admin หรือ Engineer และไซต์มีเครื่องจักรกับแผนที่ยังเปิดอยู่"],
  ["แนบรูปหรือส่งอนุมัติไม่ได้", "ตรวจขนาดและจำนวนรูปตามที่ฟอร์มระบุ รวมถึงรูปขั้นต่ำก่อนส่งอนุมัติ"],
  ["Actual ยังไม่เพิ่ม", "ตรวจว่ารายงานอนุมัติแล้ว และตัวกรองไซต์ ปี แผน และรอบตรงกับรายงาน"],
  ["บันทึกแล้วไม่พบข้อมูล", "ตรวจไซต์และข้อความหลังบันทึก เก็บรหัสรายการกับข้อความผิดพลาดไว้ก่อนลองใหม่"],
  ["แจ้งปัญหากับผู้ดูแล", "ส่งชื่อเมนู ไซต์ รหัสรายการ และขั้นตอนที่พบปัญหา ปิดบังข้อมูลส่วนตัวและรหัสผ่านในภาพ"],
];

function TopicContent({ topic, onNavigate }: { topic: GuideTopic; onNavigate?: (page: GuideDestination) => void }) {
  const destination = topic.destination;
  return <div className="walk-topic">
    <ol>{topic.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
    <p className="walk-result"><strong>ผลที่ควรเห็น</strong> {topic.expected}</p>
    {topic.warning && <details className="walk-note"><summary>ข้อควรทราบ</summary><p>{topic.warning}</p></details>}
    {destination && onNavigate && <button type="button" className="walk-link" onClick={() => onNavigate(destination)}>
      เปิดเมนู{destinationLabels[destination]} <span aria-hidden="true">↗</span>
    </button>}
  </div>;
}

function ReportExample() {
  const [status, setStatus] = useState<"draft" | "submitted" | "approved" | "rejected">("draft");
  const names = { draft: "ฉบับร่าง", submitted: "รออนุมัติ", approved: "อนุมัติแล้ว", rejected: "ส่งกลับแก้ไข" };
  return <details className="walk-panel walk-help">
    <summary>ลองส่งและอนุมัติ Service Report</summary>
    <div className="walk-help-body">
      <p>ตัวอย่างข้อมูลจำลอง 5 ครั้ง ยอด Actual จะเพิ่มเมื่ออนุมัติ</p>
      <p className="walk-result" role="status"><strong>{names[status]}</strong> · Actual {status === "approved" ? 5 : 0} ครั้ง</p>
      <div className="walk-actions">
        <button type="button" disabled={status !== "draft" && status !== "rejected"} onClick={() => setStatus("submitted")}>ส่งอนุมัติ</button>
        <button type="button" disabled={status !== "submitted"} onClick={() => setStatus("approved")}>อนุมัติ</button>
        <button type="button" disabled={status !== "submitted"} onClick={() => setStatus("rejected")}>ส่งกลับ</button>
        <button type="button" onClick={() => setStatus("draft")}>เริ่มใหม่</button>
      </div>
    </div>
  </details>;
}

export default function UserGuide({ role, sessionKey, onNavigate }: {
  role: UserRole; sessionKey: string; onNavigate: (page: GuideDestination) => void;
}) {
  const chapters = walkthroughFor(role);
  const storageKey = `thaicon-guide-v1:${sessionKey}`;
  const [position, setPosition] = useState(() => {
    try {
      const saved = Number(sessionStorage.getItem(storageKey) ?? "0");
      return Number.isInteger(saved) && saved >= 0 && saved <= chapters.length ? saved : 0;
    } catch { return 0; }
  });
  const [view, setView] = useState<"tour" | "topics">("tour");
  const [query, setQuery] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const focusAfterRender = () => requestAnimationFrame(() => heading.current?.focus());
  const selectStep = (next: number) => {
    setPosition(next);
    try { sessionStorage.setItem(storageKey, String(next)); } catch { /* The tour remains usable in memory. */ }
    focusAfterRender();
  };
  const show = (next: "tour" | "topics") => {
    setView(next);
    focusAfterRender();
  };
  const active = chapters[position];
  const topics = filterGuideTopics(role, query);

  return <section className="user-guide" aria-label="คู่มือการใช้งาน ThaiCon CMMS">
    <header className="walk-intro walk-screen">
      <div><p>คู่มือสำหรับ{roleLabels[role]}</p><h2>เริ่มใช้งาน ThaiCon CMMS</h2>
        <p>ทำตามขั้นตอนตามบทบาท หรือเลือกหัวข้อที่ต้องการ</p></div>
      <button type="button" onClick={() => window.print()}>พิมพ์คู่มือ / บันทึก PDF</button>
    </header>

    <div className="walk-switch walk-screen" role="group" aria-label="รูปแบบคู่มือ">
      <button type="button" aria-pressed={view === "tour"} onClick={() => show("tour")}>แนะนำทีละขั้น</button>
      <button type="button" aria-pressed={view === "topics"} onClick={() => show("topics")}>ค้นหาหัวข้อ</button>
    </div>

    {view === "tour" ? <div className="walk-layout walk-screen">
      <article className="walk-panel walk-step">
        <div className="walk-progress">
          <span>{active ? `ขั้นที่ ${position + 1} จาก ${chapters.length}` : `ครบ ${chapters.length} ขั้นแล้ว`}</span>
          <progress aria-label="ความคืบหน้าคู่มือ" value={Math.min(position + 1, chapters.length)} max={chapters.length} />
        </div>
        <h3 ref={heading} tabIndex={-1}>{active?.title ?? "จบการแนะนำแล้ว"}</h3>
        {active ? <>
          <p className="walk-summary">{active.summary}</p>
          <TopicContent key={active.id} topic={active} onNavigate={onNavigate} />
          <div className="walk-step-footer">
            <button type="button" onClick={() => show("topics")}>ข้ามไปดูหัวข้อ</button>
            <div className="walk-actions">
              <button type="button" disabled={position === 0} onClick={() => selectStep(position - 1)}>ย้อนกลับ</button>
              <button type="button" className="walk-primary" onClick={() => selectStep(position + 1)}>
                {position + 1 === chapters.length ? "จบการแนะนำ" : "ถัดไป"} <span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        </> : <div className="walk-actions walk-finished">
          <button type="button" onClick={() => selectStep(0)}>เริ่มดูใหม่</button>
          <button type="button" className="walk-primary" onClick={() => show("topics")}>ดูหัวข้อทั้งหมด</button>
        </div>}
      </article>
      <nav className="walk-panel walk-index" aria-label="ขั้นตอนแนะนำ">
        <h3>เส้นทางของคุณ</h3>
        <ol>{chapters.map((chapter, index) => <li key={chapter.id}>
          <button type="button" aria-current={index === position ? "step" : undefined} onClick={() => selectStep(index)}>
            <span className="walk-index-number" aria-hidden="true">{index + 1}</span><span>{chapter.title}</span>
          </button>
        </li>)}</ol>
      </nav>
    </div> : <section className="walk-panel walk-library walk-screen" aria-label="หัวข้อคู่มือ">
      <h3 ref={heading} tabIndex={-1}>ค้นหาวิธีใช้งาน</h3>
      <div className="walk-search">
        <label>คำค้น<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="เช่น แนบรูป หรือ PDF" /></label>
        {query && <button type="button" onClick={() => setQuery("")}>ล้างคำค้น</button>}
      </div>
      <p role="status">{topics.length ? `${topics.length} หัวข้อ` : "ไม่พบหัวข้อ ลองใช้คำค้นสั้นลง"}</p>
      {topics.map(topic => <details className="walk-library-topic" key={topic.id}>
        <summary><strong>{topic.title}</strong><small>{topic.summary}</small></summary>
        <TopicContent topic={topic} onNavigate={onNavigate} />
      </details>)}
    </section>}

    <div className="walk-extras walk-screen">
      <ReportExample />
      <details className="walk-panel walk-help"><summary>ปัญหาที่พบบ่อย</summary>
        <div className="walk-help-body">{faq.map(([question, answer]) => <details className="walk-faq" key={question}>
          <summary>{question}</summary><p>{answer}</p>
        </details>)}</div>
      </details>
    </div>

    <div className="walk-print">
      <h2>คู่มือ ThaiCon CMMS สำหรับ{roleLabels[role]}</h2>
      {filterGuideTopics(role, "").map(topic => <section key={topic.id}>
        <h3>{topic.title}</h3><p>{topic.summary}</p>
        <ol>{topic.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
        <p>{topic.expected}</p>{topic.warning && <p>{topic.warning}</p>}
      </section>)}
    </div>
  </section>;
}
