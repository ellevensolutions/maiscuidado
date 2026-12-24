"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireMember } from "@/lib/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { fromLocalInput } from "@/lib/dates";
import { notifyAppointmentChange } from "@/lib/notify";
import { cleanIntensity, cleanList, cleanMood } from "@/lib/journal";
import { notifyJournalEntry } from "@/lib/journal-server";
import { isKind } from "@/lib/contacts";
import { ackEmergency, resolveEmergency, triggerEmergency, type Loc } from "@/lib/emergency";
import { closePendingTask, createPendingTask } from "@/lib/pending-server";
import { defaultTitle, isPendingKind, type PendingResolution, type PendingTask } from "@/lib/pending";
import type { AppointmentKind, AppointmentStatus, MemberRole } from "@/lib/types";

const str = (fd: FormData, k: string) => {
  const v = String(fd.get(k) ?? "").trim();
  return v.length ? v : null;
};
function fail(path: string, msg: string): never {
  redirect(`${path}?erro=${encodeURIComponent(msg)}`);
}

/* ----------------------------- Ficha do paciente ----------------------------- */

export async function updatePatient(patientId: string, fd: FormData) {
  const { supabase, full } = await requireMember(patientId);
  if (!full) fail(`/p/${patientId}`, "Sem permissão.");
  const full_name = str(fd, "full_name");
  if (!full_name) fail(`/p/${patientId}/ficha`, "Informe o nome.");
  const { error } = await supabase
    .from("patients")
    .update({
      full_name,
      birth_date: str(fd, "birth_date"),
      blood_type: str(fd, "blood_type"),
      allergies: str(fd, "allergies"),
      chronic_conditions: str(fd, "chronic_conditions"),
      medications: str(fd, "medications"),
      health_plan: str(fd, "health_plan"),
      health_plan_number: str(fd, "health_plan_number"),
      emergency_notes: str(fd, "emergency_notes"),
    })
    .eq("id", patientId);
  if (error) fail(`/p/${patientId}/ficha`, error.message);
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(`/p/${patientId}`);
}

/** Primeiro nome sem acento e em minúsculas, para conferir a confirmação. */
const normName = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/** Lista (recursivo) os arquivos guardados na pasta do paciente no Storage. */
async function listPatientFiles(prefix: string, depth = 0): Promise<string[]> {
  if (depth > 3) return [];
  const admin = createAdminClient();
  const out: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from("documents").list(prefix, { limit: 1000, offset });
    if (error || !data?.length) break;
    for (const o of data) {
      const path = `${prefix}/${o.name}`;
      if (o.id) out.push(path);
      else out.push(...(await listPatientFiles(path, depth + 1))); // pasta
    }
    if (data.length < 1000) break;
  }
  return out;
}

/**
 * Exclui o prontuário inteiro (só o administrador): apaga os arquivos do Storage e
 * o registro do paciente; agenda, remédios, documentos, diário, pendências,
 * notificações e acessos da família vão junto (ON DELETE CASCADE).
 */
export async function deletePatient(patientId: string, fd: FormData) {
  const { supabase, owner } = await requireMember(patientId);
  const back = `/p/${patientId}/ficha`;
  if (!owner) fail(back, "Somente o administrador pode excluir o prontuário.");
  const { data: p } = await supabase.from("patients").select("full_name").eq("id", patientId).single();
  if (!p) fail("/", "Prontuário não encontrado.");
  const first = p.full_name.trim().split(/\s+/)[0];
  if (normName(str(fd, "confirm") ?? "") !== normName(first)) fail(`${back}#excluir`, `Para confirmar, digite o nome "${first}".`);

  // 1) Arquivos: os registrados (documentos e gravações) e os que sobraram de envios interrompidos
  const [{ data: docs }, { data: recs }] = await Promise.all([
    supabase.from("documents").select("storage_path").eq("patient_id", patientId),
    supabase.from("recordings").select("storage_path").eq("patient_id", patientId),
  ]);
  let paths = [...(docs ?? []), ...(recs ?? [])].map((r) => r.storage_path as string).filter(Boolean);
  try {
    paths = [...new Set([...paths, ...(await listPatientFiles(patientId))])];
  } catch (e) {
    console.error("deletePatient list", (e as Error).message);
  }
  const admin = createAdminClient();
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await admin.storage.from("documents").remove(paths.slice(i, i + 100));
    if (error) fail(`${back}#excluir`, "Não foi possível apagar os arquivos. Nada foi excluído; tente de novo.");
  }

  // 2) Registro (o RLS só deixa o administrador)
  const { data: gone, error } = await supabase.from("patients").delete().eq("id", patientId).select("id");
  if (error || !gone?.length) fail(`${back}#excluir`, error?.message ?? "Não foi possível excluir o prontuário.");

  revalidatePath("/", "layout");
  redirect(`/?ok=${encodeURIComponent(`Prontuário de ${p.full_name} excluído.`)}`);
}

