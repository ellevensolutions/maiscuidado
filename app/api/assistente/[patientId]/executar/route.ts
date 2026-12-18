import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { executeAction } from "@/lib/assistant-tools";
import { appOrigin } from "@/lib/url";
import type { MemberRole } from "@/lib/types";

const COMPANION_ACTIONS = new Set(["registrar_anotacao", "anexar_documento", "registrar_dose"]);

/** Executa uma ação proposta pelo assistente, depois que a pessoa confirmou. */
export async function POST(request: Request, { params }: { params: Promise<{ patientId: string }> }) {
  const { patientId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });

  const { data: member } = await supabase
    .from("patient_members")
    .select("role")
    .eq("patient_id", patientId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!member) return NextResponse.json({ ok: false, error: "Sem acesso" }, { status: 403 });
  const role = member.role as MemberRole;

  const body = (await request.json().catch(() => null)) as {
    name?: string;
    input?: Record<string, unknown>;
    upload?: { path: string; mime: string | null; size: number | null };
  } | null;
  if (!body?.name || !body.input || typeof body.input !== "object") {
    return NextResponse.json({ ok: false, error: "Ação inválida" }, { status: 400 });
  }
  if (role === "companion" && !COMPANION_ACTIONS.has(body.name)) {
    return NextResponse.json({ ok: false, error: "Acompanhantes podem anotar, anexar documentos e registrar doses." }, { status: 403 });
  }
  if (body.name === "convidar_pessoa" && role !== "owner") {
    return NextResponse.json({ ok: false, error: "Só o administrador pode convidar." }, { status: 403 });
  }

  const result = await executeAction(
    supabase,
    { patientId, userId: user.id, origin: await appOrigin() },
    body.name,
    body.input,
    body.upload,
  );
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
