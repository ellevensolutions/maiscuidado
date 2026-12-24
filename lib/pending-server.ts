import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "./supabase/admin";
import { sendPushToUsers } from "./push";
import { PENDING_INFO, RESOLUTION_LABEL, cleanDraft, draftSummary, isPendingKind, type MedDraft, type PendingKind, type PendingResolution, type PendingSource, type PendingTask } from "./pending";

export const PENDING_SELECT =
  "id, patient_id, kind, title, details, specialty, requested_by, source, source_appointment_id, source_document_id, med_draft, medication_id, due_date, status, assigned_to, assigned_at, resolution, resolution_note, result_appointment_id, resolved_by, resolved_at, last_reminded_on, muted_at, muted_by, created_by, created_at";

type MemberPref = { user_id: string; role: string; notify_pending?: boolean | null };

/**
 * Quem recebe avisos de pendências:
 *  - administrador e família (a não ser que tenham desligado);
 *  - paciente só se o administrador ligou;
 *  - cuidador nunca.
 */
export function pendingAudience(members: MemberPref[]) {
  return members
    .filter((m) => {
      if (m.role === "companion") return false;
      if (m.role === "patient") return m.notify_pending === true;
      return m.notify_pending !== false;
    })
    .map((m) => m.user_id);
}

export async function pendingRecipients(patientId: string) {
  const { data } = await createAdminClient().from("patient_members").select("*").eq("patient_id", patientId);
  return pendingAudience((data ?? []) as MemberPref[]);
}

async function names(patientId: string, userId: string | null) {
  const admin = createAdminClient();
  const [{ data: p }, { data: who }] = await Promise.all([
    admin.from("patients").select("full_name").eq("id", patientId).maybeSingle(),
    userId ? admin.from("profiles").select("full_name, email").eq("id", userId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  return {
    patient: (p?.full_name as string | undefined)?.split(" ")[0] ?? "Paciente",
    who: (who?.full_name as string | undefined) || (who?.email as string | undefined)?.split("@")[0] || "Alguém",
  };
}

export const pendingUrl = (t: { id: string; patient_id: string }) => `/p/${t.patient_id}/pendencias/${t.id}`;

/** Push e central: nova pendência. Não avisa quem criou. */
export async function notifyNewPending(t: PendingTask, actorId: string | null) {
  try {
    const targets = (await pendingRecipients(t.patient_id)).filter((u) => u !== actorId);
    if (!targets.length) return;
    const n = await names(t.patient_id, actorId);
    const info = PENDING_INFO[t.kind];
    const lines = [
      `${info.emoji} ${t.title}`,
      t.kind === "comprar_remedio" && draftSummary(t.med_draft) ? draftSummary(t.med_draft) : null,
      t.requested_by ? `Pedido por ${t.requested_by}` : null,
      t.details,
      actorId ? `Registrado por ${n.who}` : null,
    ].filter(Boolean);
    await sendPushToUsers(
      targets,
      { title: `📋 Nova pendência — ${n.patient}`, body: lines.join("\n"), url: pendingUrl(t), tag: `pend-${t.id}` },
      { patientId: t.patient_id, kind: "pendencia" },
    );
  } catch (e) {
    console.error("notifyNewPending", (e as Error).message);
  }
}

/** Push e central: alguém resolveu (ou desistiu de) uma pendência. */
export async function notifyResolvedPending(t: PendingTask, actorId: string, extra?: string) {
  try {
    const targets = (await pendingRecipients(t.patient_id)).filter((u) => u !== actorId);
    if (!targets.length) return;
    const n = await names(t.patient_id, actorId);
    const r = t.resolution ? RESOLUTION_LABEL[t.resolution] : "Resolvida";
    await sendPushToUsers(
      targets,
      {
        title: `${t.resolution === "nao_fara" ? "⏹" : "✅"} ${r}: ${t.title.replace(/^(comprar|agendar)\s+/i, "")}`,
        body: [`${n.patient} · por ${n.who}`, extra, t.resolution_note].filter(Boolean).join("\n"),
        url: pendingUrl(t),
        tag: `pend-${t.id}`,
      },
      { patientId: t.patient_id, kind: "pendencia" },
    );
  } catch (e) {
    console.error("notifyResolvedPending", (e as Error).message);
  }
}

export type NewPendingInput = {
  kind: PendingKind;
  title: string;
  details?: string | null;
  specialty?: string | null;
  requested_by?: string | null;
  source?: PendingSource;
  source_appointment_id?: string | null;
  source_document_id?: string | null;
  med_draft?: MedDraft | null;
  medication_id?: string | null;
  due_date?: string | null;
};

const UUID = /^[0-9a-f-]{36}$/i;

/** Cria com o cliente do usuário (o RLS decide) e avisa a família. */
export async function createPendingTask(supabase: SupabaseClient, patientId: string, actorId: string, input: NewPendingInput) {
  if (!isPendingKind(input.kind)) throw new Error("Tipo de pendência inválido.");
  const title = input.title.trim().slice(0, 200);
  if (!title) throw new Error("Diga o que precisa ser feito.");
  const row = {
    patient_id: patientId,
    kind: input.kind,
    title,
    details: input.details?.trim() || null,
    specialty: input.specialty?.trim() || null,
    requested_by: input.requested_by?.trim() || null,
    source: input.source ?? "manual",
    source_appointment_id: input.source_appointment_id && UUID.test(input.source_appointment_id) ? input.source_appointment_id : null,
    source_document_id: input.source_document_id && UUID.test(input.source_document_id) ? input.source_document_id : null,
    med_draft: input.kind === "comprar_remedio" ? cleanDraft(input.med_draft) : null,
    medication_id: input.medication_id && UUID.test(input.medication_id) ? input.medication_id : null,
    due_date: input.due_date && /^\d{4}-\d{2}-\d{2}$/.test(input.due_date) ? input.due_date : null,
  };
  const { data, error } = await supabase.from("pending_tasks").insert(row).select(PENDING_SELECT).single();
  if (error || !data) {
    console.error("[pending]", error?.code, error?.message);
    throw new Error(error?.message?.includes("pending_tasks") ? "Rode a migração 0011_pendencias_notificacoes.sql no Supabase." : "Sem permissão para criar pendências.");
  }
  const task = data as unknown as PendingTask;
  await notifyNewPending(task, actorId);
  return task;
}

/** Marca como resolvida (ou "não vai fazer"). Devolve a pendência atualizada. */
export async function closePendingTask(
  supabase: SupabaseClient,
  patientId: string,
  taskId: string,
  actorId: string,
  resolution: PendingResolution,
  extra: { note?: string | null; medication_id?: string | null; result_appointment_id?: string | null; pushExtra?: string } = {},
) {
  const { data, error } = await supabase
    .from("pending_tasks")
    .update({
      status: resolution === "nao_fara" ? "cancelada" : "resolvida",
      resolution,
      resolution_note: extra.note?.trim() || null,
      resolved_by: actorId,
      resolved_at: new Date().toISOString(),
      ...(extra.medication_id ? { medication_id: extra.medication_id } : {}),
      ...(extra.result_appointment_id ? { result_appointment_id: extra.result_appointment_id } : {}),
    })
    .eq("id", taskId)
    .eq("patient_id", patientId)
    .eq("status", "aberta")
    .select(PENDING_SELECT)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Esta pendência já foi resolvida por outra pessoa.");
  const task = data as unknown as PendingTask;
  await notifyResolvedPending(task, actorId, extra.pushExtra);
  return task;
}
