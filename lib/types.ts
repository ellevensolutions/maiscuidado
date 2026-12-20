export type MemberRole = "owner" | "family" | "patient" | "companion";
export type AppointmentKind = "consulta" | "exame" | "retorno" | "procedimento" | "terapia" | "outro";
export type AppointmentStatus = "agendado" | "realizado" | "cancelado";
export type DocumentCategory = "exame" | "laudo" | "relatorio" | "pedido_medico" | "receita" | "atestado" | "outro";

export type Patient = {
  id: string;
  full_name: string;
  birth_date: string | null;
  blood_type: string | null;
  allergies: string | null;
  chronic_conditions: string | null;
  medications: string | null;
  health_plan: string | null;
  health_plan_number: string | null;
  emergency_notes: string | null;
};

export type ProfileLite = { full_name: string | null; email: string | null; phone?: string | null };

export type Member = {
  user_id: string;
  role: MemberRole;
  relationship: string | null;
  profiles: ProfileLite | null;
};

export type Appointment = {
  id: string;
  patient_id: string;
  kind: AppointmentKind;
  title: string;
  specialty: string | null;
  professional: string | null;
  location: string | null;
  starts_at: string;
  ends_at: string | null;
  status: AppointmentStatus;
  companion_user_id: string | null;
  companion_name: string | null;
  preparation: string | null;
  summary: string | null;
  next_steps: string | null;
  companion?: ProfileLite | null;
};

export type DocumentRow = {
  id: string;
  patient_id: string;
  appointment_id: string | null;
  category: DocumentCategory;
  title: string;
  document_date: string | null;
  storage_path: string;
  mime_type: string | null;
  size_bytes: number | null;
  notes: string | null;
  created_at: string;
  uploaded_by?: string | null;
  uploader?: ProfileLite | null;
};

export type Entry = {
  id: string;
  body: string;
  created_at: string;
  author_id: string | null;
  author?: ProfileLite | null;
};
