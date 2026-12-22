/** Contatos de saúde: tipos, rótulos e links (ligar, WhatsApp, mapa). */

export type ContactKind = "medico" | "clinica" | "laboratorio" | "hospital" | "terapeuta" | "farmacia" | "outro";

export type CareContact = {
  id: string;
  patient_id: string;
  kind: ContactKind;
  name: string;
  specialty: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  address: string | null;
  website: string | null;
  notes: string | null;
};

export const CONTACT_KINDS: { value: ContactKind; label: string; plural: string; emoji: string }[] = [
  { value: "medico", label: "Médico(a)", plural: "Médicos", emoji: "🩺" },
  { value: "clinica", label: "Clínica", plural: "Clínicas", emoji: "🏥" },
  { value: "laboratorio", label: "Laboratório", plural: "Laboratórios", emoji: "🧪" },
  { value: "hospital", label: "Hospital", plural: "Hospitais", emoji: "🏨" },
  { value: "terapeuta", label: "Terapeuta", plural: "Terapeutas", emoji: "🧠" },
  { value: "farmacia", label: "Farmácia", plural: "Farmácias", emoji: "💊" },
  { value: "outro", label: "Outro", plural: "Outros", emoji: "📇" },
];

export const kindInfo = (k: string) => CONTACT_KINDS.find((c) => c.value === k) ?? CONTACT_KINDS.at(-1)!;
export const isKind = (v: unknown): v is ContactKind => CONTACT_KINDS.some((c) => c.value === v);

const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

export function telHref(phone: string | null | undefined) {
  const d = (phone ?? "").replace(/[^\d+]/g, "");
  return d.replace(/\D/g, "").length >= 8 ? `tel:${d}` : null;
}

/** WhatsApp: número brasileiro sem DDI ganha o 55. */
export function whatsHref(num: string | null | undefined) {
  let d = digits(num);
  if (d.length < 10) return null;
  if (d.length <= 11) d = `55${d}`;
  return `https://wa.me/${d}`;
}

export function mapHref(address: string | null | undefined) {
  return address?.trim() ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address.trim())}` : null;
}

export function siteHref(url: string | null | undefined) {
  const u = url?.trim();
  if (!u) return null;
  return /^https?:\/\//i.test(u) ? u : `https://${u}`;
}

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(dr|dra|doutor|doutora)\b\.?/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Acha o contato citado num texto (título, profissional ou local de uma consulta). */
export function findContact(contacts: CareContact[], ...texts: (string | null | undefined)[]) {
  const hay = norm(texts.filter(Boolean).join(" "));
  if (!hay) return null;
  let best: CareContact | null = null;
  for (const c of contacts) {
    const n = norm(c.name);
    if (n.length >= 4 && hay.includes(n) && (!best || n.length > norm(best.name).length)) best = c;
  }
  return best;
}
