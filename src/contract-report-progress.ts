import { supabase } from "./supabase";

export type ProgressLink = { reportId: string; contractId: string; kind: "major" | "minor" };

export async function readContractProgress(site: string, month: string): Promise<ProgressLink[] | null> {
  if (!supabase) throw new Error("ยังเชื่อมต่อฐานข้อมูลไม่ได้");
  const { data, error } = await supabase.rpc("read_contract_report_progress", { p_site: site, p_month: `${month}-01` });
  if (error?.code === "PGRST202" || error?.code === "42883") return null;
  if (error || !Array.isArray(data) || data.some(row => !row || typeof row.reportId !== "string" ||
    typeof row.contractId !== "string" || !["major", "minor"].includes(row.kind))) {
    throw new Error("อ่านข้อมูลเชื่อมสัญญาไม่ได้");
  }
  return data;
}