/* --------------------------------- Agenda --------------------------------- */

/** Lê o formulário de compromisso (AppointmentForm). */
function apptRowFrom(patientId: string, fd: FormData, back: string) {
  const title = str(fd, "title");
  const starts_at = fromLocalInput(str(fd, "starts_at"));
  if (!title || !starts_at) fail(back, "Informe o título e a data/hora.");

  // Acompanhante: "" | "user:<uuid>" | "outro"
  const comp = str(fd, "companion") ?? "";
  let companion_user_id: string | null = null;
  let companion_name: string | null = null;
  if (comp.startsWith("user:")) companion_user_id = comp.slice(5);
  else if (comp === "outro") companion_name = str(fd, "companion_name");

  return {
    patient_id: patientId,
    kind: (str(fd, "kind") ?? "consulta") as AppointmentKind,
    title,
    specialty: str(fd, "specialty"),
    professional: str(fd, "professional"),
    location: str(fd, "location"),
    starts_at,
    ends_at: fromLocalInput(str(fd, "ends_at")),
    status: (str(fd, "status") ?? "agendado") as AppointmentStatus,
    companion_user_id,
    companion_name,
    preparation: str(fd, "preparation"),
    summary: str(fd, "summary"),
    next_steps: str(fd, "next_steps"),
  };
}

export async function saveAppointment(patientId: string, apptId: string | null, fd: FormData) {
  const { supabase, user, full } = await requireMember(patientId);
  const back = apptId ? `/p/${patientId}/agenda/${apptId}/editar` : `/p/${patientId}/agenda/nova`;
  if (!full) fail(back, "Sem permissão para editar a agenda.");

  const row = apptRowFrom(patientId, fd, back);

  if (!apptId) {
    const { data, error } = await supabase.from("appointments").insert(row).select().single();
    if (error || !data) fail(back, error?.message ?? "Erro ao salvar.");
    // O push de novo compromisso sai do trigger appointments_push_new (migração 0005).
    revalidatePath(`/p/${patientId}`, "layout");
    redirect(`/p/${patientId}/agenda/${data.id}`);
  }

  const { data: before } = await supabase
    .from("appointments")
    .select("starts_at, location, status, companion_user_id")
    .eq("id", apptId)
    .single();
  const { data, error } = await supabase.from("appointments").update(row).eq("id", apptId).select().single();
  if (error || !data) fail(back, error?.message ?? "Erro ao salvar.");

  if (before) {
    const scheduleChanged =
      new Date(before.starts_at).getTime() !== new Date(data.starts_at).getTime() ||
      before.location !== data.location ||
      (before.status !== data.status && data.status === "cancelado");
    if (scheduleChanged) await notifyAppointmentChange(data, user.id, "updated");
    if (data.companion_user_id && data.companion_user_id !== before.companion_user_id && !scheduleChanged) {
      await notifyAppointmentChange(data, user.id, "companion");
    }
  }
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(`/p/${patientId}/agenda/${apptId}`);
}

export async function setAppointmentStatus(patientId: string, apptId: string, status: AppointmentStatus) {
  const { supabase, full } = await requireMember(patientId);
  if (!full) return;
  await supabase.from("appointments").update({ status }).eq("id", apptId);
  revalidatePath(`/p/${patientId}`, "layout");
}

export async function deleteAppointment(patientId: string, apptId: string) {
  const { supabase, full } = await requireMember(patientId);
  if (!full) return;
  await supabase.from("appointments").delete().eq("id", apptId);
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(`/p/${patientId}/agenda`);
}

/* ------------------------------ Anotações ------------------------------ */

export async function addEntry(patientId: string, apptId: string, fd: FormData) {
  const { supabase, user } = await requireMember(patientId);
  const body = str(fd, "body");
  if (!body) return;
  const { error } = await supabase
    .from("appointment_entries")
    .insert({ appointment_id: apptId, patient_id: patientId, author_id: user.id, body });
  if (error) fail(`/p/${patientId}/agenda/${apptId}`, error.message);
  revalidatePath(`/p/${patientId}/agenda/${apptId}`);
}

