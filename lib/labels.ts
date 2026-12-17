import type { AppointmentKind, AppointmentStatus, DocumentCategory, MemberRole } from "./types";

export const ROLE_LABEL: Record<MemberRole, string> = {
  owner: "Administrador",
  family: "Familiar",
  patient: "Paciente",
  companion: "Acompanhante / cuidador",
};

export const ROLE_HELP: Record<Exclude<MemberRole, "owner">, string> = {
  family: "Vê e edita todo o prontuário, agenda e documentos.",
  patient: "O próprio paciente: vê e edita tudo.",
  companion: "Vê só as consultas em que for o acompanhante; pode anotar e anexar documentos nelas.",
};

export const KIND_LABEL: Record<AppointmentKind, string> = {
  consulta: "Consulta",
  exame: "Exame",
  retorno: "Retorno",
  procedimento: "Procedimento",
  terapia: "Terapia",
  outro: "Outro",
};

export const KIND_EMOJI: Record<AppointmentKind, string> = {
  consulta: "🩺",
  exame: "🧪",
  retorno: "🔁",
  procedimento: "🏥",
  terapia: "🧘",
  outro: "📌",
};

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  agendado: "Agendado",
  realizado: "Realizado",
  cancelado: "Cancelado",
};

export const CATEGORY_LABEL: Record<DocumentCategory, string> = {
  exame: "Resultado de exame",
  laudo: "Laudo",
  relatorio: "Relatório médico",
  pedido_medico: "Pedido médico",
  receita: "Receita",
  atestado: "Atestado",
  outro: "Outro",
};

export function personName(p?: { full_name: string | null; email: string | null } | null) {
  return p?.full_name || p?.email || "—";
}
