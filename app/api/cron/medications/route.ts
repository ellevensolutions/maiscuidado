import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendPushToUsers } from "@/lib/push";
import { formatTime } from "@/lib/dates";

export const dynamic = "force-dynamic";

type Due = { medication_id: string; patient_id: string; scheduled_for: string };
type Med = { id: string; name: string; dosage: string | null; instructions: string | null; patient_id: string; patients: { full_name: string } | null };

/**
 * Alertas de remédio. Chamado pelo pg_cron do Supabase só quando há dose no horário.
 *  - "hora":   doses entre 10 min atrás e 2 min à frente
 *  - "atraso": doses de ~30 min atrás ainda sem registro (tomou/pulou)
 * Autorização: Authorization: Bearer <CRON_SECRET>
 */
export async function GET(request: Request) {
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const admin = createAdminClient();
  const now = Date.now();
  const iso = (ms: number) => new Date(now + ms).toISOString();

  const [onTime, late] = await Promise.all([
    admin.rpc("medication_doses_between", { p_from: iso(-10 * 60_000), p_to: iso(2 * 60_000) }),
    admin.rpc("medication_doses_between", { p_from: iso(-45 * 60_000), p_to: iso(-28 * 60_000) }),
  ]);
  if (onTime.error || late.error) return NextResponse.json({ error: (onTime.error ?? late.error)!.message }, { status: 500 });

  const items: (Due & { kind: "hora" | "atraso" })[] = [
    ...((onTime.data ?? []) as Due[]).map((d) => ({ ...d, kind: "hora" as const })),
    ...((late.data ?? []) as Due[]).map((d) => ({ ...d, kind: "atraso" as const })),
  ];
  if (!items.length) return NextResponse.json({ due: 0, sent: 0 });

  // Atraso só para doses sem registro
  const lateKeys = items.filter((i) => i.kind === "atraso");
  let recorded = new Set<string>();
  if (lateKeys.length) {
    const { data: logs } = await admin
      .from("medication_doses")
      .select("medication_id, scheduled_for")
      .in("medication_id", [...new Set(lateKeys.map((i) => i.medication_id))])
      .in("scheduled_for", [...new Set(lateKeys.map((i) => i.scheduled_for))]);
    recorded = new Set((logs ?? []).map((l) => `${l.medication_id}|${new Date(l.scheduled_for).getTime()}`));
  }
  const pending = items.filter((i) => i.kind === "hora" || !recorded.has(`${i.medication_id}|${new Date(i.scheduled_for).getTime()}`));

  // Deduplicação: só envia o que ainda não foi enviado
  const { data: fresh } = await admin
    .from("medication_alerts")
    .upsert(
      pending.map((i) => ({ medication_id: i.medication_id, scheduled_for: i.scheduled_for, kind: i.kind })),
      { onConflict: "medication_id,scheduled_for,kind", ignoreDuplicates: true },
    )
    .select("medication_id, scheduled_for, kind");
  if (!fresh?.length) return NextResponse.json({ due: items.length, sent: 0 });

  const medIds = [...new Set(fresh.map((f) => f.medication_id as string))];
  const { data: meds } = await admin.from("medications").select("id, name, dosage, instructions, patient_id, patients(full_name)").in("id", medIds);
  const medById = new Map(((meds ?? []) as unknown as Med[]).map((m) => [m.id, m]));
  const patientIds = [...new Set(((meds ?? []) as unknown as Med[]).map((m) => m.patient_id))];
  const { data: members } = await admin.from("patient_members").select("patient_id, user_id").in("patient_id", patientIds).eq("med_alerts", true);

  // Agrupa por paciente + horário + tipo: um aviso com todos os remédios daquele horário
  const groups = new Map<string, { patientId: string; at: string; kind: "hora" | "atraso"; meds: Med[] }>();
  for (const f of fresh) {
    const m = medById.get(f.medication_id as string);
    if (!m) continue;
    const key = `${m.patient_id}|${new Date(f.scheduled_for as string).getTime()}|${f.kind}`;
    const g = groups.get(key) ?? { patientId: m.patient_id, at: f.scheduled_for as string, kind: f.kind as "hora" | "atraso", meds: [] };
    g.meds.push(m);
    groups.set(key, g);
  }

  let sent = 0;
  for (const g of groups.values()) {
    const recipients = (members ?? []).filter((x) => x.patient_id === g.patientId).map((x) => x.user_id as string);
    if (!recipients.length) continue;
    const who = g.meds[0].patients?.full_name?.split(" ")[0] ?? "Paciente";
    const list = g.meds.map((m) => `${m.name}${m.dosage ? ` ${m.dosage}` : ""}${m.instructions ? ` (${m.instructions})` : ""}`).join("\n");
    const r = await sendPushToUsers(recipients, {
      title: g.kind === "hora" ? `💊 ${formatTime(g.at)} — remédio de ${who}` : `⏰ Remédio das ${formatTime(g.at)} sem registro — ${who}`,
      body: g.kind === "hora" ? `${list}\nToque para marcar como tomado.` : `${list}\nJá tomou? Toque para registrar.`,
      url: `/p/${g.patientId}/remedios`,
      tag: `med-${g.patientId}-${new Date(g.at).getTime()}-${g.kind}`,
    });
    sent += r.sent;
  }
  return NextResponse.json({ due: items.length, sent });
}
