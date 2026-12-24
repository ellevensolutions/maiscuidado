/**
 * Pendências: o que o médico pediu e alguém da família precisa resolver.
 * Funções puras (servidor e navegador).
 */
import type { Medication } from "./meds";

export type PendingKind = "comprar_remedio" | "agendar_exame" | "agendar_consulta" | "outro";
export type PendingStatus = "aberta" | "resolvida" | "cancelada";
export type PendingResolution = "comprado" | "ja_tinha" | "agendado" | "feito" | "nao_fara";
export type PendingSource = "manual" | "receita" | "consulta" | "assistente";

/** Posologia guardada até a compra; vira o remédio na rotina ao confirmar "comprei". */
export type MedDraft = {
  nome?: string;
  dose?: string;
  como_tomar?: string;
  para_que?: string;
  receitado_por?: string;
  horarios?: string[];
  dias_semana?: number[];
  duracao_dias?: number | null;
  se_necessario?: boolean;
};

export type PendingTask = {
  id: string;
  patient_id: string;
  kind: PendingKind;
  title: string;
  details: string | null;
  specialty: string | null;
  requested_by: string | null;
  source: PendingSource;
  source_appointment_id: string | null;
  source_document_id: string | null;
  med_draft: MedDraft | null;
  medication_id: string | null;
  due_date: string | null;
  status: PendingStatus;
  assigned_to: string | null;
  assigned_at: string | null;
  resolution: PendingResolution | null;
  resolution_note: string | null;
  result_appointment_id: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  last_reminded_on: string | null;
  muted_at?: string | null;
  muted_by?: string | null;
  created_by: string | null;
  created_at: string;
};

export const PENDING_KINDS: PendingKind[] = ["comprar_remedio", "agendar_exame", "agendar_consulta", "outro"];

export const PENDING_INFO: Record<PendingKind, { emoji: string; label: string; short: string; done: string; doneVerb: string }> = {
  comprar_remedio: { emoji: "💊", label: "Comprar remédio", short: "Comprar", done: "Comprado", doneVerb: "Comprei" },
  agendar_exame: { emoji: "🧪", label: "Agendar exame", short: "Agendar exame", done: "Agendado", doneVerb: "Agendei" },
  agendar_consulta: { emoji: "🩺", label: "Agendar especialista", short: "Agendar consulta", done: "Agendado", doneVerb: "Agendei" },
  outro: { emoji: "📌", label: "Outra providência", short: "Resolver", done: "Feito", doneVerb: "Feito" },
};

export const RESOLUTION_LABEL: Record<PendingResolution, string> = {
  comprado: "Comprado",
  ja_tinha: "Já tinha em casa",
  agendado: "Agendado",
  feito: "Feito",
  nao_fara: "Não vai fazer",
};

export const isPendingKind = (v: unknown): v is PendingKind => typeof v === "string" && (PENDING_KINDS as string[]).includes(v);

/** Exames e especialistas abertos há tanto tempo ganham destaque no lembrete. */
export const ESCALATE_AFTER_DAYS = 3;

const DAY = 864e5;
export const todayBR = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);

/** Dias inteiros desde a criação (no fuso de Brasília). */
export function daysOpen(createdAt: string, now = new Date()) {
  const a = Date.parse(`${todayBR(new Date(createdAt))}T12:00:00Z`);
  const b = Date.parse(`${todayBR(now)}T12:00:00Z`);
  return Math.max(0, Math.round((b - a) / DAY));
}

export function isEscalated(t: Pick<PendingTask, "kind" | "created_at" | "due_date">, now = new Date()) {
  if (t.due_date && t.due_date < todayBR(now)) return true;
  if (t.kind === "agendar_exame" || t.kind === "agendar_consulta") return daysOpen(t.created_at, now) >= ESCALATE_AFTER_DAYS;
  return false;
}

export function openForLabel(createdAt: string, now = new Date()) {
  const d = daysOpen(createdAt, now);
  return d === 0 ? "aberta hoje" : d === 1 ? "aberta ontem" : `aberta há ${d} dias`;
}

/** Linha curta para listas e para o push. */
export function pendingLine(t: Pick<PendingTask, "kind" | "title" | "created_at" | "due_date">, now = new Date()) {
  const esc = isEscalated(t, now);
  return `${PENDING_INFO[t.kind].emoji} ${t.title}${esc ? ` — ${openForLabel(t.created_at, now)} ⚠️` : ""}`;
}