export async function deleteEntry(patientId: string, apptId: string, entryId: string) {
  const { supabase } = await requireMember(patientId);
  await supabase.from("appointment_entries").delete().eq("id", entryId);
  revalidatePath(`/p/${patientId}/agenda/${apptId}`);
}

/* ------------------------------ Documentos ------------------------------ */

export async function deleteDocument(patientId: string, docId: string, back: string) {
  const { supabase, user, full } = await requireMember(patientId);
  const target = back.startsWith(`/p/${patientId}`) ? back : `/p/${patientId}/documentos`;
  const { data: doc } = await supabase
    .from("documents")
    .select("storage_path, uploaded_by")
    .eq("id", docId)
    .eq("patient_id", patientId)
    .single();
  if (!doc) fail(target, "Documento não encontrado.");
  if (!full && doc.uploaded_by !== user.id) fail(target, "Você só pode excluir documentos que você mesmo enviou.");

  // Apaga o arquivo primeiro (a permissão do Storage depende do registro existir)
  const { error: stErr } = await supabase.storage.from("documents").remove([doc.storage_path]);
  if (stErr) fail(target, "Não foi possível excluir o arquivo. Tente de novo.");
  const { error } = await supabase.from("documents").delete().eq("id", docId);
  if (error) fail(target, "Não foi possível excluir o documento.");

  revalidatePath(`/p/${patientId}`, "layout");
  redirect(target);
}

/* --------------------------- Família e convites --------------------------- */

export async function createInvitation(patientId: string, fd: FormData) {
  const { supabase, owner } = await requireMember(patientId);
  const back = `/p/${patientId}/familia`;
  if (!owner) fail(back, "Somente o administrador pode convidar.");
  const email = str(fd, "email")?.toLowerCase();
  const role = (str(fd, "role") ?? "family") as MemberRole;
  if (!email || role === "owner") fail(back, "Dados do convite inválidos.");
  if (!str(fd, "full_name")) fail(back, "Informe o nome da pessoa convidada.");
  const { data, error } = await supabase
    .from("invitations")
    .insert({ patient_id: patientId, email, role, relationship: str(fd, "relationship"), full_name: str(fd, "full_name") })
    .select("token")
    .single();
  if (error || !data) fail(back, error?.message ?? "Erro ao criar convite.");
  revalidatePath(back);
  redirect(`${back}?convite=${data.token}`);
}

export async function revokeInvitation(patientId: string, invId: string) {
  const { supabase, owner } = await requireMember(patientId);
  if (!owner) return;
  await supabase.from("invitations").delete().eq("id", invId);
  revalidatePath(`/p/${patientId}/familia`);
}

export async function changeMemberRole(patientId: string, userId: string, fd: FormData) {
  const { supabase, owner, user } = await requireMember(patientId);
  if (!owner || userId === user.id) return;
  const role = str(fd, "role") as MemberRole | null;
  if (!role) return;
  await supabase.from("patient_members").update({ role }).eq("patient_id", patientId).eq("user_id", userId);
  revalidatePath(`/p/${patientId}/familia`);
}

export async function updateMember(patientId: string, userId: string, fd: FormData) {
  const { supabase, owner } = await requireMember(patientId);
  const back = `/p/${patientId}/familia`;
  if (!owner) fail(back, "Somente o administrador pode editar participantes.");
  const full_name = str(fd, "full_name");
  if (!full_name) fail(back, "Informe o nome.");
  const { error } = await supabase.rpc("admin_update_member", {
    p_patient: patientId,
    p_user: userId,
    p_full_name: full_name,
    p_relationship: str(fd, "relationship") ?? "",
    p_phone: str(fd, "phone") ?? "",
  });
  if (error) fail(back, error.message.includes("admin_update_member") ? "Rode a migração 0006_nomes_membros.sql no Supabase." : error.message);
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(back);
}

export async function setSimpleMode(patientId: string, userId: string, on: boolean) {
  const { supabase, owner } = await requireMember(patientId);
  const back = `/p/${patientId}/familia`;
  if (!owner) fail(back, "Somente o administrador pode mudar o modo simples.");
  const { error } = await supabase.rpc("set_member_simple_mode", { p_patient: patientId, p_user: userId, p_simple: on });
  if (error) fail(back, error.message.includes("set_member_simple_mode") ? "Rode a migração 0008_modo_simples.sql no Supabase." : error.message);
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(back);
}

