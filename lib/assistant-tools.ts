import "server-only";
import { cleanIntensity, cleanList, cleanMood, moodOf } from "./journal";
import { isKind, kindInfo } from "./contacts";
import { notifyJournalEntry } from "./journal-server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Anthropic from "@anthropic-ai/sdk";
import { CATEGORY_LABEL, KIND_LABEL, ROLE_LABEL, STATUS_LABEL } from "./labels";
import { formatDateTime, formatPlainDate, fromLocalInput } from "./dates";
import { notifyAppointmentChange } from "./notify";
import type { AppointmentKind, AppointmentStatus, DocumentCategory, MemberRole } from "./types";
import { WEEKDAYS, scheduleLabel, type Medication } from "./meds";
import { PENDING_INFO, PENDING_KINDS, RESOLUTION_LABEL, cleanDraft, defaultTitle, draftSummary, isPendingKind, medFromDraft, todayBR, type PendingResolution, type PendingTask } from "./pending";
import { closePendingTask, createPendingTask } from "./pending-server";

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
  criar_pendencia: {
    name: "criar_pendencia",
    description:
      "Propõe criar uma PENDÊNCIA: algo que o médico pediu e a família precisa resolver. comprar_remedio (receita), agendar_exame (pedido de exame), agendar_consulta (encaminhamento para outra especialidade) ou outro. A família recebe push e lembrete diário até alguém confirmar.",
    input_schema: {
      type: "object",
      properties: {
        tipo: { type: "string", enum: PENDING_KINDS },
        titulo: { type: "string", description: 'Curto e claro: "Comprar Losartana 50 mg", "Agendar endoscopia", "Agendar consulta: cardiologista"' },
        especialidade: { type: "string", description: "Exame ou especialidade pedida" },
        solicitado_por: { type: "string", description: "Médico que pediu" },
        compromisso_id: { type: "string", description: "Consulta em que foi pedido, se houver" },
        prazo: { type: "string", description: '"AAAA-MM-DD", se o médico deu prazo' },
        observacoes: { type: "string", description: "Preparo, urgência, onde está o pedido etc." },
        remedio_id: { type: "string", description: "Só para reposição de um remédio que JÁ está em uso (lista Remédios em uso)" },
        remedio: {
          type: "object",
          description: "Para comprar_remedio novo: a posologia como está na receita. Vira o remédio na rotina quando alguém confirmar a compra.",
          properties: {
            nome: { type: "string" },
            dose: { type: "string" },
            como_tomar: { type: "string" },
            para_que: { type: "string" },
            receitado_por: { type: "string" },
            horarios: { type: "array", items: { type: "string" }, description: '"HH:MM"' },
            dias_semana: { type: "array", items: { type: "integer", minimum: 0, maximum: 6 } },
            duracao_dias: { type: "integer", description: '"por 7 dias" = 7. Omitir = uso contínuo.' },
            se_necessario: { type: "boolean" },
          },
        },
      },
      required: ["tipo", "titulo"],
    },
  },
  concluir_pendencia: {
    name: "concluir_pendencia",
    description:
      'Propõe encerrar uma pendência quando a pessoa contar que resolveu. comprado/ja_tinha: o remédio entra na rotina com a posologia guardada (pode ajustar horários e início). agendado: cria o compromisso na agenda (precisa de data e hora). feito: outra providência concluída. nao_fara: não vai ser feito (informe o motivo).',
    input_schema: {
      type: "object",
      properties: {
        pendencia_id: { type: "string" },
        resultado: { type: "string", enum: ["comprado", "ja_tinha", "agendado", "feito", "nao_fara"] },
        motivo: { type: "string", description: "Obrigatório em nao_fara; observação nos demais" },
        inicio_remedio: { type: "string", description: 'comprado/ja_tinha: "AAAA-MM-DD" de quando começa. Omitir = hoje.' },
        horarios: { type: "array", items: { type: "string" }, description: "comprado/ja_tinha: só se a pessoa disser outros horários" },
        data_hora: { type: "string", description: `agendado: ${DATETIME_DESC}` },
        local: { type: "string" },
        profissional: { type: "string" },
        acompanhante_id: { type: "string" },
        acompanhante_nome: { type: "string" },
        preparo: { type: "string" },
      },
      required: ["pendencia_id", "resultado"],
    },
  },
  criar_remedio: {
    name: "criar_remedio",
    description: "Propõe cadastrar um remédio na rotina, com horários e dias para os alertas.",
    input_schema: {
      type: "object",
      properties: {
        nome: { type: "string" },
        dose: { type: "string", description: "Dose/posologia exatamente como dita (ex.: 50 mg · 1 comprimido)" },
        como_tomar: { type: "string", description: "Ex.: em jejum, após o almoço" },
        para_que: { type: "string" },
        receitado_por: { type: "string" },
        horarios: { type: "array", items: { type: "string" }, description: 'Horários "HH:MM" (Brasília). "De 8 em 8 horas" = três horários.' },
        dias_semana: { type: "array", items: { type: "integer", minimum: 0, maximum: 6 }, description: "0=domingo ... 6=sábado. Omitir = todos os dias." },
        inicio: { type: "string", description: '"AAAA-MM-DD". Omitir = hoje.' },
        fim: { type: "string", description: '"AAAA-MM-DD". Omitir = uso contínuo. Para "por 7 dias", calcule a data.' },
        se_necessario: { type: "boolean", description: "true = só quando precisar, sem horários/alertas" },
        alertas: { type: "boolean", description: "Padrão true" },
      },
      required: ["nome"],
    },
  },
  atualizar_remedio: {
    name: "atualizar_remedio",
    description: "Propõe alterar um remédio: dose, horários, dias, término, alertas, ou suspender (ativo=false).",
    input_schema: {
      type: "object",
      properties: {
        remedio_id: { type: "string" },
        nome: { type: "string" },
        dose: { type: "string" },
        como_tomar: { type: "string" },
        para_que: { type: "string" },
        receitado_por: { type: "string" },
        horarios: { type: "array", items: { type: "string" } },
        dias_semana: { type: "array", items: { type: "integer", minimum: 0, maximum: 6 } },
        fim: { type: "string" },
        se_necessario: { type: "boolean" },
        alertas: { type: "boolean" },
        ativo: { type: "boolean", description: "false = suspender a partir de hoje" },
      },
      required: ["remedio_id"],
    },
  },
  registrar_dose: {
    name: "registrar_dose",
    description: 'Propõe registrar que uma dose prevista foi tomada ou pulada. Use o "horario" da lista "Doses de hoje".',
    input_schema: {
      type: "object",
      properties: {
        remedio_id: { type: "string" },
        horario: { type: "string", description: DATETIME_DESC },
        status: { type: "string", enum: ["tomado", "pulado"] },
      },
      required: ["remedio_id", "horario", "status"],
    },
  },
  salvar_contato: {
    name: "salvar_contato",
    description:
      "Propõe cadastrar (ou, com contato_id, atualizar) um contato de saúde: médico, clínica, laboratório, hospital, terapeuta ou farmácia, com telefone, WhatsApp, endereço etc. Use quando a pessoa passar esses dados, inclusive de um cartão ou receita anexados.",
    input_schema: {
      type: "object",
      properties: {
        contato_id: { type: "string", description: "Só para atualizar um contato que já existe (id da lista de contatos)." },
        tipo: { type: "string", enum: ["medico", "clinica", "laboratorio", "hospital", "terapeuta", "farmacia", "outro"] },
        nome: { type: "string" },
        especialidade: { type: "string" },
        telefone: { type: "string" },
        whatsapp: { type: "string" },
        email: { type: "string" },
        endereco: { type: "string" },
        site: { type: "string" },
        observacoes: { type: "string", description: "Convênio, CRM, secretária, horário de atendimento." },
      },
      required: ["nome"],
    },
  },
  registrar_relato: {
    name: "registrar_relato",
    description:
      "Propõe registrar um relato no Diário de saúde: como a paciente está, sintomas, intensidade e remédios que precisou tomar. Use quando alguém contar como a paciente está se sentindo ou o que aconteceu com a saúde dela.",
    input_schema: {
      type: "object",
      properties: {
        texto: { type: "string", description: "O relato com as palavras da pessoa (primeira pessoa se for a paciente falando). Não resuma." },
        humor: { type: "integer", minimum: 1, maximum: 5, description: "1 muito mal, 2 mal, 3 mais ou menos, 4 bem, 5 muito bem. Só se foi dito." },
        sintomas: { type: "array", items: { type: "string" }, description: "Sintomas citados, curtos e em minúsculas." },
        intensidade: { type: "string", enum: ["leve", "moderada", "forte"] },
        remedios_tomados: { type: "array", items: { type: "string" }, description: "Remédios que tomou por causa disso." },
        quando: { type: "string", description: `Quando aconteceu, se não foi agora. ${DATETIME_DESC}` },
      },
      required: ["texto"],
    },
  },
  convidar_pessoa: {
    name: "convidar_pessoa",
    description: "Propõe convidar alguém para o prontuário (gera um link de convite).",
    input_schema: {
      type: "object",
      properties: {
        nome: { type: "string", description: "Nome da pessoa convidada, como ela é chamada" },
        email: { type: "string" },
        papel: { type: "string", enum: ["family", "companion", "patient"] },
        parentesco: { type: "string" },
      },
      required: ["nome", "email", "papel"],
    },
  },
};

