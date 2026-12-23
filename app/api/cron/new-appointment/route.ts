import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendPushToUsers } from "@/lib/push";
import { appointmentRecipients, newAppointmentPush, type NewApptRow } from "@/lib/notify";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Chamado pelo trigger appointments_push_new (pg_net) logo após cada novo compromisso.
 * Authorization: Bearer <CRON_SECRET>. Body: { "id": "<uuid do compromisso>" }.
 * Não repete o aviso (notification_log, kind "created").
 */
export async function POST(request: Request) {
  const auth = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof body?.id === "string" ? body.id : "";
  if (!UUID.test(id)) return NextResponse.json({ error: "id inválido" }, { status: 400 });

  const admin = createAdminClient();
  const { data: a, error } = await admin
    .from("appointments")
    .select("id, patient_id, kind, title, specialty, professional, location, starts_at, preparation, companion_user_id, companion_name, patients(full_name)")
    .eq("id", id)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!a) return NextResponse.json({ sent: 0, reason: "não encontrado" });
  const appt = a as unknown as NewApptRow;

  const recipients = await appointmentRecipients(appt.patient_id, appt.companion_user_id);
  if (!recipients.length) return NextResponse.json({ sent: 0 });

  // Registra antes de enviar: se o trigger chamar duas vezes, ninguém recebe repetido.
  const { data: inserted } = await admin
    .from("notification_log")
    .upsert(
      recipients.map((user_id) => ({ appointment_id: appt.id, user_id, kind: "created" })),
      { onConflict: "appointment_id,user_id,kind", ignoreDuplicates: true },
    )
    .select("user_id");
  const targets = (inserted ?? []).map((r) => r.user_id as string);
  if (!targets.length) return NextResponse.json({ sent: 0, reason: "já enviado" });

  let companion = appt.companion_name;
  if (appt.companion_user_id) {
    const { data: p } = await admin.from("profiles").select("full_name, email").eq("id", appt.companion_user_id).maybeSingle();
    companion = p?.full_name || p?.email || companion;
  }

  const r = await sendPushToUsers(targets, newAppointmentPush(appt, companion), { patientId: appt.patient_id, kind: "compromisso" });
  return NextResponse.json({ sent: r.sent, targets: targets.length });
}