export async function removeMember(patientId: string, userId: string) {
  const { supabase, owner, user } = await requireMember(patientId);
  if (!owner && userId !== user.id) return;
  if (owner && userId === user.id) {
    const { count } = await supabase
      .from("patient_members")
      .select("*", { count: "exact", head: true })
      .eq("patient_id", patientId)
      .eq("role", "owner");
    if ((count ?? 0) <= 1) fail(`/p/${patientId}/familia`, "Defina outro administrador antes de sair.");
  }
  await supabase.from("patient_members").delete().eq("patient_id", patientId).eq("user_id", userId);
  revalidatePath(`/p/${patientId}/familia`);
  if (userId === user.id) redirect("/");
}

/* ------------------------------ Áudios ------------------------------ */

export async function applyRecording(
  patientId: string,
  apptId: string,
  recordingId: string,
  mode: "consulta" | "anotacao",
  fd: FormData,
) {
  const { supabase, user, full } = await requireMember(patientId);
  const back = `/p/${patientId}/agenda/${apptId}`;
  const summary = str(fd, "summary");
  const nextSteps = str(fd, "next_steps");
  if (!summary && !nextSteps) fail(back, "O resumo está vazio.");

  if (mode === "consulta") {
    if (!full) fail(back, "Só familiares podem alterar o resumo da consulta. Salve como anotação.");
    const { error } = await supabase
      .from("appointments")
      .update({ summary, next_steps: nextSteps })
      .eq("id", apptId)
      .eq("patient_id", patientId);
    if (error) fail(back, error.message);
  } else {
    const body = ["🎙️ Resumo do áudio da consulta", summary, nextSteps ? `Próximos passos:\n${nextSteps}` : null]
      .filter(Boolean)
      .join("\n\n");
    const { error } = await supabase
      .from("appointment_entries")
      .insert({ appointment_id: apptId, patient_id: patientId, author_id: user.id, body });
    if (error) fail(back, error.message);
  }

  // Itens marcados do áudio viram pendências
  const picked = fd.getAll("pend").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n >= 0);
  let created = 0;
  if (full && picked.length) {
    const [{ data: recRow }, { data: appt }] = await Promise.all([
      supabase.from("recordings").select("suggested_points").eq("id", recordingId).eq("patient_id", patientId).maybeSingle(),
      supabase.from("appointments").select("professional, title").eq("id", apptId).maybeSingle(),
    ]);
    const points = ((recRow?.suggested_points ?? []) as { tipo: string; texto: string }[]).filter((_, i) => picked.includes(i));
    for (const p of points) {
      const kind = p.tipo === "medicamento" ? "comprar_remedio" : p.tipo === "exame" ? "agendar_exame" : p.tipo === "encaminhamento" || p.tipo === "retorno" ? "agendar_consulta" : null;
      if (!kind) continue;
      const text = p.texto.trim().slice(0, 160);
      try {
        await createPendingTask(supabase, patientId, user.id, {
          kind,
          title: p.tipo === "retorno" ? `Agendar retorno${appt?.professional ? ` com ${appt.professional}` : ""}` : defaultTitle(kind, text.split(/[,;(]/)[0].trim()),
          details: text,
          requested_by: appt?.professional ?? null,
          source: "consulta",
          source_appointment_id: apptId,
          specialty: p.tipo === "retorno" ? appt?.title ?? null : null,
          med_draft: kind === "comprar_remedio" ? { nome: text.split(/[,;(]/)[0].trim() } : null,
        });
        created++;
      } catch (e) {
        console.error("applyRecording pendência", (e as Error).message);
      }
    }
  }

  await supabase.from("recordings").update({ applied_at: new Date().toISOString() }).eq("id", recordingId);
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(created ? `${back}?ok=${encodeURIComponent(`${created} pendência${created > 1 ? "s" : ""} criada${created > 1 ? "s" : ""}.`)}` : back);
}

export async function deleteRecording(patientId: string, apptId: string, recordingId: string) {
  const { supabase, user, full } = await requireMember(patientId);
  const { data: rec } = await supabase
    .from("recordings")
    .select("storage_path, created_by")
    .eq("id", recordingId)
    .eq("patient_id", patientId)
    .single();
  if (!rec || (!full && rec.created_by !== user.id)) return;
  const { error: stErr } = await supabase.storage.from("documents").remove([rec.storage_path]);
  if (stErr) return;
  await supabase.from("recordings").delete().eq("id", recordingId);
  revalidatePath(`/p/${patientId}/agenda/${apptId}`);
}

/* ------------------------------ Remédios ------------------------------ */

/** Lê o formulário de remédio (MedicationForm). */
function medRowFrom(patientId: string, fd: FormData, back: string) {
  const name = str(fd, "name");
  if (!name) fail(back, "Informe o nome do remédio.");
  const asNeeded = fd.get("as_needed") === "on";
  const times = String(fd.get("times") ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t));
  if (!asNeeded && times.length === 0) fail(back, "Informe ao menos um horário (ou marque 'se necessário').");
  const days = String(fd.get("days") ?? "")
    .split(",")
    .map((d) => Number(d))
    .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  const continuous = fd.get("continuous") === "on";

  return {
    patient_id: patientId,
    name,
    dosage: str(fd, "dosage"),
    instructions: str(fd, "instructions"),
    reason: str(fd, "reason"),
    prescriber: str(fd, "prescriber"),
    times: asNeeded ? [] : [...new Set(times)].sort(),
    days_of_week: days.length === 0 || days.length === 7 ? null : [...new Set(days)].sort(),
    start_date: str(fd, "start_date"),
    end_date: continuous ? null : str(fd, "end_date"),
    as_needed: asNeeded,
    notify: fd.get("notify") === "on",
  };
}

