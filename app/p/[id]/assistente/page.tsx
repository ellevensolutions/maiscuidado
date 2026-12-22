import { requireMember } from "@/lib/access";
import { Main, TopBar } from "@/components/ui";
import { AssistantChat } from "@/components/AssistantChat";

export default async function AssistentePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ receita?: string; q?: string }>;
}) {
  const { id } = await params;
  const { receita, q } = await searchParams;
  const { supabase, full } = await requireMember(id);
  const { data: p } = await supabase.from("patients").select("full_name").eq("id", id).single();
  const firstName = p?.full_name?.split(" ")[0] ?? "o paciente";

  // Receitas já guardadas para o assistente ler (RLS garante o acesso)
  const ids = (receita ?? "").split(",").filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 4);
  let docs: { id: string; title: string; mime_type: string | null }[] = [];
  if (ids.length && full) {
    const { data } = await supabase.from("documents").select("id, title, mime_type").eq("patient_id", id).in("id", ids);
    docs = data ?? [];
  }

  return (
    <>
      <TopBar title="Assistente" back={`/p/${id}`} />
      <Main>
        <AssistantChat patientId={id} patientFirstName={firstName} initialDocs={docs} initialQuestion={q?.slice(0, 2000)} />
      </Main>
    </>
  );
}
