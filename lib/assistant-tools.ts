import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Anthropic from "@anthropic-ai/sdk";
import { CATEGORY_LABEL, KIND_LABEL, ROLE_LABEL, STATUS_LABEL } from "./labels";
import { formatDateTime, formatPlainDate, fromLocalInput } from "./dates";
import { notifyAppointmentChange } from "./notify";
import type { AppointmentKind, AppointmentStatus, DocumentCategory, MemberRole } from "./types";

/* ------------------------------------------------------------------ */
/* Definições das ferramentas (o Claude só PROPÕE; a pessoa confirma)  */
/* ------------------------------------------------------------------ */

const KINDS = Object.keys(KIND_LABEL) as AppointmentKind[];
const STATUSES = Object.keys(STATUS_LABEL) as AppointmentStatus[];
const CATEGORIES = Object.keys(CATEGORY_LABEL) as DocumentCategory[];
const DATETIME_DESC = 'Data e hora no horário de Brasília, formato "AAAA-MM-DDTHH:MM" (ex.: "2026-12-22T14:00").';

const apptFields = {
  tipo: { type: "string", enum: KINDS },
  titulo: { type: "string", description: "Ex.: Cardiologista — check-up" },
  especialidade: { type: "string" },
  profissional: { type: "string", description: "Nome do médico ou profissional" },
  local: { type: "string" },
  inicio: { type: "string", description: DATETIME_DESC },
  fim: { type: "string", description: DATETIME_DESC },
  acompanhante_id: { type: "string", description: "id de uma pessoa com acesso (lista do prontuário)" },
  acompanhante_nome: { type: "string", description: "Nome de quem acompanha e NÃO tem acesso ao app (ex.: cuidador sem conta)" },
  preparo: { type: "string", description: "Jejum, levar exames, etc." },
  status: { type: "string", enum: STATUSES },
  resumo: { type: "string", description: "O que foi dito na consulta" },
  proximos_passos: { type: "string" },
} as const;

const TOOL_DEFS: Record<string, Anthropic.Tool> = {
  criar_compromisso: {
    name: "criar_compromisso",
    description: "Propõe agendar (ou registrar uma já realizada) consulta, exame, retorno, procedimento ou terapia.",
    input_schema: { type: "object", properties: apptFields, required: ["tipo", "titulo", "inicio"] },
  },
  atualizar_compromisso: {
    name: "atualizar_compromisso",
    description:
      "Propõe alterar um compromisso existente: remarcar, trocar acompanhante, marcar como realizado ou cancelado, registrar resumo e próximos passos. Envie só os campos que mudam.",
    input_schema: {
      type: "object",
      properties: { compromisso_id: { type: "string" }, ...apptFields },
      required: ["compromisso_id"],
    },
  },
  registrar_anotacao: {
    name: "registrar_anotacao",
    description: "Propõe adicionar uma anotação (com autor e horário) a um compromisso.",
    input_schema: {
      type: "object",
      properties: { compromisso_id: { type: "string" }, texto: { type: "string" } },
      required: ["compromisso_id", "texto"],
    },
  },
  atualizar_ficha: {
    name: "atualizar_ficha",
    description: "Propõe atualizar um campo da ficha do paciente.",
    input_schema: {
      type: "object",
      properties: {
        campo: {
          type: "string",
          enum: ["alergias", "condicoes", "medicamentos", "tipo_sanguineo", "plano_saude", "numero_carteirinha", "observacoes", "data_nascimento"],
        },
        valor: { type: "string", description: 'Texto a gravar. Para data_nascimento use "AAAA-MM-DD".' },
        modo: { type: "string", enum: ["acrescentar", "substituir"], description: "acrescentar = adiciona ao que já existe" },
      },
      required: ["campo", "valor", "modo"],
    },
  },
  anexar_documento: {
    name: "anexar_documento",
    description: "Propõe guardar um arquivo que a pessoa anexou NESTA mensagem (foto ou PDF) como documento do prontuário.",
    input_schema: {
      type: "object",
      properties: {
        anexo: { type: "integer", description: "Número do anexo nesta mensagem, começando em 1" },
        categoria: { type: "string", enum: CATEGORIES },
        titulo: { type: "string", description: "Ex.: Pedido de ecocardiograma — Dr. Silva" },
        data_documento: { type: "string", description: 'Data que aparece no documento, "AAAA-MM-DD"' },
        compromisso_id: { type: "string", description: "Consulta à qual o documento pertence, se houver" },
        observacao: { type: "string" },
      },
      required: ["anexo", "categoria", "titulo"],
    },
  },
  convidar_pessoa: {
    name: "convidar_pessoa",
    description: "Propõe convidar alguém para o prontuário (gera um link de convite).",
    input_schema: {
      type: "object",
      properties: {
        email: { type: "string" },
        papel: { type: "string", enum: ["family", "companion", "patient"] },
        parentesco: { type: "string" },
      },
      required: ["email", "papel"],
    },
  },
};