/** Limpa a posologia vinda do formulário ou do assistente. */
export function cleanDraft(v: unknown): MedDraft | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const s = (k: string) => (typeof o[k] === "string" && (o[k] as string).trim() ? (o[k] as string).trim().slice(0, 300) : undefined);
  const times = Array.isArray(o.horarios)
    ? [...new Set((o.horarios as unknown[]).map((t) => String(t).trim()).filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)))].sort()
    : undefined;
  const days = Array.isArray(o.dias_semana)
    ? [...new Set((o.dias_semana as unknown[]).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
    : undefined;
  const dur = Number(o.duracao_dias);
  const d: MedDraft = {
    nome: s("nome"),
    dose: s("dose"),
    como_tomar: s("como_tomar"),
    para_que: s("para_que"),
    receitado_por: s("receitado_por"),
    horarios: times?.length ? times : undefined,
    dias_semana: days?.length && days.length < 7 ? days : undefined,
    duracao_dias: Number.isInteger(dur) && dur > 0 && dur <= 3650 ? dur : undefined,
    se_necessario: o.se_necessario === true ? true : undefined,
  };
  const clean = Object.fromEntries(Object.entries(d).filter(([, x]) => x !== undefined)) as MedDraft;
  return Object.keys(clean).length ? clean : null;
}

/** Data "AAAA-MM-DD" somando dias. */
export function addDays(day: string, n: number) {
  const t = Date.parse(`${day}T12:00:00Z`) + n * DAY;
  return new Date(t).toISOString().slice(0, 10);
}

/** Valores iniciais do formulário de remédio ao confirmar a compra. */
export function medFromDraft(t: Pick<PendingTask, "title" | "med_draft" | "requested_by">, startDay: string): Partial<Medication> {
  const d = t.med_draft ?? {};
  const name = d.nome || t.title.replace(/^comprar\s+/i, "").trim() || t.title;
  return {
    name,
    dosage: d.dose ?? null,
    instructions: d.como_tomar ?? null,
    reason: d.para_que ?? null,
    prescriber: d.receitado_por ?? t.requested_by ?? null,
    times: d.se_necessario ? [] : d.horarios ?? [],
    days_of_week: d.dias_semana ?? null,
    start_date: startDay,
    end_date: d.duracao_dias ? addDays(startDay, d.duracao_dias - 1) : null,
    as_needed: Boolean(d.se_necessario),
    notify: true,
  };
}

/** Resumo da posologia para mostrar no cartão. */
export function draftSummary(d: MedDraft | null) {
  if (!d) return "";
  const parts = [
    d.dose,
    d.como_tomar,
    d.se_necessario ? "se necessário" : d.horarios?.length ? d.horarios.join(", ") : null,
    d.duracao_dias ? `por ${d.duracao_dias} dias` : d.se_necessario ? null : "uso contínuo",
  ].filter(Boolean);
  return parts.join(" · ");
}

/** Título padrão a partir do tipo e do que foi pedido. */
export function defaultTitle(kind: PendingKind, what: string) {
  const w = what.trim();
  if (!w) return "";
  if (kind === "comprar_remedio") return /^comprar\b/i.test(w) ? w : `Comprar ${w}`;
  if (kind === "agendar_exame") return /^agendar\b/i.test(w) ? w : `Agendar ${w}`;
  if (kind === "agendar_consulta") return /^agendar\b/i.test(w) ? w : `Agendar consulta: ${w}`;
  return w;
}

/** Texto do lembrete diário (um por paciente). */
export function buildDigest(tasks: Pick<PendingTask, "kind" | "title" | "created_at" | "due_date">[], patientFirst: string, now = new Date()) {
  const urgent = tasks.filter((t) => isEscalated(t, now));
  const ordered = [...urgent, ...tasks.filter((t) => !isEscalated(t, now))];
  const lines = ordered.slice(0, 6).map((t) => pendingLine(t, now));
  if (ordered.length > 6) lines.push(`e mais ${ordered.length - 6}…`);
  const n = tasks.length;
  return {
    title: `${urgent.length ? "⚠️" : "📋"} ${n} pendência${n > 1 ? "s" : ""} em aberto — ${patientFirst}`,
    body: `${lines.join("\n")}\nToque para resolver.`,
  };
}
