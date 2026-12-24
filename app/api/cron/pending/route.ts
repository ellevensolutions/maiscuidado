import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendPushToUsers } from "@/lib/push";
import { pendingAudience } from "@/lib/pending-server";
import { buildDigest, todayBR, type PendingTask } from "@/lib/pending";

export const dynamic = "force-dynamic";

type Row = Pick<PendingTask, "id" | "patient_id" | "kind" | "title" | "created_at" | "due_date" | "last_reminded_on"> & { patients: { full_name: string | null } | null };

/**
 * Lembrete diário das pendências em aberto (pg_cron às 09:00 de Brasília).
 * Um aviso por paciente para cada pessoa da família, com a lista do que falta.
 * Pendências silenciadas ficam de fora. Não repete no mesmo dia (last_reminded_on). Pendências criadas há menos de
 * 2 horas ficam para o dia seguinte (já receberam o aviso de criação).
 * Autorização: Authorization: Bearer <CRON_SECRET>
 */
export async function GET(request: Request) {
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const admin = createAdminClient();
  const today = todayBR();
  const { data, error } = await admin
    .from("pending_tasks")
    .select("id, patient_id, kind, title, created_at, due_date, last_reminded_on, patients(full_name)")
    .eq("status", "aberta")
    .is("muted_at", null)
    .or(`last_reminded_on.is.null,last_reminded_on.lt.${today}`)
    .lt("created_at", new Date(Date.now() - 2 * 3600_000).toISOString())
    .order("created_at")
    .limit(2000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const rows = (data ?? []) as unknown as Row[];
  if (!rows.length) return NextResponse.json({ patients: 0, sent: 0 });

  const byPatient = new Map<string, Row[]>();
  for (const r of rows) byPatient.set(r.patient_id, [...(byPatient.get(r.patient_id) ?? []), r]);

  const { data: members } = await admin.from("patient_members").select("*").in("patient_id", [...byPatient.keys()]);

  let sent = 0;
  for (const [patientId, tasks] of byPatient) {
    // Marca antes de enviar: se o job rodar de novo no mesmo dia, não duplica
    const { data: marked } = await admin
      .from("pending_tasks")
      .update({ last_reminded_on: today })
      .in("id", tasks.map((t) => t.id))
      .eq("status", "aberta")
      .is("muted_at", null)
      .or(`last_reminded_on.is.null,last_reminded_on.lt.${today}`)
      .select("id");
    const ids = new Set((marked ?? []).map((m) => m.id as string));
    const fresh = tasks.filter((t) => ids.has(t.id));
    if (!fresh.length) continue;

    const targets = pendingAudience(((members ?? []) as { patient_id: string; user_id: string; role: string; notify_pending?: boolean | null }[]).filter((m) => m.patient_id === patientId));
    if (!targets.length) continue;
    const first = tasks[0].patients?.full_name?.split(" ")[0] ?? "Paciente";
    const d = buildDigest(fresh, first);
    const r = await sendPushToUsers(targets, { ...d, url: `/p/${patientId}/pendencias`, tag: `pend-digest-${patientId}` }, { patientId, kind: "pendencia" });
    sent += r.sent;
  }
  return NextResponse.json({ patients: byPatient.size, tasks: rows.length, sent });
}
