import { fromLocalInput } from "./dates";

export type Medication = {
  id: string;
  patient_id: string;
  name: string;
  dosage: string | null;
  instructions: string | null;
  reason: string | null;
  prescriber: string | null;
  times: string[];
  days_of_week: number[] | null;
  start_date: string | null;
  end_date: string | null;
  as_needed: boolean;
  notify: boolean;
  active: boolean;
};

export type DoseLog = { medication_id: string; scheduled_for: string; status: "tomado" | "pulado"; recorded_at: string; recorder?: { full_name: string | null; email: string | null } | null };

export const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

/** Dia da semana (0=dom) de uma data "AAAA-MM-DD". */
export const dowOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

export function takesOnDay(m: Medication, day: string) {
  if (!m.active || m.as_needed) return false;
  if (m.start_date && day < m.start_date) return false;
  if (m.end_date && day > m.end_date) return false;
  if (m.days_of_week && m.days_of_week.length && !m.days_of_week.includes(dowOf(day))) return false;
  return true;
}

/** Doses previstas num dia (horário de Brasília), em ordem. */
export function dosesForDay(meds: Medication[], day: string) {
  return meds
    .filter((m) => takesOnDay(m, day))
    .flatMap((m) => [...m.times].sort().map((time) => ({ med: m, time, scheduledISO: fromLocalInput(`${day}T${time}`)! })))
    .sort((a, b) => a.scheduledISO.localeCompare(b.scheduledISO));
}

export function scheduleLabel(m: Medication) {
  if (m.as_needed) return "Se necessário";
  const times = [...m.times].sort().join(", ") || "sem horário";
  const days =
    !m.days_of_week || m.days_of_week.length === 0 || m.days_of_week.length === 7
      ? "todos os dias"
      : [...m.days_of_week].sort().map((d) => WEEKDAYS[d]).join(", ");
  return `${times} · ${days}`;
}

/** "HH:MM" válido? */
export const isTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

/** Gera horários a cada N horas a partir de um horário inicial. */
export function everyNHours(first: string, hours: number) {
  if (!isTime(first) || !(hours > 0 && hours <= 24)) return [];
  const [h, m] = first.split(":").map(Number);
  const out: string[] = [];
  for (let k = 0; k * hours < 24; k++) {
    const total = (h * 60 + m + k * hours * 60) % (24 * 60);
    out.push(`${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`);
  }
  return [...new Set(out)].sort();
}
