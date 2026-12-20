import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { organizeJournalText } from "@/lib/journal-server";
import { logUsage, withinDailyLimit } from "@/lib/usage";

/** Sugere humor, sintomas, intensidade e remédios a partir do texto do relato. Nada é salvo aqui. */
export async function POST(request: Request, { params }: { params: Promise<{ patientId: string }> }) {
  const { patientId } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const { data: member } = await supabase
    .from("patient_members")
    .select("role")
    .eq("patient_id", patientId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!member) return NextResponse.json({ error: "Sem acesso" }, { status: 403 });

  const body = (await request.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) return NextResponse.json({ error: "Escreva ou fale o relato primeiro." }, { status: 400 });
  if (!(await withinDailyLimit(userId, "resumo"))) {
    return NextResponse.json({ error: "Limite diário atingido. Preencha os campos à mão." }, { status: 429 });
  }

  const { data: meds } = await supabase.from("medications").select("name").eq("patient_id", patientId).eq("active", true);
  try {
    const { entry, usage } = await organizeJournalText(text, (meds ?? []).map((m) => m.name as string));
    await logUsage({ user_id: userId, patient_id: patientId, kind: "resumo", input_tokens: usage.input_tokens, output_tokens: usage.output_tokens });
    return NextResponse.json(entry);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