export type ActionName = keyof typeof TOOL_DEFS;

/** Ferramentas disponíveis conforme o papel de quem pergunta. */
export function toolsForRole(role: MemberRole): Anthropic.Tool[] {
  if (role === "companion") return [TOOL_DEFS.registrar_anotacao, TOOL_DEFS.anexar_documento];
  const base = [
    TOOL_DEFS.criar_compromisso,
    TOOL_DEFS.atualizar_compromisso,
    TOOL_DEFS.registrar_anotacao,
    TOOL_DEFS.atualizar_ficha,
    TOOL_DEFS.anexar_documento,
  ];
  return role === "owner" ? [...base, TOOL_DEFS.convidar_pessoa] : base;
}

export function actionInstructions(role: MemberRole) {
  const allowed =
    role === "companion"
      ? "registrar anotações e anexar documentos nas consultas que você acompanha"
      : role === "owner"
        ? "agendar, remarcar, cancelar ou marcar consultas como realizadas, registrar resumo, anotações, atualizar a ficha, anexar documentos e convidar pessoas"
        : "agendar, remarcar, cancelar ou marcar consultas como realizadas, registrar resumo, anotações, atualizar a ficha e anexar documentos";
  return `AÇÕES
Você também pode preparar ações no prontuário usando as ferramentas: ${allowed}.
- Toda ação vira um cartão que a pessoa precisa CONFIRMAR. Nunca diga que já salvou; diga em uma frase o que preparou e peça para conferir e confirmar no cartão.
- Use os [id: ...] do prontuário para citar compromissos e pessoas. Se não tiver certeza de qual compromisso é, pergunte antes.
- Converta datas faladas ("terça que vem às 2 da tarde") para "AAAA-MM-DDTHH:MM" usando a data de hoje. Se faltar data ou hora, pergunte.
- Para quem vai acompanhar: se a pessoa estiver na lista de acesso, use acompanhante_id; se não, acompanhante_nome.
- Ficha: para medicamentos e alergias novos, prefira modo "acrescentar". Registre doses exatamente como ditas.
- Documentos anexados: leia o arquivo, identifique o tipo (pedido médico, receita, resultado de exame, laudo, relatório, atestado), a data e o profissional, e proponha anexar_documento com um título claro. Se o documento combinar com um compromisso do prontuário, use o compromisso_id. Resuma em 1–2 frases o que o documento diz.
- Várias ações numa só mensagem são permitidas (ex.: agendar e registrar preparo). Não faça ações que não foram pedidas, exceto anexar documentos enviados.
- Não é possível excluir nada pelo assistente; para cancelar uma consulta, use status "cancelado".`;
}

/* ------------------------------------------------------------------ */
/* Prévia legível do cartão                                            */
/* ------------------------------------------------------------------ */

export type Preview = { title: string; lines: string[] };

type Lookups = {
  appointments: Map<string, { title: string; starts_at: string; kind: AppointmentKind }>;
  members: Map<string, string>;
  attachments: { name: string }[];
};

