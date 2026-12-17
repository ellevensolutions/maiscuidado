import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendPushToUsers } from "@/lib/push";
import { appointmentRecipients, appointmentUrl } from "@/lib/notify";
import { KIND_LABEL } from "@/lib/labels";
import { formatDateTime, formatTime } from "@/lib/dates";
import type { AppointmentKind } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Envia lembretes de compromissos:
 *  - "véspera": quando faltam até 24h
 *  - "em breve": quando faltam até 2h
 * Chamar a cada 15 min (pg_cron no Supabase ou outro agendador) com
 * Authorization: Bearer <CRON_SECRET>. Lembretes não se repetem (notification_log).
 */
export async function GET(request: Request) {
  const auth = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const now = Date.now();
  const { data: appts, error } = await admin
    .from("appointments")
    .select("id, patient_id, kind, title, starts_at, location, preparation, companion_user_id, companion_name, patients(full_name)")
    .eq("status", "agendado")
    .gt("starts_at", new Date(now).toISOString())
    .lte("starts_at", new Date(now + 24 * 3600_000).toISOString());
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  let sent = 0;
  for (const a of appts ?? []) {
    const minutesLeft = (new Date(a.starts_at).getTime() - now) / 60000;
    const window = minutesLeft <= 120 ? "2h" : "24h";
    const kind = `${window}:${a.starts_at}`; // muda se a consulta for remarcada

    const recipients = await appointmentRecipients(a.patient_id, a.companion_user_id);
    if (!recipients.length) continue;

    // Registra antes de enviar; só envia para quem ainda não recebeu este lembrete
    const { data: inserted } = await admin
      .from("notification_log")
      .upsert(
        recipients.map((user_id) => ({ appointment_id: a.id, user_id, kind })),
        { onConflict: "appointment_id,user_id,kind", ignoreDuplicates: true },
      )
      .select("user_id");
    const targets = (inserted ?? []).map((r) => r.user_id as string);
    if (!targets.length) continue;

    const patient = (a.patients as unknown as { full_name: string } | null)?.full_name?.split(" ")[0] ?? "Paciente";
    const label = KIND_LABEL[a.kind as AppointmentKind];
    const when = window === "2h" ? `hoje às ${formatTime(a.starts_at)}` : formatDateTime(a.starts_at);
    const companion = a.companion_name ? ` · acompanhante: ${a.companion_name}` : "";

    const r = await sendPushToUsers(targets, {
      title: window === "2h" ? `Em breve: ${label} de ${patient}` : `Lembrete: ${label} de ${patient}`,
      body: `${a.title} — ${when}${a.location ? ` · ${a.location}` : ""}${companion}${a.preparation ? `\nPreparo: ${a.preparation}` : ""}`,
      url: appointmentUrl(a),
      tag: `appt-${a.id}`,
    });
    sent += r.sent;
  }
  return NextResponse.json({ checked: appts?.length ?? 0, sent });
}
