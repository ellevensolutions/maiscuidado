import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { transcribe } from "@/lib/speech";
import { logUsage, withinDailyLimit } from "@/lib/usage";

const MAX_BYTES = 5 * 1024 * 1024; // perguntas curtas por voz

/** Transcreve uma pergunta falada para o assistente. O áudio não é armazenado. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (!(await withinDailyLimit(user.id, "transcricao"))) {
    return NextResponse.json({ error: "Limite diário de áudio atingido. Digite a pergunta." }, { status: 429 });
  }
  const form = await request.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) return NextResponse.json({ error: "Áudio vazio" }, { status: 400 });
  if (audio.size > MAX_BYTES) return NextResponse.json({ error: "Áudio muito longo" }, { status: 413 });
  try {
    const name = audio instanceof File && audio.name ? audio.name : "pergunta.m4a";
    const t = await transcribe(audio, name, false);
    await logUsage({ user_id: user.id, kind: "transcricao", audio_ms: t.durationMs });
    return NextResponse.json({ text: t.text });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
