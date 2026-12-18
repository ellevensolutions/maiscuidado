import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** Abre o áudio por URL assinada curta (respeita o acesso do usuário). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  const { data: rec } = await supabase.from("recordings").select("storage_path").eq("id", id).maybeSingle();
  if (!rec) return new NextResponse("Áudio não encontrado", { status: 404 });
  const { data } = await supabase.storage.from("documents").createSignedUrl(rec.storage_path, 300);
  if (!data) return new NextResponse("Não foi possível abrir o áudio", { status: 500 });
  return NextResponse.redirect(data.signedUrl, { headers: { "Cache-Control": "no-store" } });
}
