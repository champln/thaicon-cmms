import { useEffect, useState } from "react";
import type { ServiceReport } from "./maintenance";
import { eligibleDemoContracts } from "./contract-demo-evidence";
import { loadOnlineContractReport } from "./contract-online-report";
import { readContractProgress } from "./contract-report-progress";
import { supabase } from "./supabase";

export default function ContractReportProgressLink({ site, report, disabled }: {
  site: string;
  report: ServiceReport;
  disabled: boolean;
}) {
  const [options, setOptions] = useState<{ id: string; name: string }[]>([]);
  const [contract, setContract] = useState("");
  const [kind, setKind] = useState<"major" | "minor">("major");
  const [linked, setLinked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!report.version || report.quantity !== 1 || !["submitted", "approved"].includes(report.status)) return;
    let active = true;
    async function load() {
      const data = await loadOnlineContractReport(site);
      if (!active || !data) return;
      const links = await readContractProgress(site, report.serviceDate.slice(0, 7));
      if (!active || !links) return;
      if (links.some(link => link.reportId === report.id) || data.evidence.some(e => e.report_id === report.id)) {
        setLinked(true);
        return;
      }
      const choices = eligibleDemoContracts(site, report, data.contracts).map(item => ({ id: item.id, name: item.definition.name }));
      setOptions(choices);
      if (choices.length === 1) setContract(choices[0].id);
    }
    void load().catch(() => { if (active) setError("เปิดข้อมูลเชื่อมสัญญาไม่ได้"); });
    return () => { active = false; };
  }, [site, report]);

  async function save() {
    if (!supabase || !contract || disabled || saving) return;
    setSaving(true);
    setError("");
    try {
      const { error } = await supabase.rpc("link_contract_report_progress", {
        p_site: site, p_contract: contract, p_report: report.id, p_version: report.version, p_kind: kind,
      });
      if (error) {
        setError(error.code === "23505" ? "รายงานหรืองานล้างนี้เชื่อมกับสัญญาแล้ว" : "บันทึกการเชื่อมไม่ได้ กรุณาเปิดรายงานฉบับล่าสุด");
      } else setLinked(true);
    } catch {
      setError("ยังยืนยันผลบันทึกไม่ได้ กรุณาลองอีกครั้ง");
    } finally { setSaving(false); }
  }

  if (!options.length && !linked && !error) return null;
  return <section className="maint-detail-copy" aria-label="ผลงานช่างตามสัญญา">
    <h3>ผลงานช่างตามสัญญา</h3>
    {linked ? <p role="status">รายงานเชื่อมกับสัญญาแล้ว</p> : !!options.length &&
      <fieldset className="maint-form cmms-live-fieldset" disabled={disabled || saving}>
        <label>สัญญา<select aria-label="สัญญาสำหรับผลงานช่าง" value={contract} onChange={e => setContract(e.target.value)}>
          <option value="">เลือกสัญญา</option>
          {options.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>ประเภทล้าง<select aria-label="ประเภทล้างสำหรับผลงานช่าง" value={kind} onChange={e => setKind(e.target.value as typeof kind)}>
          <option value="major">ล้างใหญ่</option><option value="minor">ล้างย่อย</option>
        </select></label>
        <button type="button" className="maint-button primary" disabled={!contract} onClick={() => void save()}>เชื่อมกับสัญญา</button>
      </fieldset>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
