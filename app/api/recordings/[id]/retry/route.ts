import { NextResponse, after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { processRecording } from "@/lib/recordings";
import { withinDailyLimit } from "@/lib/usage";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (!(await withinDailyLimit(user.id, "transcricao"))) {
    return NextResponse.json({ error: "Limite diário de transcrições atingido." }, { status: 429 });
  }
  const { data } = await supabase
    .from("recordings")
    .update({ status: "enviado", error: null })
    .eq("id", id)
    .eq("status", "erro")
    .select("id")
    .maybeSingle();
  if (!data) return NextResponse.json({ error: "Não é possível reprocessar" }, { status: 400 });
  after(() => processRecording(id));
  return NextResponse.json({ ok: true });
}
