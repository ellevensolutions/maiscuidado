import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "./supabase/admin";
import { sendPushToUsers } from "./push";
import { formatTime } from "./dates";

export type Loc = { lat: number; lng: number; accuracy?: number | null } | null;

const REPEAT_WINDOW_MS = 2 * 60_000; // dois toques seguidos não disparam dois alertas

async function names(patientId: string, userId: string) {
  const admin = createAdminClient();
  const [{ data: patient }, { data: who }, { data: members }] = await Promise.all([
    admin.from("patients").select("full_name").eq("id", patientId).maybeSingle(),
    admin.from("profiles").select("full_name, email").eq("id", userId).maybeSingle(),
    admin.from("patient_members").select("user_id").eq("patient_id", patientId),
  ]);
  return {
    patientFirst: patient?.full_name?.split(" ")[0] ?? "Paciente",
    who: who?.full_name || who?.email?.split("@")[0] || "Alguém",
    everyone: (members ?? []).map((m) => m.user_id as string),
  };
}

/** Aciona a emergência: grava e manda push urgente para todos os outros membros (todos os papéis). */
export async function triggerEmergency(supabase: SupabaseClient, patientId: string, userId: string, loc: Loc) {
  const since = new Date(Date.now() - REPEAT_WINDOW_MS).toISOString();
  const { data: recent } = await supabase
    .from("emergency_alerts")
    .select("id")
    .eq("patient_id", patientId)
    .is("resolved_at", null)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (recent) return { id: recent.id as string, sent: 0, repeated: true };

  const valid = loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng) && Math.abs(loc.lat) <= 90 && Math.abs(loc.lng) <= 180;
  const { data: alert, error } = await supabase
    .from("emergency_alerts")
    .insert({
      patient_id: patientId,
      created_by: userId,
      ...(valid ? { lat: loc!.lat, lng: loc!.lng, accuracy_m: loc!.accuracy ? Math.round(loc!.accuracy) : null } : {}),
    })
    .select("id, created_at")
    .single();
  if (error || !alert) {
    throw new Error(error?.message.includes("emergency_alerts") ? "Rode a migração 0009_emergencia.sql no Supabase." : (error?.message ?? "Não foi possível enviar."));
  }

  const n = await names(patientId, userId);
  const targets = n.everyone.filter((u) => u !== userId);
  const r = await sendPushToUsers(targets, {
    title: `🆘 EMERGÊNCIA — ${n.patientFirst}`,
    body: `${n.who} acionou o botão de emergência às ${formatTime(alert.created_at)}.${valid ? " Localização enviada." : ""}\nToque para ver e responder.`,
    url: `/p/${patientId}/emergencia/${alert.id}`,
    tag: `sos-${alert.id}`,
    urgent: true,
  }, { patientId, kind: "emergencia" });
  return { id: alert.id as string, sent: r.sent, people: targets.length, repeated: false };
}

/** "Estou cuidando disso": registra e avisa os outros, inclusive quem acionou. */
export async function ackEmergency(supabase: SupabaseClient, patientId: string, alertId: string, userId: string) {
  const { error } = await supabase.from("emergency_acks").upsert({ alert_id: alertId, user_id: userId }, { onConflict: "alert_id,user_id", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
  const n = await names(patientId, userId);
  await sendPushToUsers(n.everyone.filter((u) => u !== userId), {
    title: `✅ ${n.who} está cuidando da emergência`,
    body: `${n.patientFirst}: ${n.who} viu o alerta e está cuidando disso.`,
    url: `/p/${patientId}/emergencia/${alertId}`,
    tag: `sos-ack-${alertId}-${userId}`,
  }, { patientId, kind: "emergencia" });
}

export async function resolveEmergency(supabase: SupabaseClient, patientId: string, alertId: string, userId: string) {
  const { error } = await supabase
    .from("emergency_alerts")
    .update({ resolved_at: new Date().toISOString(), resolved_by: userId })
    .eq("id", alertId)
    .eq("patient_id", patientId)
    .is("resolved_at", null);
  if (error) throw new Error(error.message);
  const n = await names(patientId, userId);
  await sendPushToUsers(n.everyone.filter((u) => u !== userId), {
    title: `🟢 Emergência encerrada — ${n.patientFirst}`,
    body: `${n.who} marcou a emergência como resolvida.`,
    url: `/p/${patientId}/emergencia/${alertId}`,
    tag: `sos-${alertId}`,
  }, { patientId, kind: "emergencia" });
}
