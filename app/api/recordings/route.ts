import { NextResponse, after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { processRecording } from "@/lib/recordings";
import { withinDailyLimit } from "@/lib/usage";

const UUID = /^[0-9a-f-]{36}$/i;

/** Registra um áudio já enviado ao Storage e inicia a transcrição em segundo plano. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as
    | { patientId?: string; appointmentId?: string; path?: string; mime?: string; size?: number }
    | null;
  const { patientId, appointmentId, path } = body ?? {};
  if (!patientId || !appointmentId || !path || !UUID.test(patientId) || !UUID.test(appointmentId)) {
    return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  }
  if (!path.startsWith(`${patientId}/${appointmentId}/rec-`)) {
    return NextResponse.json({ error: "Caminho do arquivo inválido" }, { status: 400 });
  }
  if (!(await withinDailyLimit(user.id, "transcricao"))) {
    return NextResponse.json({ error: "Limite diário de transcrições atingido. Tente amanhã." }, { status: 429 });
  }

  // RLS garante que a pessoa tem acesso à consulta
  const { data, error } = await supabase
    .from("recordings")
    .insert({
      patient_id: patientId,
      appointment_id: appointmentId,
      storage_path: path,
      mime_type: body?.mime ?? null,
      size_bytes: body?.size ?? null,
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error || !data) return NextResponse.json({ error: error?.message ?? "Erro ao registrar áudio" }, { status: 400 });

  after(() => processRecording(data.id));
  return NextResponse.json({ id: data.id });
}