export type ActionName = keyof typeof TOOL_DEFS;

/** Ferramentas disponíveis conforme o papel de quem pergunta. */
export function toolsForRole(role: MemberRole): Anthropic.Tool[] {
  if (role === "companion") return [TOOL_DEFS.registrar_anotacao, TOOL_DEFS.anexar_documento, TOOL_DEFS.registrar_relato];
  const base = [
    TOOL_DEFS.criar_compromisso,
    TOOL_DEFS.atualizar_compromisso,
    TOOL_DEFS.registrar_anotacao,
    TOOL_DEFS.atualizar_ficha,
    TOOL_DEFS.anexar_documento,
    TOOL_DEFS.criar_remedio,
    TOOL_DEFS.atualizar_remedio,
    TOOL_DEFS.registrar_relato,
    TOOL_DEFS.salvar_contato,
    TOOL_DEFS.criar_pendencia,
    TOOL_DEFS.concluir_pendencia,
  ];
  return role === "owner" ? [...base, TOOL_DEFS.convidar_pessoa] : base;
}

export function actionInstructions(role: MemberRole) {
  const allowed =
    role === "companion"
      ? "registrar anotações e anexar documentos nas consultas que você acompanha e registrar relatos no Diário de saúde"
      : role === "owner"
        ? "agendar, remarcar, cancelar ou marcar consultas como realizadas, registrar resumo, anotações, atualizar a ficha, anexar documentos, cadastrar/alterar/suspender remédios, criar e concluir pendências (comprar remédio, agendar exame ou especialista), registrar relatos no Diário de saúde, cadastrar contatos de médicos e clínicas e convidar pessoas"
        : "agendar, remarcar, cancelar ou marcar consultas como realizadas, registrar resumo, anotações, atualizar a ficha, anexar documentos, cadastrar/alterar/suspender remédios, criar e concluir pendências (comprar remédio, agendar exame ou especialista), registrar relatos no Diário de saúde e cadastrar contatos de médicos e clínicas";
  return `AÇÕES
Você também pode preparar ações no prontuário usando as ferramentas: ${allowed}.
- Toda ação vira um cartão que a pessoa precisa CONFIRMAR. Nunca diga que já salvou; diga em uma frase o que preparou e peça para conferir e confirmar no cartão.
- Use os [id: ...] do prontuário para citar compromissos e pessoas. Se não tiver certeza de qual compromisso é, pergunte antes.
- Converta datas faladas ("terça que vem às 2 da tarde") para "AAAA-MM-DDTHH:MM" usando a data de hoje. Se faltar data ou hora, pergunte.
- Para quem vai acompanhar: se a pessoa estiver na lista de acesso, use acompanhante_id; se não, acompanhante_nome.
- Ficha: para medicamentos e alergias novos, prefira modo "acrescentar". Registre doses exatamente como ditas.
- Documentos anexados: leia o arquivo, identifique o tipo (pedido médico, receita, resultado de exame, laudo, relatório, atestado), a data e o profissional, e proponha anexar_documento com um título claro. Se o documento combinar com um compromisso do prontuário, use o compromisso_id. Resuma em 1–2 frases o que o documento diz.
- Várias ações numa só mensagem são permitidas (ex.: agendar e registrar preparo). Não faça ações que não foram pedidas, exceto anexar documentos enviados.
- Remédios: cadastre com criar_remedio (não na ficha). Horários sempre "HH:MM"; "de 12 em 12 horas a partir das 8" = ["08:00","20:00"]; "por 7 dias" = calcule o fim a partir do início. Se faltar horário e não for "se necessário", pergunte. Não há registro de doses tomadas: os alertas só avisam o horário.
- DIÁRIO DE SAÚDE: quando alguém contar como a paciente está ou o que sentiu ("hoje tive tontura forte", "estou bem melhor da depressão"), proponha registrar_relato com as palavras da pessoa, o humor, os sintomas e a intensidade que ela disse (não deduza o que não foi dito). Acolha numa frase; em sinais de alarme (dor no peito, falta de ar forte, desmaio, fala enrolada, queda com batida na cabeça, pensamentos de se machucar), oriente ligar 192 (ou CVV 188 para apoio emocional) antes de qualquer outra coisa.
- PENDÊNCIAS (só para quem tem acesso completo): tudo que o médico pede vira pendência, para não passar batido. NÃO coloque direto na agenda nem na rotina de remédios.
  • Remédio receitado → criar_pendencia tipo "comprar_remedio" com a posologia em "remedio". Ele só entra na rotina quando alguém confirmar a compra.
  • Pedido de exame → criar_pendencia "agendar_exame" (um por exame, ou um só se forem feitos juntos no mesmo laboratório).
  • Encaminhamento para outra especialidade → criar_pendencia "agendar_consulta".
  • Se a pessoa disser que JÁ tem o remédio em casa ou que JÁ agendou, não crie pendência: use criar_remedio / criar_compromisso direto.
  • Remédio que já está em "Remédios em uso" com a mesma posologia (reposição) → criar_pendencia com remedio_id e sem "remedio". Se a posologia mudou, proponha também atualizar_remedio.
  • Antes de criar, confira "Pendências em aberto" para não duplicar.
  • Quando alguém contar que resolveu ("comprei a losartana", "marquei a endoscopia para dia 10 às 8h no Fleury"), proponha concluir_pendencia com o pendencia_id. Para "agendado" é preciso data e hora; se faltar, pergunte.
- RECEITA MÉDICA (anexada ou já guardada): é prioridade. Faça sempre:
  1) Em 2–4 linhas, diga o que leu: profissional, data e a lista de remédios com a posologia como está escrita.
  2) Se o arquivo foi anexado agora (e não está marcado como já guardado), proponha anexar_documento com categoria "receita" e título "Receita — <profissional> — <data>".
  3) Proponha um criar_pendencia tipo "comprar_remedio" para CADA remédio da receita: titulo "Comprar <nome e concentração>"; solicitado_por = profissional; remedio com nome e dose exatamente como escritos, como_tomar com a orientação (ex.: "após o almoço"), receitado_por, horarios e duracao_dias.
     • "de 24/24h" ou "1x ao dia" sem horário → ["08:00"]; "12/12h" → ["08:00","20:00"]; "8/8h" → ["08:00","16:00","00:00"]; "6/6h" → ["06:00","12:00","18:00","00:00"]; "à noite/ao deitar" → ["21:00"]; "em jejum" → ["07:00"].
     • "por N dias" → duracao_dias = N. Sem duração → uso contínuo (omitir). "se dor", "se febre", "se necessário" → se_necessario = true.
     • Se a pessoa disser que já tem o remédio em casa, use criar_remedio (início hoje) em vez da pendência.
  4) Avise numa frase quais horários você sugeriu por conta própria (podem ser ajustados ao confirmar a compra). Se algo estiver ilegível, diga o que não deu para ler e não invente.
- PEDIDO DE EXAME ou ENCAMINHAMENTO (anexado): diga o que leu, proponha anexar_documento (categoria "pedido_medico") e um criar_pendencia para cada exame/especialidade, com observacoes sobre preparo se houver.
- Não é possível excluir nada pelo assistente; para cancelar uma consulta, use status "cancelado"; para parar um remédio, use atualizar_remedio com ativo=false.`;
}

