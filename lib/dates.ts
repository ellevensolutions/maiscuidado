// O Brasil não adota horário de verão desde 2019; São Paulo = UTC-03:00.
export const APP_TZ = "America/Sao_Paulo";
const OFFSET = "-03:00";

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("pt-BR", { timeZone: APP_TZ, ...opts });

export function formatDateTime(iso: string) {
  return fmt({ weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}
export function formatDate(iso: string) {
  return fmt({ day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
}
export function formatDayHeader(iso: string) {
  return fmt({ weekday: "long", day: "2-digit", month: "long" }).format(new Date(iso));
}
export function formatTime(iso: string) {
  return fmt({ hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}
/** Data "pura" (YYYY-MM-DD) sem conversão de fuso */
export function formatPlainDate(d: string) {
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}
/** Chave do dia no fuso do app, para agrupar */
export function dayKey(iso: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: APP_TZ }).format(new Date(iso));
}
/** ISO -> valor para <input type="datetime-local"> no fuso do app */
export function toLocalInput(iso: string | null | undefined) {
  if (!iso) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
}
/** valor de <input type="datetime-local"> (fuso do app) -> ISO */
export function fromLocalInput(value: string | null | undefined) {
  if (!value) return null;
  return new Date(`${value}:00${OFFSET}`).toISOString();
}
export function ageFrom(birth: string | null) {
  if (!birth) return null;
  const b = new Date(birth + "T12:00:00");
  const now = new Date();
  let age = now.getFullYear() - b.getFullYear();
  if (now.getMonth() < b.getMonth() || (now.getMonth() === b.getMonth() && now.getDate() < b.getDate())) age--;
  return age;
}