export async function saveMedication(patientId: string, medId: string | null, fd: FormData) {
  const { supabase, full } = await requireMember(patientId);
  const back = medId ? `/p/${patientId}/remedios/${medId}` : `/p/${patientId}/remedios/novo`;
  if (!full) fail(`/p/${patientId}/remedios`, "Só familiares podem cadastrar remédios.");

  const row = medRowFrom(patientId, fd, back);
  const q = medId
    ? supabase.from("medications").update(row).eq("id", medId).eq("patient_id", patientId)
    : supabase.from("medications").insert(row);
  const { error } = await q;
  if (error) fail(back, error.message);
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(`/p/${patientId}/remedios`);
}

export async function setMedicationActive(patientId: string, medId: string, active: boolean) {
  const { supabase, full } = await requireMember(patientId);
  if (!full) return;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  await supabase
    .from("medications")
    .update(active ? { active: true, end_date: null } : { active: false, end_date: today })
    .eq("id", medId)
    .eq("patient_id", patientId);
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(`/p/${patientId}/remedios`);
}

export async function deleteMedication(patientId: string, medId: string) {
  const { supabase, full } = await requireMember(patientId);
  if (!full) return;
  await supabase.from("medications").delete().eq("id", medId).eq("patient_id", patientId);
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(`/p/${patientId}/remedios`);
}

export async function markDose(patientId: string, medId: string, scheduledISO: string, status: "tomado" | "pulado" | "desfazer") {
  const { supabase, user } = await requireMember(patientId);
  if (status === "desfazer") {
    await supabase.from("medication_doses").delete().eq("medication_id", medId).eq("scheduled_for", scheduledISO);
  } else {
    await supabase.from("medication_doses").upsert(
      { medication_id: medId, patient_id: patientId, scheduled_for: scheduledISO, status, recorded_by: user.id, recorded_at: new Date().toISOString() },
      { onConflict: "medication_id,scheduled_for" },
    );
  }
  revalidatePath(`/p/${patientId}`, "layout");
}

export async function setMyMedAlerts(patientId: string, on: boolean) {
  const { supabase } = await requireMember(patientId);
  await supabase.rpc("set_med_alerts", { p_patient: patientId, p_on: on });
  revalidatePath(`/p/${patientId}/remedios`);
}

// ---------------------------------------------------------------------------
// Diário de saúde

export async function createJournalEntry(patientId: string, fd: FormData) {
  const { supabase, user } = await requireMember(patientId);
  const back = `/p/${patientId}/diario`;
  const body = str(fd, "body");
  if (!body) fail(back, "Escreva ou fale o relato.");
  const occurred = fromLocalInput(str(fd, "occurred_at"));
  const source = str(fd, "source");
  const row = {
    patient_id: patientId,
    author_id: user.id,
    body: body.slice(0, 4000),
    mood: cleanMood(str(fd, "mood")),
    symptoms: cleanList(fd.getAll("symptoms").map(String).concat(cleanList(str(fd, "symptoms_other") ?? ""))).map((s) => s.toLowerCase()),
    intensity: cleanIntensity(str(fd, "intensity")),
    meds_taken: cleanList(str(fd, "meds_taken") ?? ""),
    source: source === "voz" ? "voz" : "texto",
    ...(occurred && new Date(occurred).getTime() <= Date.now() + 5 * 60_000 ? { occurred_at: occurred } : {}),
  };
  const { data, error } = await supabase.from("journal_entries").insert(row).select("id, patient_id, body, mood, symptoms, intensity, meds_taken").single();
  if (error || !data) fail(back, error?.message.includes("journal_entries") ? "Rode a migração 0007_diario.sql no Supabase." : (error?.message ?? "Não foi possível salvar."));
  await notifyJournalEntry(data, user.id);
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(`${back}?salvo=1`);
}

