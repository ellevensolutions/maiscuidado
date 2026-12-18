import { requireMember } from "@/lib/access";
import { Main, TopBar } from "@/components/ui";
import { AssistantChat } from "@/components/AssistantChat";

export default async function AssistentePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireMember(id);
  const { data: p } = await supabase.from("patients").select("full_name").eq("id", id).single();
  const firstName = p?.full_name?.split(" ")[0] ?? "o paciente";
  return (
    <>
      <TopBar title="Assistente" back={`/p/${id}`} />
      <Main>
        <AssistantChat patientId={id} patientFirstName={firstName} />
      </Main>
    </>
  );
}
