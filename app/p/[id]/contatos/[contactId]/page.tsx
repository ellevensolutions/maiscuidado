import { notFound, redirect } from "next/navigation";
import { requireMember } from "@/lib/access";
import { ErrorBox, Main, TopBar } from "@/components/ui";
import { ContactForm } from "@/components/ContactForm";
import { ConfirmDelete } from "@/components/ConfirmDelete";
import type { CareContact } from "@/lib/contacts";
import { deleteContact, saveContact } from "../../actions";

export default async function EditarContato({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; contactId: string }>;
  searchParams: Promise<{ erro?: string }>;
}) {
  const { id, contactId } = await params;
  const { erro } = await searchParams;
  const { supabase, full } = await requireMember(id);
  if (!full) redirect(`/p/${id}/contatos`);
  const { data } = await supabase.from("care_contacts").select("*").eq("id", contactId).eq("patient_id", id).maybeSingle();
  if (!data) notFound();
  const c = data as CareContact;
  return (
    <>
      <TopBar title="Editar contato" back={`/p/${id}/contatos`} />
      <Main>
        <ErrorBox message={erro} />
        <ContactForm action={saveContact.bind(null, id, c.id)} initial={c} submitLabel="Salvar alterações" />
        <div className="flex justify-center">
          <ConfirmDelete action={deleteContact.bind(null, id, c.id)} label="Apagar contato" confirmLabel="Confirmar: apagar" />
        </div>
      </Main>
    </>
  );
}
