import "server-only";
import { createAdminClient } from "./supabase/admin";
import { sendPushToUsers } from "./push";
import { KIND_LABEL } from "./labels";
import { formatDateTime } from "./dates";
import type { AppointmentKind } from "./types";

type ApptLite = {
  id: string;
  patient_id: string;
  kind: AppointmentKind;
  title: string;
  starts_at: string;
  location: string | null;
  companion_user_id: string | null;
};

/** Quem deve ser avisado sobre uma consulta: membros com acesso completo + acompanhante indicado. */
export async function appointmentRecipients(patientId: string, companionUserId: string | null) {
  const admin = createAdminClient();
  const { data } = await admin.from("patient_members").select("user_id, role").eq("patient_id", patientId);
  return (data ?? [])
    .filter((m) => m.role !== "companion" || m.user_id === companionUserId)
    .map((m) => m.user_id as string);
}

export async function patientName(patientId: string) {
  const admin = createAdminClient();
  const { data } = await admin.from("patients").select("full_name").eq("id", patientId).single();
  return (data?.full_name as string | undefined)?.split(" ")[0] ?? "Paciente";
}

export function appointmentUrl(a: { id: string; patient_id: string }) {
  return `/p/${a.patient_id}/agenda/${a.id}`;
}

/** Aviso de nova consulta / alteração. Não notifica quem fez a ação. */
export async function notifyAppointmentChange(
  appt: ApptLite,
  actorId: string,
  mode: "created" | "updated" | "companion",
) {
  try {
    const name = await patientName(appt.patient_id);
    const when = formatDateTime(appt.starts_at);
    const label = KIND_LABEL[appt.kind];
    let recipients: string[];
    let title: string;
    if (mode === "companion") {
      if (!appt.companion_user_id) return;
      recipients = [appt.companion_user_id];
      title = `Você vai acompanhar ${name}`;
    } else {
      recipients = await appointmentRecipients(appt.patient_id, appt.companion_user_id);
      title = mode === "created" ? `Novo agendamento — ${name}` : `Agendamento alterado — ${name}`;
    }
    recipients = recipients.filter((id) => id !== actorId);
    await sendPushToUsers(recipients, {
      title,
      body: `${label}: ${appt.title}\n${when}${appt.location ? ` · ${appt.location}` : ""}`,
      url: appointmentUrl(appt),
      tag: `appt-${appt.id}`,
    }, { patientId: appt.patient_id, kind: "compromisso" });
  } catch (e) {
    console.error("notifyAppointmentChange", e);
  }
}

export type NewApptRow = {
  id: string;
  patient_id: string;
  kind: AppointmentKind;
  title: string;
  specialty: string | null;
  professional: string | null;
  location: string | null;
  starts_at: string;
  preparation: string | null;
  companion_user_id: string | null;
  companion_name: string | null;
  patients: { full_name: string | null } | null;
};

/** Texto do push de novo compromisso (trigger appointments_push_new). */
export function newAppointmentPush(a: NewApptRow, companionLabel: string | null) {
  const patient = a.patients?.full_name?.split(" ")[0] ?? "Paciente";
  const label = KIND_LABEL[a.kind] ?? "Compromisso";
  const what = [a.title, a.specialty, a.professional && a.professional !== a.title ? a.professional : null].filter(Boolean).join(" · ");
  const lines = [
    `${label}: ${what}`,
    `📅 ${formatDateTime(a.starts_at)}`,
    a.location ? `📍 ${a.location}` : null,
    `👤 ${companionLabel ? `Acompanhante: ${companionLabel}` : "Sem acompanhante: quem vai acompanhar?"}`,
    a.preparation ? `Preparo: ${a.preparation}` : null,
  ].filter(Boolean);
  return { title: `Novo agendamento — ${patient}`, body: lines.join("\n"), url: appointmentUrl(a), tag: `appt-${a.id}` };
}
