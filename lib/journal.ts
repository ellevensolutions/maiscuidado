/** Diário de saúde: rótulos e tipos compartilhados (cliente e servidor). */

export type Intensity = "leve" | "moderada" | "forte";

export type JournalEntry = {
  id: string;
  patient_id: string;
  author_id: string | null;
  occurred_at: string;
  body: string;
  mood: number | null;
  symptoms: string[];
  intensity: Intensity | null;
  meds_taken: string[];
  source: "texto" | "voz" | "assistente";
  created_at: string;
  author?: { full_name: string | null; email: string | null } | null;
};

export const MOODS: { value: number; emoji: string; label: string }[] = [
  { value: 1, emoji: "😣", label: "Muito mal" },
  { value: 2, emoji: "🙁", label: "Mal" },
  { value: 3, emoji: "😐", label: "Mais ou menos" },
  { value: 4, emoji: "🙂", label: "Bem" },
  { value: 5, emoji: "😄", label: "Muito bem" },
];

export const moodOf = (v: number | null | undefined) => MOODS.find((m) => m.value === v) ?? null;

export const INTENSITIES: { value: Intensity; label: string }[] = [
  { value: "leve", label: "Leve" },
  { value: "moderada", label: "Moderada" },
  { value: "forte", label: "Forte" },
];

/** Sugestões de sintomas (a pessoa pode escrever outros). */
export const SYMPTOM_SUGGESTIONS = [
  "tontura",
  "dor",
  "dor de cabeça",
  "náusea",
  "cansaço",
  "falta de ar",
  "insônia",
  "ansiedade",
  "tristeza",
  "falta de apetite",
  "queda",
  "febre",
  "pressão alta",
  "confusão",
];

export const JOURNAL_SELECT = "*, author:profiles!journal_entries_author_id_fkey(full_name, email)";

export function cleanList(v: unknown, max = 12): string[] {
  const arr = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,;\n]/) : [];
  const out: string[] = [];
  for (const x of arr) {
    const s = String(x ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
    if (s && !out.some((o) => o.toLowerCase() === s.toLowerCase())) out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

export function cleanMood(v: unknown): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
}

export function cleanIntensity(v: unknown): Intensity | null {
  return v === "leve" || v === "moderada" || v === "forte" ? v : null;
}

/** Uma linha curta para push e para o contexto do assistente. */
export function journalLine(e: Pick<JournalEntry, "body" | "mood" | "symptoms" | "intensity" | "meds_taken">) {
  const m = moodOf(e.mood);
  const parts = [
    m ? `${m.emoji} ${m.label}` : null,
    e.symptoms.length ? `${e.symptoms.join(", ")}${e.intensity ? ` (${e.intensity})` : ""}` : e.intensity ? `intensidade ${e.intensity}` : null,
    e.meds_taken.length ? `tomou ${e.meds_taken.join(", ")}` : null,
  ].filter(Boolean);
  return parts.join(" · ");
}