/* ------------------------------------------------------------------ */
/* Prévia legível do cartão                                            */
/* ------------------------------------------------------------------ */

export type Preview = { title: string; lines: string[] };

type Lookups = {
  appointments: Map<string, { title: string; starts_at: string; kind: AppointmentKind }>;
  members: Map<string, string>;
  medications: Map<string, Medication>;
  attachments: { name: string }[];
  pendings?: Map<string, Pick<PendingTask, "id" | "kind" | "title" | "med_draft" | "medication_id">>;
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

/** Remédio novo sem horários válidos e sem "se necessário" vira "se necessário" (sem alertas). */
export function normalizeMedInput(name: string, input: Record<string, unknown>): Record<string, unknown> {
  if (name !== "criar_remedio" || input.se_necessario === true) return input;
  const times = Array.isArray(input.horarios) ? (input.horarios as unknown[]).map(String).filter((t) => t.trim()) : [];
  return times.length ? input : { ...input, horarios: [], se_necessario: true };
}

/** Traduz o erro do banco ao cadastrar/alterar remédio sem esconder a causa real. */
function medDbError(error: { code?: string; message?: string } | null, fallback: string): string {
  if (!error) return fallback;
  console.error("[medications]", error.code, error.message);
  if (error.code === "42P01" || error.code === "PGRST205" || /medications/.test(error.message ?? "") && /does not exist|schema cache/.test(error.message ?? ""))
    return "A tabela de remédios não existe no banco: rode a migração 0003_remedios.sql no Supabase.";
  if (error.code === "42501" || /row-level security/i.test(error.message ?? "")) return fallback;
  return `${fallback} (${error.message ?? error.code})`;
}

export function buildPreview(name: string, input: Record<string, unknown>, lk: Lookups): Preview {
  input = normalizeMedInput(name, input);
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
    case "criar_remedio":
    case "atualizar_remedio": {
      const base = name === "atualizar_remedio" ? lk.medications.get(s("remedio_id")) : undefined;
      const arr = (k: string) => (Array.isArray(input[k]) ? (input[k] as unknown[]) : undefined);
      const times = arr("horarios")?.map(String);
      const days = arr("dias_semana")?.map(Number);
      const asNeeded = typeof input.se_necessario === "boolean" ? input.se_necessario : undefined;
      const merged = base ? { ...base, ...(times ? { times } : {}), ...(days ? { days_of_week: days } : {}), ...(asNeeded !== undefined ? { as_needed: asNeeded } : {}) } : null;
      const sched =
        merged && (times || days || asNeeded !== undefined)
          ? scheduleLabel(merged)
          : !base
            ? asNeeded
              ? "Se necessário (sem alertas)"
              : `${(times ?? []).sort().join(", ") || "sem horário"} · ${days && days.length && days.length < 7 ? days.sort().map((d) => WEEKDAYS[d]).join(", ") : "todos os dias"}`
            : "";
      const title =
        name === "criar_remedio"
          ? `Cadastrar remédio: ${s("nome")}`
          : input.ativo === false
            ? `Suspender: ${base?.name ?? "remédio não encontrado"}`
            : input.ativo === true
              ? `Voltar a usar: ${base?.name ?? "remédio não encontrado"}`
              : `Alterar remédio: ${base?.name ?? "remédio não encontrado"}`;
      return {
        title,
        lines: [
          (s("dose") || s("como_tomar")) && `💊 ${[s("dose"), s("como_tomar")].filter(Boolean).join(" · ")}`,
          sched && `🕒 ${sched}`,
          s("fim") && /^\d{4}-\d{2}-\d{2}$/.test(s("fim")) ? `📅 até ${formatPlainDate(s("fim"))}` : name === "criar_remedio" && !asNeeded ? "📅 uso contínuo" : "",
          s("para_que") && `Para: ${s("para_que")}`,
          s("receitado_por") && `Receitado por ${s("receitado_por")}`,
          input.alertas === false ? "🔕 sem alerta" : "",
        ].filter(Boolean) as string[],
      };
    }
    case "registrar_dose": {
      const m = lk.medications.get(s("remedio_id"));
      return {
        title: `${s("status") === "pulado" ? "Registrar que pulou" : "Registrar que tomou"}: ${m?.name ?? "remédio não encontrado"}`,
        lines: [`🕒 Dose de ${localLabel(s("horario"))}`, m?.dosage ?? ""].filter(Boolean),
      };
    }
    case "salvar_contato": {
      const kind = isKind(input.tipo) ? input.tipo : "medico";
      return {
        title: `${str(input.contato_id) ? "Atualizar" : "Cadastrar"} contato: ${kindInfo(kind).emoji} ${s("nome")}`,
        lines: [
          s("especialidade"),
          s("telefone") && `📞 ${s("telefone")}`,
          s("whatsapp") && `💬 ${s("whatsapp")}`,
          s("email") && `✉️ ${s("email")}`,
          s("endereco") && `📍 ${s("endereco")}`,
          s("site") && `🌐 ${s("site")}`,
          s("observacoes"),
        ].filter(Boolean) as string[],
      };
    }
    case "registrar_relato": {
      const m = moodOf(cleanMood(input.humor));
      const sy = cleanList(input.sintomas);
      const md = cleanList(input.remedios_tomados);
      const it = cleanIntensity(input.intensidade);
      return {
        title: `Registrar no Diário${m ? `: ${m.emoji} ${m.label}` : ""}`,
        lines: [
          `"${s("texto")}"`,
          sy.length ? `Sintomas: ${sy.join(", ")}${it ? ` (${it})` : ""}` : it ? `Intensidade: ${it}` : "",
          md.length ? `💊 Tomou: ${md.join(", ")}` : "",
          s("quando") ? `🕒 ${localLabel(s("quando"))}` : "",
        ].filter(Boolean),
      };
    }
    case "criar_pendencia": {
      const kind = isPendingKind(input.tipo) ? input.tipo : "outro";
      const info = PENDING_INFO[kind];
      const draft = cleanDraft(input.remedio);
      const existing = s("remedio_id") ? lk.medications.get(s("remedio_id")) : undefined;
      return {
        title: `Criar pendência: ${info.emoji} ${defaultTitle(kind, s("titulo")) || s("titulo")}`,
        lines: [
          info.label,
          kind === "comprar_remedio" && existing ? `🔁 Reposição de ${existing.name} (já na rotina)` : "",
          kind === "comprar_remedio" && draftSummary(draft) ? `💊 ${draftSummary(draft)}` : "",
          s("especialidade") && kind !== "comprar_remedio" ? `🩺 ${s("especialidade")}` : "",
          s("solicitado_por") && `Pedido por ${s("solicitado_por")}`,
          s("compromisso_id") ? `🔗 Da consulta ${appt(s("compromisso_id"))}` : "",
          s("prazo") && /^\d{4}-\d{2}-\d{2}$/.test(s("prazo")) ? `📅 Resolver até ${formatPlainDate(s("prazo"))}` : "",
          s("observacoes"),
          "🔔 A família recebe aviso agora e lembrete diário às 9h até resolver.",
        ].filter(Boolean) as string[],
      };
    }
    case "concluir_pendencia": {
      const t = lk.pendings?.get(s("pendencia_id"));
      const res = (s("resultado") || "feito") as PendingResolution;
      const lines: string[] = [];
      if (!t) lines.push("Pendência não encontrada.");
      if (t && (res === "comprado" || res === "ja_tinha") && !t.medication_id) {
        const m = medFromDraft({ title: t.title, med_draft: t.med_draft, requested_by: null }, /^\d{4}-\d{2}-\d{2}$/.test(s("inicio_remedio")) ? s("inicio_remedio") : todayBR());
        const times = Array.isArray(input.horarios) ? (input.horarios as unknown[]).map(String) : m.times ?? [];
        lines.push(`💊 Entra na rotina: ${m.name}${m.dosage ? ` · ${m.dosage}` : ""}`);
        lines.push(`🕒 ${m.as_needed ? "Se necessário" : times.length ? times.join(", ") : "sem horário — diga os horários"}`);
        lines.push(`📅 A partir de ${formatPlainDate(m.start_date!)}${m.end_date ? ` até ${formatPlainDate(m.end_date)}` : " · uso contínuo"}`);
      }
      if (res === "agendado") {
        lines.push(s("data_hora") ? `📅 ${localLabel(s("data_hora"))}` : "📅 Falta data e hora");
        if (s("local")) lines.push(`📍 ${s("local")}`);
        if (s("profissional")) lines.push(`🩺 ${s("profissional")}`);
        if (companion()) lines.push(`👤 Acompanhante: ${companion()}`);
        if (s("preparo")) lines.push(`⚠️ Preparo: ${s("preparo")}`);
      }
      if (s("motivo")) lines.push(s("motivo"));
      return { title: `${RESOLUTION_LABEL[res] ?? "Concluir"}: ${t?.title ?? "pendência"}`, lines };
    }
    case "convidar_pessoa":
      return {
        title: `Convidar ${s("nome") || s("email")}`,
        lines: [s("nome") && `E-mail: ${s("email")}`, `Acesso: ${ROLE_LABEL[s("papel") as MemberRole] ?? s("papel")}`, s("parentesco") && `Parentesco: ${s("parentesco")}`].filter(Boolean) as string[],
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
  input = normalizeMedInput(name, input);
  try {
    switch (name) {
      case "criar_compromisso": {
        const row = { ...apptRow(input, false), patient_id: patientId };
        const { data, error } = await supabase.from("appointments").insert(row).select().single();
        if (error || !data) return { ok: false, error: error?.message ?? "Não foi possível agendar." };
        // O push de novo compromisso sai do trigger appointments_push_new (migração 0005).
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

      case "criar_remedio":
      case "atualizar_remedio": {
        const isNew = name === "criar_remedio";
        const id = str(input.remedio_id);
        if (!isNew && (!id || !UUID.test(id))) return { ok: false, error: "Remédio inválido." };
        const row: Record<string, unknown> = {};
        const setIf = (col: string, v: unknown) => {
          if (v !== undefined && v !== null) row[col] = v;
        };
        setIf("name", str(input.nome));
        setIf("dosage", str(input.dose));
        setIf("instructions", str(input.como_tomar));
        setIf("reason", str(input.para_que));
        setIf("prescriber", str(input.receitado_por));
        if (Array.isArray(input.horarios)) {
          const times = [...new Set((input.horarios as unknown[]).map(String).map((t) => t.trim()))].sort();
          if (times.some((t) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t))) return { ok: false, error: "Horário inválido." };
          row.times = times;
        }
        if (Array.isArray(input.dias_semana)) {
          const days = [...new Set((input.dias_semana as unknown[]).map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
          row.days_of_week = days.length === 0 || days.length === 7 ? null : days;
        }
        if (typeof input.se_necessario === "boolean") {
          row.as_needed = input.se_necessario;
          if (input.se_necessario) row.times = [];
        }
        if (typeof input.alertas === "boolean") row.notify = input.alertas;
        const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
        const fim = str(input.fim);
        if (fim) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(fim)) return { ok: false, error: "Data de término inválida." };
          row.end_date = fim;
        }
        if (input.ativo === false) Object.assign(row, { active: false, end_date: today });
        if (input.ativo === true) Object.assign(row, { active: true, end_date: fim ?? null });

        if (isNew) {
          if (!row.name) return { ok: false, error: "Informe o nome do remédio." };
          const inicio = str(input.inicio);
          row.start_date = inicio && /^\d{4}-\d{2}-\d{2}$/.test(inicio) ? inicio : today;
          row.times ??= [];
          if (!row.as_needed && !(row.times as string[]).length) return { ok: false, error: "Informe os horários ou marque 'se necessário'." };
          row.notify ??= true;
          const { data, error } = await supabase.from("medications").insert({ ...row, patient_id: patientId }).select("id, name").single();
          if (error || !data) return { ok: false, error: medDbError(error, "Sem permissão para cadastrar remédios.") };
          let extra = "";
          if (row.notify && !row.as_needed) {
            const { data: me } = await supabase.from("patient_members").select("med_alerts").eq("patient_id", patientId).eq("user_id", userId).single();
            if (me && !me.med_alerts) {
              await supabase.rpc("set_med_alerts", { p_patient: patientId, p_on: true });
              extra = " Alertas de remédio ativados para você.";
            } else extra = " Alertas ligados.";
          }
          return { ok: true, message: `Remédio cadastrado: ${data.name}.${extra}`, url: `/p/${patientId}/remedios` };
        }
        if (!Object.keys(row).length) return { ok: false, error: "Nada para alterar." };
        const { data, error } = await supabase.from("medications").update(row).eq("id", id!).eq("patient_id", patientId).select("id, name");
        if (error || !data?.length) return { ok: false, error: medDbError(error, "Sem permissão para alterar este remédio.") };
        return { ok: true, message: `Remédio atualizado: ${data[0].name}`, url: `/p/${patientId}/remedios` };
      }

      case "registrar_dose": {
        const id = str(input.remedio_id);
        const when = fromLocalInputSafe(str(input.horario) ?? undefined);
        const status = str(input.status);
        if (!id || !UUID.test(id) || !when || (status !== "tomado" && status !== "pulado")) return { ok: false, error: "Dose inválida." };
        const { error } = await supabase.from("medication_doses").upsert(
          { medication_id: id, patient_id: patientId, scheduled_for: when, status, recorded_by: userId, recorded_at: new Date().toISOString() },
          { onConflict: "medication_id,scheduled_for" },
        );
        if (error) return { ok: false, error: "Não foi possível registrar a dose." };
        return { ok: true, message: status === "tomado" ? "Dose registrada como tomada." : "Dose registrada como pulada.", url: `/p/${patientId}/remedios` };
      }

      case "salvar_contato": {
        const name = str(input.nome);
        if (!name) return { ok: false, error: "Falta o nome do contato." };
        const fields = {
          kind: isKind(input.tipo) ? input.tipo : "medico",
          name: name.slice(0, 160),
          specialty: str(input.especialidade),
          phone: str(input.telefone),
          whatsapp: str(input.whatsapp),
          email: str(input.email)?.toLowerCase() ?? null,
          address: str(input.endereco),
          website: str(input.site),
          notes: str(input.observacoes),
        };
        const id = str(input.contato_id);
        // Na atualização, campo vazio não apaga o que já existe
        const patch = Object.fromEntries(Object.entries(fields).filter(([, v]) => v != null));
        const { data, error } = id
          ? await supabase.from("care_contacts").update(patch).eq("id", id).eq("patient_id", patientId).select("id").single()
          : await supabase.from("care_contacts").insert({ ...fields, patient_id: patientId }).select("id").single();
        if (error || !data) {
          console.error("[contacts]", error?.code, error?.message);
          return { ok: false, error: error?.message?.includes("care_contacts") ? "Rode a migração 0010_contatos.sql no Supabase." : "Não foi possível salvar o contato." };
        }
        return { ok: true, message: `Contato ${id ? "atualizado" : "salvo"}.`, url: `/p/${patientId}/contatos#c-${data.id}` };
      }

      case "registrar_relato": {
        const body = str(input.texto);
        if (!body) return { ok: false, error: "Relato vazio." };
        const when = fromLocalInputSafe(str(input.quando) ?? undefined);
        const row = {
          patient_id: patientId,
          author_id: userId,
          body: body.slice(0, 4000),
          mood: cleanMood(input.humor),
          symptoms: cleanList(input.sintomas).map((x) => x.toLowerCase()),
          intensity: cleanIntensity(input.intensidade),
          meds_taken: cleanList(input.remedios_tomados),
          source: "assistente",
          ...(when && new Date(when).getTime() <= Date.now() + 5 * 60_000 ? { occurred_at: when } : {}),
        };
        const { data, error } = await supabase.from("journal_entries").insert(row).select("id, patient_id, body, mood, symptoms, intensity, meds_taken").single();
        if (error || !data) {
          console.error("[journal]", error?.code, error?.message);
          return { ok: false, error: error?.message?.includes("journal_entries") ? "Rode a migração 0007_diario.sql no Supabase." : "Não foi possível salvar o relato." };
        }
        await notifyJournalEntry(data, userId);
        return { ok: true, message: "Relato salvo no Diário.", url: `/p/${patientId}/diario#r-${data.id}` };
      }

      case "criar_pendencia": {
        const kind = isPendingKind(input.tipo) ? input.tipo : null;
        if (!kind) return { ok: false, error: "Tipo de pendência inválido." };
        const title = defaultTitle(kind, str(input.titulo) ?? "");
        const medId = str(input.remedio_id);
        const draft = cleanDraft(input.remedio);
        const t = await createPendingTask(supabase, patientId, userId, {
          kind,
          title,
          details: str(input.observacoes),
          specialty: str(input.especialidade),
          requested_by: str(input.solicitado_por),
          source: kind === "comprar_remedio" ? "receita" : "assistente",
          source_appointment_id: str(input.compromisso_id),
          due_date: str(input.prazo),
          medication_id: kind === "comprar_remedio" && medId && UUID.test(medId) ? medId : null,
          med_draft: kind === "comprar_remedio" ? { nome: title.replace(/^comprar\s+/i, ""), receitado_por: str(input.solicitado_por) ?? undefined, ...(draft ?? {}) } : null,
        });
        return { ok: true, message: `Pendência criada: ${t.title}. A família foi avisada.`, url: `/p/${patientId}/pendencias/${t.id}` };
      }

      case "concluir_pendencia": {
        const id = str(input.pendencia_id);
        const res = str(input.resultado) as PendingResolution | null;
        if (!id || !UUID.test(id) || !res || !["comprado", "ja_tinha", "agendado", "feito", "nao_fara"].includes(res)) return { ok: false, error: "Pendência inválida." };
        const { data: tRow } = await supabase.from("pending_tasks").select("id, kind, title, med_draft, medication_id, requested_by, specialty, details, status").eq("id", id).eq("patient_id", patientId).maybeSingle();
        if (!tRow) return { ok: false, error: "Pendência não encontrada." };
        const t = tRow as unknown as PendingTask;
        if (t.status !== "aberta") return { ok: false, error: "Esta pendência já foi encerrada." };
        const note = str(input.motivo);
        if (res === "nao_fara" && !note) return { ok: false, error: "Diga o motivo." };

        if ((res === "comprado" || res === "ja_tinha") && t.kind === "comprar_remedio" && !t.medication_id) {
          const inicio = str(input.inicio_remedio);
          const m = medFromDraft(t, inicio && /^\d{4}-\d{2}-\d{2}$/.test(inicio) ? inicio : todayBR());
          if (Array.isArray(input.horarios)) {
            const times = [...new Set((input.horarios as unknown[]).map((x) => String(x).trim()))].sort();
            if (times.some((x) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(x))) return { ok: false, error: "Horário inválido." };
            m.times = times;
            if (times.length) m.as_needed = false;
          }
          if (!m.as_needed && !m.times?.length) return { ok: false, error: "Faltam os horários do remédio: diga em que horários vai tomar." };
          const { data: med, error } = await supabase.from("medications").insert({ ...m, patient_id: patientId }).select("id, name").single();
          if (error || !med) return { ok: false, error: medDbError(error, "Sem permissão para cadastrar remédios.") };
          try {
            await closePendingTask(supabase, patientId, id, userId, res, { note, medication_id: med.id, pushExtra: `${med.name} entrou na rotina de remédios.` });
          } catch (e) {
            await supabase.from("medications").delete().eq("id", med.id);
            return { ok: false, error: (e as Error).message };
          }
          if (!m.as_needed) {
            const { data: me } = await supabase.from("patient_members").select("med_alerts").eq("patient_id", patientId).eq("user_id", userId).single();
            if (me && !me.med_alerts) await supabase.rpc("set_med_alerts", { p_patient: patientId, p_on: true });
          }
          return { ok: true, message: `${med.name} entrou na rotina e a pendência foi encerrada.`, url: `/p/${patientId}/remedios` };
        }

        if (res === "agendado") {
          if (t.kind !== "agendar_exame" && t.kind !== "agendar_consulta") return { ok: false, error: "Esta pendência não é de agendamento." };
          if (!str(input.data_hora)) return { ok: false, error: "Falta a data e a hora." };
          const what = t.title.replace(/^agendar\s+(consulta:\s*)?/i, "").trim() || t.title;
          const row = {
            ...apptRow(
              {
                tipo: t.kind === "agendar_exame" ? "exame" : "consulta",
                titulo: what.charAt(0).toUpperCase() + what.slice(1),
                especialidade: t.specialty ?? (t.kind === "agendar_consulta" ? what : undefined),
                profissional: input.profissional,
                local: input.local,
                inicio: input.data_hora,
                acompanhante_id: input.acompanhante_id,
                acompanhante_nome: input.acompanhante_nome,
                preparo: str(input.preparo) ?? t.details ?? undefined,
              },
              false,
            ),
            patient_id: patientId,
          };
          const { data: ap, error } = await supabase.from("appointments").insert(row).select("id, title, starts_at").single();
          if (error || !ap) return { ok: false, error: error?.message ?? "Não foi possível agendar." };
          try {
            await closePendingTask(supabase, patientId, id, userId, "agendado", { note, result_appointment_id: ap.id });
          } catch (e) {
            await supabase.from("appointments").delete().eq("id", ap.id);
            return { ok: false, error: (e as Error).message };
          }
          return { ok: true, message: `Agendado: ${ap.title} — ${formatDateTime(ap.starts_at)}. Pendência encerrada.`, url: `/p/${patientId}/agenda/${ap.id}` };
        }

        await closePendingTask(supabase, patientId, id, userId, res, { note });
        if (t.medication_id && (res === "comprado" || res === "ja_tinha")) await supabase.from("medications").update({ active: true }).eq("id", t.medication_id).eq("patient_id", patientId);
        return { ok: true, message: `Pendência encerrada: ${t.title}.`, url: `/p/${patientId}/pendencias/${id}` };
      }

      case "convidar_pessoa": {
        const email = str(input.email)?.toLowerCase();
        const role = str(input.papel);
        if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !role || !["family", "companion", "patient"].includes(role)) {
          return { ok: false, error: "Convite inválido." };
        }
        const { data, error } = await supabase
          .from("invitations")
          .insert({ patient_id: patientId, email, role, relationship: str(input.parentesco), full_name: str(input.nome) })
          .select("token")
          .single();
        if (error || !data) return { ok: false, error: "Só o administrador pode convidar." };
        return { ok: true, message: `Convite criado para ${str(input.nome) ?? email}.`, inviteUrl: `${ctx.origin}/convite/${data.token}`, url: `/p/${patientId}/familia?convite=${data.token}` };
      }

      default:
        return { ok: false, error: "Ação desconhecida." };
    }
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
