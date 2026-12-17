import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** Abre um documento via URL assinada de curta duração (respeita o RLS do usuário). */
export async function GET(request: Request, { params }: { params: Promise<{ docId: string }> }) {
  const { docId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));

  const { data: doc } = await supabase.from("documents").select("storage_path, title").eq("id", docId).maybeSingle();
  if (!doc) return new NextResponse("Documento não encontrado", { status: 404 });

  const { data, error } = await supabase.storage.from("documents").createSignedUrl(doc.storage_path, 120);
  if (error || !data) return new NextResponse("Não foi possível abrir o documento", { status: 500 });
  return NextResponse.redirect(data.signedUrl, { headers: { "Cache-Control": "no-store" } });
}
