import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { anthropic, AI_MODEL } from "@/lib/ai";
import { assistantSystemPrompt, buildRecordContext } from "@/lib/assistant";
import { logUsage, withinDailyLimit } from "@/lib/usage";
import type { MemberRole } from "@/lib/types";

export const dynamic = "force-dynamic";

type ChatMessage = { role: "user" | "assistant"; content: string };

/** Responde perguntas sobre o prontuário, em streaming de texto. */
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

  if (!(await withinDailyLimit(user.id, "assistente"))) {
    return NextResponse.json({ error: "Limite diário de perguntas atingido. Tente amanhã." }, { status: 429 });
  }

  const body = (await request.json().catch(() => null)) as { messages?: ChatMessage[] } | null;
  const messages = (body?.messages ?? [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return NextResponse.json({ error: "Pergunta vazia" }, { status: 400 });
  }
  while (messages.length && messages[0].role !== "user") messages.shift();

  let system: string;
  try {
    const ctx = await buildRecordContext(supabase, patientId);
    const profile = member.profiles as unknown as { full_name: string | null; email: string | null } | null;
    system = assistantSystemPrompt({
      patientName: ctx.patientName,
      userName: profile?.full_name || profile?.email || "Familiar",
      userRole: member.role as MemberRole,
      record: ctx.text,
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }

  let stream;
  try {
    stream = anthropic().messages.stream({ model: AI_MODEL, max_tokens: 1200, system, messages });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 503 });
  }

  const encoder = new TextEncoder();
  const readable = new ReadableStream<Uint8Array>({
    async start(controller) {
      stream.on("text", (delta) => controller.enqueue(encoder.encode(delta)));
      try {
        const final = await stream.finalMessage();
        await logUsage({
          user_id: user.id,
          patient_id: patientId,
          kind: "assistente",
          input_tokens: final.usage.input_tokens,
          output_tokens: final.usage.output_tokens,
        });
      } catch (e) {
        console.error("assistente", e);
        controller.enqueue(encoder.encode("\n\n[Não consegui responder agora. Tente de novo em instantes.]"));
      } finally {
        controller.close();
      }
    },
    cancel() {
      stream.abort();
    },
  });

  return new Response(readable, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}