const FICHA_LABEL: Record<string, string> = {
  alergias: "Alergias",
  condicoes: "Condições / diagnósticos",
  medicamentos: "Medicamentos em uso",
  tipo_sanguineo: "Tipo sanguíneo",
  plano_saude: "Plano de saúde",
  numero_carteirinha: "Nº da carteirinha",
  observacoes: "Observações importantes",
  data_nascimento: "Data de nascimento",
};

const localLabel = (v?: string) => {
  const iso = fromLocalInputSafe(v);
  return iso ? formatDateTime(iso) : v ?? "";
};

function fromLocalInputSafe(v?: string) {
  if (!v || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  return fromLocalInput(v);
}

export function buildPreview(name: string, input: Record<string, unknown>, lk: Lookups): Preview {
  const s = (k: string) => (typeof input[k] === "string" ? (input[k] as string).trim() : "");
  const appt = (id: string) => {
    const a = lk.appointments.get(id);
    return a ? `${a.title} (${formatDateTime(a.starts_at)})` : "compromisso não encontrado";
  };
  const companion = () =>
    s("acompanhante_id") ? lk.members.get(s("acompanhante_id")) ?? "pessoa não encontrada" : s("acompanhante_nome");

  const apptLines = () =>
    [
      s("inicio") && `🕒 ${localLabel(s("inicio"))}${s("fim") ? ` – ${localLabel(s("fim")).split(", ").pop()}` : ""}`,
      (s("especialidade") || s("profissional")) && `🩺 ${[s("especialidade"), s("profissional")].filter(Boolean).join(" · ")}`,
      s("local") && `📍 ${s("local")}`,
      companion() && `👤 Acompanhante: ${companion()}`,
      s("preparo") && `⚠️ Preparo: ${s("preparo")}`,
      s("status") && `Situação: ${STATUS_LABEL[s("status") as AppointmentStatus] ?? s("status")}`,
      s("resumo") && `📝 Resumo: ${s("resumo")}`,
      s("proximos_passos") && `➡️ Próximos passos: ${s("proximos_passos")}`,
    ].filter(Boolean) as string[];

  switch (name) {
    case "criar_compromisso":
      return { title: `Agendar ${KIND_LABEL[s("tipo") as AppointmentKind]?.toLowerCase() ?? "compromisso"}: ${s("titulo")}`, lines: apptLines() };
    case "atualizar_compromisso": {
      const st = s("status");
      const verb = st === "cancelado" ? "Cancelar" : st === "realizado" ? "Marcar como realizada" : s("inicio") ? "Remarcar" : "Atualizar";
      return { title: `${verb}: ${appt(s("compromisso_id"))}`, lines: apptLines().concat(s("titulo") ? [`Novo título: ${s("titulo")}`] : []) };
    }
    case "registrar_anotacao":
      return { title: `Anotação em ${appt(s("compromisso_id"))}`, lines: [s("texto")] };
    case "atualizar_ficha":
      return {
        title: `${s("modo") === "substituir" ? "Substituir" : "Acrescentar"} na ficha: ${FICHA_LABEL[s("campo")] ?? s("campo")}`,
        lines: [s("campo") === "data_nascimento" && /^\d{4}-\d{2}-\d{2}$/.test(s("valor")) ? formatPlainDate(s("valor")) : s("valor")],
      };
    case "anexar_documento": {
      const n = Number(input.anexo);
      return {
        title: `Guardar documento: ${s("titulo")}`,
        lines: [
          `📄 ${CATEGORY_LABEL[s("categoria") as DocumentCategory] ?? s("categoria")}${lk.attachments[n - 1] ? ` · arquivo "${lk.attachments[n - 1].name}"` : ""}`,
          s("data_documento") && /^\d{4}-\d{2}-\d{2}$/.test(s("data_documento")) ? `📅 ${formatPlainDate(s("data_documento"))}` : "",
          s("compromisso_id") ? `🔗 Na consulta ${appt(s("compromisso_id"))}` : "🔗 Documentos gerais",
          s("observacao"),
        ].filter(Boolean),
      };
    }
    case "convidar_pessoa":
      return {
        title: `Convidar ${s("email")}`,
        lines: [`Acesso: ${ROLE_LABEL[s("papel") as MemberRole] ?? s("papel")}`, s("parentesco") && `Parentesco: ${s("parentesco")}`].filter(Boolean) as string[],
      };
    default:
      return { title: name, lines: [] };
  }
}

/* ------------------------------------------------------------------ */
/* Execução (após confirmação). Usa o cliente DO USUÁRIO: o RLS decide. */
/* ------------------------------------------------------------------ */

export type ExecResult = { ok: true; message: string; url?: string; inviteUrl?: string } | { ok: false; error: string };

const UUID = /^[0-9a-f-]{36}$/i;
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

function apptRow(input: Record<string, unknown>, partial: boolean) {
  const row: Record<string, unknown> = {};
  const set = (col: string, val: unknown) => {
    if (val !== undefined && val !== null) row[col] = val;
  };
  const kind = str(input.tipo);
  if (kind && KINDS.includes(kind as AppointmentKind)) set("kind", kind);
  set("title", str(input.titulo));
  set("specialty", str(input.especialidade));
  set("professional", str(input.profissional));
  set("location", str(input.local));
  if (str(input.inicio)) {
    const iso = fromLocalInputSafe(str(input.inicio)!);
    if (!iso) throw new Error("Data/hora inválida.");
    set("starts_at", iso);
  }
  if (str(input.fim)) set("ends_at", fromLocalInputSafe(str(input.fim)!));
  const st = str(input.status);
  if (st && STATUSES.includes(st as AppointmentStatus)) set("status", st);
  if (str(input.acompanhante_id)) {
    set("companion_user_id", str(input.acompanhante_id));
    row.companion_name = null;
  } else if (str(input.acompanhante_nome)) {
    set("companion_name", str(input.acompanhante_nome));
    row.companion_user_id = null;
  }
  set("preparation", str(input.preparo));
  set("summary", str(input.resumo));
  set("next_steps", str(input.proximos_passos));
  if (!partial && (!row.title || !row.starts_at)) throw new Error("Título e data/hora são obrigatórios.");
  return row;
}

export async function executeAction(
  supabase: SupabaseClient,
  ctx: { patientId: string; userId: string; origin: string },
  name: string,
  input: Record<string, unknown>,
  upload?: { path: string; mime: string | null; size: number | null },
): Promise<ExecResult> {
  const { patientId, userId } = ctx;
  try {
    switch (name) {
      case "criar_compromisso": {
        const row = { ...apptRow(input, false), patient_id: patientId };
        const { data, error } = await supabase.from("appointments").insert(row).select().single();
        if (error || !data) return { ok: false, error: error?.message ?? "Não foi possível agendar." };
        await notifyAppointmentChange(data, userId, "created");
        return { ok: true, message: `Agendado: ${data.title} — ${formatDateTime(data.starts_at)}`, url: `/p/${patientId}/agenda/${data.id}` };
      }

      case "atualizar_compromisso": {
        const id = str(input.compromisso_id);
        if (!id || !UUID.test(id)) return { ok: false, error: "Compromisso inválido." };
        const { data: before } = await supabase.from("appointments").select("starts_at, location, status, companion_user_id").eq("id", id).eq("patient_id", patientId).single();
        if (!before) return { ok: false, error: "Compromisso não encontrado." };
        const row = apptRow(input, true);
        if (!Object.keys(row).length) return { ok: false, error: "Nada para alterar." };
        const { data, error } = await supabase.from("appointments").update(row).eq("id", id).eq("patient_id", patientId).select().single();
        if (error || !data) return { ok: false, error: error?.message ?? "Sem permissão para alterar." };
        const scheduleChanged =
          new Date(before.starts_at).getTime() !== new Date(data.starts_at).getTime() ||
          before.location !== data.location ||
          (before.status !== data.status && data.status === "cancelado");
        if (scheduleChanged) await notifyAppointmentChange(data, userId, "updated");
        else if (data.companion_user_id && data.companion_user_id !== before.companion_user_id) await notifyAppointmentChange(data, userId, "companion");
        return { ok: true, message: `Atualizado: ${data.title} — ${formatDateTime(data.starts_at)}`, url: `/p/${patientId}/agenda/${id}` };
      }

      case "registrar_anotacao": {
        const id = str(input.compromisso_id);
        const body = str(input.texto);
        if (!id || !UUID.test(id) || !body) return { ok: false, error: "Anotação inválida." };
        const { error } = await supabase.from("appointment_entries").insert({ appointment_id: id, patient_id: patientId, author_id: userId, body });
        if (error) return { ok: false, error: "Sem permissão para anotar nesta consulta." };
        return { ok: true, message: "Anotação salva.", url: `/p/${patientId}/agenda/${id}` };
      }

      case "atualizar_ficha": {
        const map: Record<string, string> = {
          alergias: "allergies", condicoes: "chronic_conditions", medicamentos: "medications", tipo_sanguineo: "blood_type",
          plano_saude: "health_plan", numero_carteirinha: "health_plan_number", observacoes: "emergency_notes", data_nascimento: "birth_date",
        };
        const col = map[str(input.campo) ?? ""];
        const value = str(input.valor);
        if (!col || !value) return { ok: false, error: "Campo inválido." };
        if (col === "birth_date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return { ok: false, error: "Data inválida." };
        let next = value;
        if (str(input.modo) !== "substituir" && col !== "birth_date" && col !== "blood_type") {
          const { data: cur } = await supabase.from("patients").select(col).eq("id", patientId).single();
          const old = (cur as Record<string, string | null> | null)?.[col];
          next = old ? `${old.trim()}\n${value}` : value;
        }
        const { data, error } = await supabase.from("patients").update({ [col]: next }).eq("id", patientId).select("id");
        if (error || !data?.length) return { ok: false, error: "Sem permissão para alterar a ficha." };
        return { ok: true, message: "Ficha atualizada.", url: `/p/${patientId}` };
      }

      case "anexar_documento": {
        if (!upload) return { ok: false, error: "Arquivo não enviado." };
        const apptId = str(input.compromisso_id);
        const folder = apptId && UUID.test(apptId) ? apptId : "geral";
        if (!upload.path.startsWith(`${patientId}/${folder}/`)) return { ok: false, error: "Caminho do arquivo inválido." };
        const cat = str(input.categoria);
        const date = str(input.data_documento);
        const { error } = await supabase.from("documents").insert({
          patient_id: patientId,
          appointment_id: folder === "geral" ? null : folder,
          category: cat && CATEGORIES.includes(cat as DocumentCategory) ? cat : "outro",
          title: str(input.titulo) ?? "Documento",
          document_date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
          notes: str(input.observacao),
          storage_path: upload.path,
          mime_type: upload.mime,
          size_bytes: upload.size,
          uploaded_by: userId,
        });
        if (error) return { ok: false, error: "Sem permissão para guardar este documento." };
        return { ok: true, message: `Documento guardado: ${str(input.titulo) ?? ""}`, url: folder === "geral" ? `/p/${patientId}/documentos` : `/p/${patientId}/agenda/${folder}` };
      }

      case "convidar_pessoa": {
        const email = str(input.email)?.toLowerCase();
        const role = str(input.papel);
        if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !role || !["family", "companion", "patient"].includes(role)) {
          return { ok: false, error: "Convite inválido." };
        }
        const { data, error } = await supabase
          .from("invitations")
          .insert({ patient_id: patientId, email, role, relationship: str(input.parentesco) })
          .select("token")
          .single();
        if (error || !data) return { ok: false, error: "Só o administrador pode convidar." };
        return { ok: true, message: `Convite criado para ${email}.`, inviteUrl: `${ctx.origin}/convite/${data.token}`, url: `/p/${patientId}/familia?convite=${data.token}` };
      }

      default:
        return { ok: false, error: "Ação desconhecida." };
    }
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
