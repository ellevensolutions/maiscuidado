import { redirect } from "next/navigation";
import { requireMember } from "@/lib/access";
import { ErrorBox, Main, TopBar } from "@/components/ui";
import { ContactForm } from "@/components/ContactForm";
import { isKind } from "@/lib/contacts";
import { saveContact } from "../../actions";

export default async function NovoContato({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erro?: string; nome?: string; tipo?: string; especialidade?: string; endereco?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { full } = await requireMember(id);
  if (!full) redirect(`/p/${id}/contatos`);
  return (
    <>
      <TopBar title="Novo contato" back={`/p/${id}/contatos`} />
      <Main>
        <ErrorBox message={sp.erro} />
        <ContactForm
          action={saveContact.bind(null, id, null)}
          initial={{ name: sp.nome, kind: isKind(sp.tipo) ? sp.tipo : "medico", specialty: sp.especialidade, address: sp.endereco }}
          submitLabel="Salvar contato"
        />
      </Main>
    </>
  );
}
