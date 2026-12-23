/**
 * Que avisos cada pessoa recebe. A família escolhe por quem tem o papel Paciente
 * (Família › Notificações do paciente); cada um pode mudar os próprios.
 */
export type AlertKind = "remedio" | "compromisso" | "lembrete" | "pendencia" | "relato" | "emergencia";

/** Tipos guardados em patient_members.notify_prefs (os outros têm coluna própria). */
export const PREF_KINDS = ["compromisso", "lembrete", "relato", "emergencia"] as const;
export type PrefKind = (typeof PREF_KINDS)[number];
export const isPrefKind = (k: string): k is PrefKind => (PREF_KINDS as readonly string[]).includes(k);

export const ALERT_OPTIONS: { kind: AlertKind; emoji: string; label: string; help: string }[] = [
  { kind: "remedio", emoji: "💊", label: "Hora do remédio", help: "Aviso no horário de cada dose." },
  { kind: "compromisso", emoji: "📅", label: "Consultas e exames agendados", help: "Quando alguém marca, remarca ou cancela." },
  { kind: "lembrete", emoji: "⏰", label: "Lembrete de consultas e exames", help: "Na véspera e 2 horas antes." },
  { kind: "pendencia", emoji: "📋", label: "Pendências", help: "Remédio para comprar, exame ou especialista para agendar (e o lembrete das 9h)." },
  { kind: "relato", emoji: "📓", label: "Relatos do diário", help: "Quando outra pessoa registra como o paciente está." },
  { kind: "emergencia", emoji: "🆘", label: "Emergência", help: "Quando outra pessoa aciona o botão de emergência." },
];

export type MemberAlerts = { role: string; med_alerts?: boolean | null; notify_pending?: boolean | null; notify_prefs?: Record<string, unknown> | null };

/**
 * Padrão quando ninguém escolheu.
 * Paciente: só hora do remédio, consultas/exames agendados e os lembretes deles.
 * Demais: recebem tudo.
 */
export function prefDefault(role: string, kind: PrefKind) {
  if (role === "patient") return kind === "compromisso" || kind === "lembrete";
  return true;
}

export function alertOn(m: MemberAlerts, kind: AlertKind) {
  if (kind === "remedio") return Boolean(m.med_alerts);
  if (kind === "pendencia") return m.role === "companion" ? false : m.role === "patient" ? m.notify_pending === true : m.notify_pending !== false;
  const v = m.notify_prefs?.[kind];
  return typeof v === "boolean" ? v : prefDefault(m.role, kind);
}
