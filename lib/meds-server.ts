import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fromLocalInput } from "./dates";
import type { DoseLog, Medication } from "./meds";

export const todaySP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

/** Remédios do paciente e registros de dose do dia (horário de Brasília). */
export async function loadMedsForDay(supabase: SupabaseClient, patientId: string, day = todaySP()) {
  const from = fromLocalInput(`${day}T00:00`)!;
  const to = new Date(new Date(from).getTime() + 24 * 3600_000).toISOString();
  const [{ data: meds }, { data: logs }] = await Promise.all([
    supabase.from("medications").select("*").eq("patient_id", patientId).order("name"),
    supabase
      .from("medication_doses")
      .select("medication_id, scheduled_for, status, recorded_at, recorder:profiles!medication_doses_recorded_by_fkey(full_name, email)")
      .eq("patient_id", patientId)
      .gte("scheduled_for", from)
      .lt("scheduled_for", to),
  ]);
  return { meds: (meds ?? []) as Medication[], logs: (logs ?? []) as unknown as DoseLog[], day };
}
