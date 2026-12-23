import { NextResponse } from "next/server";
import type Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@/lib/supabase/server";
import { anthropic, AI_MODEL } from "@/lib/ai";
import { assistantSystemPrompt, buildRecordContext } from "@/lib/assistant";
import { actionInstructions, buildPreview, toolsForRole } from "@/lib/assistant-tools";
import { logUsage, withinDailyLimit } from "@/lib/usage";
import type { MemberRole } from "@/lib/types";

export const dynamic = "force-dynamic";

type ChatMessage = { role: "user" | "assistant"; content: string };
type Attachment = { name: string; media_type: string; data: string };

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
const MAX_ATTACHMENTS = 4;
const MAX_B64 = 8 * 1024 * 1024; // ~6 MB por arquivo
const MAX_TOTAL_B64 = 24 * 1024 * 1024;

/**
 * Chat do assistente. Resposta em NDJSON:
 *   {"t":"text","d":"..."}  trechos de texto
 *   {"t":"proposal", id, name, input, preview}  ações para a pessoa confirmar
 *   {"t":"error","d":"..."}
 */
export async function POST(request: Request, { params }: { params: Promise<{ patientId: string }> }) {
  const { patientId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const { data: member } = await supabase
    .from("patient_members")
    .select("role, profiles(full_name, email)")
    .eq("patient_id", patientId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!member) return NextResponse.json({ error: "Sem acesso" }, { status: 403 });
  const role = member.role as MemberRole;

  if (!(await withinDailyLimit(user.id, "assistente"))) {
    return NextResponse.json({ error: "Limite diário de perguntas atingido. Tente amanhã." }, { status: 429 });
  }

  const body = (await request.json().catch(() => null)) as { messages?: ChatMessage[]; attachments?: Attachment[] } | null;
  const history = (body?.messages ?? [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-14)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  while (history.length && history[0].role !== "user") history.shift();
  if (!history.length || history[history.length - 1].role !== "user") {
    return NextResponse.json({ error: "Pergunta vazia" }, { status: 400 });
  }

  // Anexos (só na última mensagem)
  const attachments = (body?.attachments ?? []).slice(0, MAX_ATTACHMENTS);
  let total = 0;
  for (const a of attachments) {
    const okType = a.media_type === "application/pdf" || (IMAGE_TYPES as readonly string[]).includes(a.media_type);
    if (!okType || typeof a.data !== "string" || a.data.length > MAX_B64) {
      return NextResponse.json({ error: `Arquivo não suportado ou grande demais: ${a.name}` }, { status: 400 });
    }
    total += a.data.length;
  }
  if (total > MAX_TOTAL_B64) return NextResponse.json({ error: "Anexos grandes demais. Envie um por vez." }, { status: 400 });

  const messages: Anthropic.MessageParam[] = history
    .filter((m) => m.content.trim() || m === history[history.length - 1])
    .map((m) => ({ role: m.role, content: m.content }));
  const last = messages[messages.length - 1];
  const question = (last.content as string).trim() || "Guarde este documento no prontuário.";
  if (attachments.length) {
    const blocks: Anthropic.ContentBlockParam[] = [];
    attachments.forEach((a, i) => {
      blocks.push({ type: "text", text: `Anexo ${i + 1}: "${a.name}"` });
      if (a.media_type === "application/pdf") {
        blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: a.data } });
      } else {
        blocks.push({ type: "image", source: { type: "base64", media_type: a.media_type as (typeof IMAGE_TYPES)[number], data: a.data } });
      }
    });
    blocks.push({ type: "text", text: question });
    last.content = blocks;
  } else {
    last.content = question;
  }

  let ctx: Awaited<ReturnType<typeof buildRecordContext>>;
  let system: string;
  try {
    ctx = await buildRecordContext(supabase, patientId);
    const profile = member.profiles as unknown as { full_name: string | null; email: string | null } | null;
    system = assistantSystemPrompt({
      patientName: ctx.patientName,
      userName: profile?.full_name || profile?.email || "Familiar",
      userRole: role,
      record: ctx.text,
      actions: actionInstructions(role),
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }

  let stream: ReturnType<ReturnType<typeof anthropic>["messages"]["stream"]>;
  try {
    stream = anthropic().messages.stream({
      model: AI_MODEL,
      max_tokens: 2000,
      system,
      tools: toolsForRole(role),
      messages,
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 503 });
  }

  const encoder = new TextEncoder();
  const send = (c: ReadableStreamDefaultController<Uint8Array>, obj: unknown) => c.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));

  const readable = new ReadableStream<Uint8Array>({
    async start(controller) {
      stream.on("text", (delta: string) => send(controller, { t: "text", d: delta }));
      try {
        const final = await stream.finalMessage();
        const allowed = new Set(toolsForRole(role).map((t) => t.name));
        for (const block of final.content) {
          if (block.type !== "tool_use" || !allowed.has(block.name)) continue;
          const input = (block.input ?? {}) as Record<string, unknown>;
          send(controller, {
            t: "proposal",
            id: block.id,
            name: block.name,
            input,
            preview: buildPreview(block.name, input, {
              appointments: ctx.appointments,
              members: ctx.members,
              medications: ctx.medications,
              pendings: ctx.pendings,
              attachments: attachments.map((a) => ({ name: a.name })),
            }),
          });
        }
        await logUsage({
          user_id: user.id,
          patient_id: patientId,
          kind: "assistente",
          input_tokens: final.usage.input_tokens,
          output_tokens: final.usage.output_tokens,
        });
      } catch (e) {
        console.error("assistente", e);
        send(controller, { t: "error", d: "Não consegui responder agora. Tente de novo em instantes." });
      } finally {
        controller.close();
      }
    },
    cancel() {
      stream.abort();
    },
  });

  return new Response(readable, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}
