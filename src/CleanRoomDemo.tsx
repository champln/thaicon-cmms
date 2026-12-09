import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { demoScope, measurements, newInspection, results, validateInspection, type DemoScope, type Inspection, type InspectionPhoto, type Reading } from "./clean-room-demo";
import { createInspectionStore, InspectionConflict, type InspectionSummary } from "./clean-room-demo-store";
import { preparePhotos } from "./clean-room-demo-photo";
import "./clean-room-demo.css";

const dateLabel = (date: string) => new Intl.DateTimeFormat("th-TH", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok",
}).format(new Date(date));

function Photo({ photo, index, onRemove }: { photo: InspectionPhoto; index: number; onRemove?: () => void }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(photo.blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [photo.blob]);
  return <figure>{url && <img src={url} alt={`รูปหลักฐาน ${index + 1}`} />}
    {onRemove && <button type="button" onClick={onRemove}>ลบรูป {index + 1}</button>}
  </figure>;
}

export default function LocalCleanRoomDemo({ technicianId, technician }: { technicianId: string; technician: string }) {
  const scope = useMemo(() => demoScope("SITE-001", technicianId, "engineer", true), [technicianId]);
  return scope && <CleanRoomDemo scope={scope} technician={technician} />;
}

function CleanRoomDemo({ scope, technician }: { scope: DemoScope; technician: string }) {
  const store = useMemo(() => createInspectionStore(scope), [scope]);
  const [records, setRecords] = useState<InspectionSummary[]>([]);
  const [record, setRecord] = useState<Inspection>();
  const [review, setReview] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState(false);
  const [conflicted, setConflicted] = useState(false);
  const [busy, setBusy] = useState(true);
  const pending = useRef(false);
  const mounted = useRef(false);
  const summary = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    mounted.current = true;
    let current = true;
    store.listInspections().then(rows => { if (current) setRecords(rows); }).catch(() => {
      if (current) { setMessage("เปิดประวัติไม่ได้"); setFailure(true); }
    }).finally(() => { if (current) setBusy(false); });
    return () => { mounted.current = false; current = false; };
  }, [store]);
  useEffect(() => { if (review) summary.current?.focus(); }, [review]);

  const report = (text: string, error = false) => { setMessage(text); setFailure(error); };
  async function perform(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    report("");
    try { await action(); }
    catch (error) {
      if (mounted.current) {
        if (error instanceof InspectionConflict) setConflicted(true);
        report(error instanceof DOMException ? "บันทึกหรือเปิดข้อมูลไม่ได้ ข้อมูลที่กรอกยังอยู่" : error instanceof Error ? error.message : "ดำเนินการไม่สำเร็จ", true);
      }
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function open(next: Inspection) {
    setRecord(next);
    setReview(false);
    setErrors([]);
    setConflicted(false);
    report("");
  }
  function updateHistory({ id, status, measuredAt }: InspectionSummary) {
    setRecords(rows => [{ id, status, measuredAt }, ...rows.filter(row => row.id !== id)]
      .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt)));
  }
  function openStored(id: string, prompt: string) {
    if (record?.status === "draft" && !window.confirm(prompt)) return;
    void perform(async () => {
      const latest = await store.getInspection(id);
      if (!mounted.current) return;
      open(latest);
      updateHistory(latest);
      report("เปิดใบตรวจล่าสุดแล้ว");
    });
  }
  function change(index: number, update: Partial<Reading>) {
    setRecord(current => current && { ...current, readings: current.readings.map((row, i) => i === index ? { ...row, ...update } : row) });
    setErrors(current => current.map((error, i) => i === index ? "" : error));
  }
  function addPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!record || !files.length) return;
    void perform(async () => {
      const photos = await preparePhotos(record.photos.length, files);
      if (mounted.current) setRecord({ ...record, photos: [...record.photos, ...photos] });
    });
  }
  function save(confirm: boolean) {
    if (!record) return;
    const issues = validateInspection(record, scope, confirm);
    setErrors(issues);
    if (issues.some(Boolean)) { report("ตรวจข้อมูลในแบบฟอร์มก่อนบันทึก", true); setReview(false); return; }
    void perform(async () => {
      const next = await store.saveInspection({ ...record, status: confirm ? "confirmed" : "draft" });
      if (!mounted.current) return;
      setRecord(next);
      setReview(false);
      setConflicted(false);
      updateHistory(next);
      report(confirm ? "ยืนยันผลตรวจแล้ว" : "บันทึกร่างแล้ว");
    });
  }

  const readOnly = record?.status === "confirmed";
  const completed = record ? validateInspection(record, scope, true).filter(error => !error).length : 0;
  return <section className="clean-room-demo" aria-label="แบบตรวจ PM Clean Room">
    <h2>แบบตรวจ PM Clean Room</h2>
    <p>ห้องผ่าตัด OR 2 · {scope.assetId}</p>
    <p className="clean-room-demo-notice">ข้อมูลสมมติ · รอยืนยันเกณฑ์จากลูกค้า · ใช้รูปจำลองเท่านั้น</p>
    <div className="clean-room-demo-actions">
      <button type="button" disabled={busy} onClick={() => {
        if (record?.status === "draft" && !window.confirm("เปิดใบใหม่ใช่ไหม ข้อมูลที่ยังไม่ได้บันทึกจะหาย")) return;
        open(newInspection(scope));
      }}>เริ่มตรวจ Clean Room</button>
      {!!records.length && <button type="button" disabled={busy} onClick={() => {
        if (window.confirm("ล้างร่าง ผลตรวจ และรูปทดลองของบัญชีนี้ในห้อง OR 2 หรือไม่")) void perform(async () => {
          await store.clearInspections();
          if (mounted.current) {
            setRecords([]); setRecord(undefined); setReview(false); setConflicted(false);
            report("ล้างข้อมูลทดลองแล้ว");
          }
        });
      }}>ล้างข้อมูลทดลอง</button>}
    </div>
    {message && <p role={failure ? "alert" : "status"}>{message}</p>}
    {conflicted && record && <button type="button" disabled={busy} onClick={() => openStored(
      record.id, "เปิดใบตรวจล่าสุดจากอีกแท็บหรือไม่ ค่าที่กรอกและยังไม่ได้บันทึกในแท็บนี้จะถูกแทนที่",
    )}>เปิดใบตรวจล่าสุด</button>}
    {record && <>
      <p>{technician} · {dateLabel(record.measuredAt)} น. · ครบ {completed}/{measurements.length} ข้อ</p>
      {(readOnly || review) ? <>
        <h3 ref={summary} tabIndex={-1}>{readOnly ? "ผลตรวจที่ยืนยันแล้ว" : "ตรวจทานก่อนยืนยัน"}</h3>
        <dl>{record.readings.map((row, i) => <div key={row.key}><dt>{measurements[i].label}</dt>
          <dd>{row.value ? `${row.value} ${row.unit} · ` : ""}{row.result && results[row.result]}{row.note && <p>{row.note}</p>}</dd>
        </div>)}</dl>
      </> : <fieldset disabled={busy} className="clean-room-demo-fields">
        <legend>ผลตรวจรายข้อ</legend>
        {record.readings.map((row, i) => <fieldset className="clean-room-reading" key={row.key}>
          <legend>{measurements[i].label} ({row.unit})</legend>
          <label>ค่าที่วัด<input inputMode="decimal" maxLength={16} value={row.value} disabled={row.result === "unavailable"}
            aria-invalid={Boolean(errors[i])} aria-describedby={errors[i] ? `clean-room-error-${i}` : undefined}
            onChange={event => change(i, { value: event.target.value })} /></label>
          <label>ผลตรวจ<select value={row.result} onChange={event => {
            const result = event.target.value as Reading["result"];
            change(i, result === "unavailable" ? { result, value: "" } : { result });
          }}><option value="">เลือกผล</option>{Object.entries(results).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label>{row.result === "problem" || row.result === "unavailable" ? "เหตุผล (จำเป็น)" : "หมายเหตุ"}
            <textarea rows={2} maxLength={1000} value={row.note} onChange={event => change(i, { note: event.target.value })} /></label>
          {errors[i] && <p role="alert" id={`clean-room-error-${i}`}>{errors[i]}</p>}
        </fieldset>)}
        <label>เลือกรูปจำลอง<input type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={addPhotos} /></label>
        <label>ถ่ายรูปจำลอง<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={addPhotos} /></label>
        <small>แนบได้ 4 รูป รูปละไม่เกิน 2 MB</small>
      </fieldset>}
      <div className="clean-room-demo-photos">{record.photos.map((photo, index) => <Photo key={photo.id} photo={photo} index={index}
        onRemove={readOnly || review || busy ? undefined : () => setRecord({ ...record, photos: record.photos.filter(p => p.id !== photo.id) })} />)}</div>
      {!readOnly && <div className="clean-room-demo-actions">
        {review ? <>
          <button type="button" disabled={busy} onClick={() => setReview(false)}>กลับไปแก้ไข</button>
          <button type="button" className="primary" disabled={busy} onClick={() => save(true)}>ยืนยันผลตรวจ</button>
        </> : <>
          <button type="button" disabled={busy} onClick={() => save(false)}>บันทึกร่าง</button>
          <button type="button" className="primary" disabled={busy} onClick={() => {
            const issues = validateInspection(record, scope, true);
            setErrors(issues);
            if (issues.some(Boolean)) report("กรอกผลตรวจให้ครบก่อนตรวจทาน", true);
            else { report(""); setReview(true); }
          }}>ตรวจทานผล</button>
        </>}
      </div>}
    </>}
    {!!records.length && <div><h3>ประวัติการตรวจ</h3><ul>{records.map(row => <li key={row.id}>
      <button type="button" disabled={busy} onClick={() => openStored(
        row.id, "เปิดรายการที่บันทึกไว้ใช่ไหม ข้อมูลที่ยังไม่ได้บันทึกจะหาย",
      )}>{row.status === "draft" ? "เปิดร่าง" : "ดูผลตรวจ"} · {dateLabel(row.measuredAt)} น.</button>
    </li>)}</ul></div>}
  </section>;
}