export async function deleteJournalEntry(patientId: string, entryId: string) {
  const { supabase } = await requireMember(patientId);
  const back = `/p/${patientId}/diario`;
  const { data, error } = await supabase.from("journal_entries").delete().eq("id", entryId).eq("patient_id", patientId).select("id");
  if (error || !data?.length) fail(back, "Só quem escreveu (ou o administrador) pode apagar este relato.");
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(back);
}

// ---------------------------------------------------------------------------
// Emergência

/** Chamado pelo botão (cliente). Devolve o id do alerta em vez de redirecionar. */
export async function sendEmergency(patientId: string, loc: Loc) {
  const { supabase, user } = await requireMember(patientId);
  try {
    const r = await triggerEmergency(supabase, patientId, user.id, loc);
    return { ok: true as const, ...r };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

export async function acknowledgeEmergency(patientId: string, alertId: string) {
  const { supabase, user } = await requireMember(patientId);
  const back = `/p/${patientId}/emergencia/${alertId}`;
  try {
    await ackEmergency(supabase, patientId, alertId, user.id);
  } catch (e) {
    fail(back, (e as Error).message);
  }
  revalidatePath(back);
  redirect(back);
}

export async function closeEmergency(patientId: string, alertId: string) {
  const { supabase, user } = await requireMember(patientId);
  const back = `/p/${patientId}/emergencia/${alertId}`;
  try {
    await resolveEmergency(supabase, patientId, alertId, user.id);
  } catch (e) {
    fail(back, (e as Error).message);
  }
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(back);
}

// ---------------------------------------------------------------------------
// Contatos de saúde

export async function saveContact(patientId: string, contactId: string | null, fd: FormData) {
  const { supabase, full } = await requireMember(patientId);
  const back = contactId ? `/p/${patientId}/contatos/${contactId}` : `/p/${patientId}/contatos/novo`;
  if (!full) fail(back, "Sem permissão para cadastrar contatos.");
  const name = str(fd, "name");
  if (!name) fail(back, "Informe o nome.");
  const kind = str(fd, "kind");
  const row = {
    kind: isKind(kind) ? kind : "outro",
    name: name.slice(0, 160),
    specialty: str(fd, "specialty"),
    phone: str(fd, "phone"),
    whatsapp: str(fd, "whatsapp"),
    email: str(fd, "email")?.toLowerCase() ?? null,
    address: str(fd, "address"),
    website: str(fd, "website"),
    notes: str(fd, "notes"),
  };
  const q = contactId
    ? supabase.from("care_contacts").update(row).eq("id", contactId).eq("patient_id", patientId).select("id").single()
    : supabase.from("care_contacts").insert({ ...row, patient_id: patientId }).select("id").single();
  const { data, error } = await q;
  if (error || !data) fail(back, error?.message.includes("care_contacts") ? "Rode a migração 0010_contatos.sql no Supabase." : (error?.message ?? "Não foi possível salvar."));
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(`/p/${patientId}/contatos#c-${data.id}`);
}

export async function deleteContact(patientId: string, contactId: string) {
  const { supabase, full } = await requireMember(patientId);
  if (!full) fail(`/p/${patientId}/contatos`, "Sem permissão.");
  await supabase.from("care_contacts").delete().eq("id", contactId).eq("patient_id", patientId);
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(`/p/${patientId}/contatos`);
}

/* ------------------------------ Pendências ------------------------------ */

const pendBase = (patientId: string) => `/p/${patientId}/pendencias`;

export async function createPending(patientId: string, fd: FormData) {
  const { supabase, user, full } = await requireMember(patientId);
  const back = `${pendBase(patientId)}/nova`;
  if (!full) fail(pendBase(patientId), "Sem permissão.");
  const kind = str(fd, "kind");
  if (!isPendingKind(kind)) fail(back, "Escolha o tipo da pendência.");
  const what = str(fd, "what") ?? "";
  const title = str(fd, "title") ?? defaultTitle(kind, what);
  if (!title) fail(back, kind === "comprar_remedio" ? "Informe o nome do remédio." : "Diga o que precisa ser feito.");
  const times = String(fd.get("horarios") ?? "")
    .split(/[,;\s]+/)
    .map((t) => t.trim().replace(/^(\d)(:\d\d)$/, "0$1$2").replace(/^(\d{1,2})h$/, (_, h) => `${h.padStart(2, "0")}:00`))
    .filter(Boolean);
  let task: PendingTask;
  try {
    task = await createPendingTask(supabase, patientId, user.id, {
      kind,
      title,
      details: str(fd, "details"),
      specialty: str(fd, "specialty"),
      requested_by: str(fd, "requested_by"),
      due_date: str(fd, "due_date"),
      source_appointment_id: str(fd, "source_appointment_id"),
      med_draft:
        kind === "comprar_remedio"
          ? {
              nome: what || title.replace(/^comprar\s+/i, ""),
              dose: str(fd, "dose") ?? undefined,
              como_tomar: str(fd, "como_tomar") ?? undefined,
              receitado_por: str(fd, "requested_by") ?? undefined,
              horarios: times,
              duracao_dias: Number(str(fd, "duracao_dias")) || null,
              se_necessario: fd.get("se_necessario") === "on",
            }
          : null,
    });
  } catch (e) {
    fail(back, (e as Error).message);
  }
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(`${pendBase(patientId)}/${task.id}?ok=criada`);
}

/** "Eu cuido disso" / "Soltar". */
export async function assumePending(patientId: string, taskId: string, take: boolean) {
  const { supabase, user, full } = await requireMember(patientId);
  if (!full) fail(pendBase(patientId), "Sem permissão.");
  const { error } = await supabase
    .from("pending_tasks")
    .update(take ? { assigned_to: user.id, assigned_at: new Date().toISOString() } : { assigned_to: null, assigned_at: null })
    .eq("id", taskId)
    .eq("patient_id", patientId);
  if (error) fail(`${pendBase(patientId)}/${taskId}`, error.message);
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(`${pendBase(patientId)}/${taskId}`);
}

/** Resolver sem formulário: "feito", "não vou fazer" ou reposição de remédio já cadastrado. */
export async function resolvePendingSimple(patientId: string, taskId: string, resolution: PendingResolution, fd: FormData) {
  const { supabase, user, full } = await requireMember(patientId);
  const back = `${pendBase(patientId)}/${taskId}`;
  if (!full) fail(back, "Sem permissão.");
  if (!["feito", "nao_fara", "comprado", "ja_tinha"].includes(resolution)) fail(back, "Opção inválida.");
  try {
    const t = await closePendingTask(supabase, patientId, taskId, user.id, resolution, { note: str(fd, "note") });
    // Reposição de remédio que já está na rotina: garante que continua ativo
    if (t.medication_id && (resolution === "comprado" || resolution === "ja_tinha")) {
      await supabase.from("medications").update({ active: true }).eq("id", t.medication_id).eq("patient_id", patientId);
    }
  } catch (e) {
    fail(back, (e as Error).message);
  }
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(`${back}?ok=resolvida`);
}

/** "Comprei" / "Já tenho em casa": cadastra o remédio na rotina e fecha a pendência. */
export async function resolvePurchase(patientId: string, taskId: string, resolution: "comprado" | "ja_tinha", fd: FormData) {
  const { supabase, user, full } = await requireMember(patientId);
  const back = `${pendBase(patientId)}/${taskId}/comprei${resolution === "ja_tinha" ? "?como=ja_tinha" : ""}`;
  if (!full) fail(pendBase(patientId), "Sem permissão.");
  const row = medRowFrom(patientId, fd, back);
  const { data: med, error } = await supabase.from("medications").insert(row).select("id, name, notify, as_needed").single();
  if (error || !med) fail(back, error?.message ?? "Não foi possível cadastrar o remédio.");
  try {
    await closePendingTask(supabase, patientId, taskId, user.id, resolution, {
      medication_id: med.id,
      pushExtra: `${med.name} entrou na rotina de remédios.`,
    });
  } catch (e) {
    await supabase.from("medications").delete().eq("id", med.id); // outra pessoa já resolveu: desfaz
    fail(`${pendBase(patientId)}/${taskId}`, (e as Error).message);
  }
  // Quem confirmou passa a receber os alertas de horário
  if (med.notify && !med.as_needed) {
    const { data: me } = await supabase.from("patient_members").select("med_alerts").eq("patient_id", patientId).eq("user_id", user.id).single();
    if (me && !me.med_alerts) await supabase.rpc("set_med_alerts", { p_patient: patientId, p_on: true });
  }
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(`/p/${patientId}/remedios?ok=${encodeURIComponent(`${med.name} entrou na rotina.`)}`);
}

/** "Agendei": cria o compromisso na agenda e fecha a pendência. */
export async function resolveSchedule(patientId: string, taskId: string, fd: FormData) {
  const { supabase, user, full } = await requireMember(patientId);
  const back = `${pendBase(patientId)}/${taskId}/agendei`;
  if (!full) fail(pendBase(patientId), "Sem permissão.");
  const row = apptRowFrom(patientId, fd, back);
  const { data: appt, error } = await supabase.from("appointments").insert(row).select("id, title, starts_at").single();
  if (error || !appt) fail(back, error?.message ?? "Não foi possível agendar.");
  try {
    await closePendingTask(supabase, patientId, taskId, user.id, "agendado", { result_appointment_id: appt.id });
  } catch (e) {
    await supabase.from("appointments").delete().eq("id", appt.id);
    fail(`${pendBase(patientId)}/${taskId}`, (e as Error).message);
  }
  // O push do novo compromisso sai do trigger appointments_push_new (0005).
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(`/p/${patientId}/agenda/${appt.id}`);
}

/** Silencia (ou reativa) os lembretes de uma pendência que continua aberta. */
export async function mutePending(patientId: string, taskId: string, mute: boolean) {
  const { supabase, user, full } = await requireMember(patientId);
  const back = `${pendBase(patientId)}/${taskId}`;
  if (!full) fail(back, "Sem permissão.");
  const { error } = await supabase
    .from("pending_tasks")
    .update(mute ? { muted_at: new Date().toISOString(), muted_by: user.id } : { muted_at: null, muted_by: null })
    .eq("id", taskId)
    .eq("patient_id", patientId)
    .eq("status", "aberta");
  if (error) fail(back, error.message.includes("muted_at") ? "Rode a migração 0014_silenciar_pendencia.sql no Supabase." : error.message);
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(`${back}?ok=${mute ? "silenciada" : "reativada"}`);
}

export async function reopenPending(patientId: string, taskId: string) {
  const { supabase, full } = await requireMember(patientId);
  const back = `${pendBase(patientId)}/${taskId}`;
  if (!full) fail(back, "Sem permissão.");
  const { error } = await supabase.from("pending_tasks").update({ status: "aberta", resolution_note: null }).eq("id", taskId).eq("patient_id", patientId);
  if (error) fail(back, error.message);
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(back);
}

export async function deletePending(patientId: string, taskId: string) {
  const { supabase } = await requireMember(patientId);
  const { data, error } = await supabase.from("pending_tasks").delete().eq("id", taskId).eq("patient_id", patientId).select("id");
  if (error || !data?.length) fail(`${pendBase(patientId)}/${taskId}`, "Só quem criou ou o administrador pode apagar.");
  revalidatePath(`/p/${patientId}`, "layout");
  redirect(pendBase(patientId));
}

/* ------------------------------ Notificações ------------------------------ */

export async function markNotificationsRead(patientId: string, ids?: string[]) {
  const { supabase, user } = await requireMember(patientId);
  let q = supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", user.id).eq("patient_id", patientId).is("read_at", null);
  if (ids?.length) q = q.in("id", ids.slice(0, 200));
  await q;
}

export async function clearReadNotifications(patientId: string) {
  const { supabase, user } = await requireMember(patientId);
  await supabase.from("notifications").delete().eq("user_id", user.id).eq("patient_id", patientId).not("read_at", "is", null);
  revalidatePath(`/p/${patientId}/notificacoes`);
}

/** Liga/desliga avisos de pendências de uma pessoa (o administrador para qualquer um; cada um para si). */
export async function setNotifyPending(patientId: string, userId: string, on: boolean) {
  const { supabase } = await requireMember(patientId);
  const back = `/p/${patientId}/familia`;
  const { error } = await supabase.rpc("set_member_notify_pending", { p_patient: patientId, p_user: userId, p_on: on });
  if (error) fail(back, error.message.includes("set_member_notify_pending") ? "Rode a migração 0011_pendencias_notificacoes.sql no Supabase." : error.message);
  revalidatePath(back);
  redirect(back);
}

/** Família liga/desliga um tipo de aviso de uma pessoa (o paciente, ou a si mesma). */
export async function setMemberAlert(patientId: string, userId: string, kind: string, on: boolean) {
  const { supabase } = await requireMember(patientId);
  const back = `/p/${patientId}/familia`;
  const { error } = await supabase.rpc("set_member_alert", { p_patient: patientId, p_user: userId, p_kind: kind, p_on: on });
  if (error) fail(back, error.message.includes("set_member_alert") ? "Rode a migração 0012_alertas_paciente.sql no Supabase." : error.message);
  revalidatePath(back);
  redirect(`${back}#alertas-${userId}`);
}
