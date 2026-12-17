import { redirect } from "next/navigation";
import { requireMember } from "@/lib/access";
import { ErrorBox, Main, TopBar } from "@/components/ui";
import { AppointmentForm } from "@/components/AppointmentForm";
import { saveAppointment } from "../../actions";
import { MEMBER_SELECT } from "@/lib/queries";
import type { Member } from "@/lib/types";

export default async function NovaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string }> }) {
  const { id } = await params;
  const { erro } = await searchParams;
  const { supabase, full } = await requireMember(id);
  if (!full) redirect(`/p/${id}/agenda`);
  const { data: members } = await supabase.from("patient_members").select(MEMBER_SELECT).eq("patient_id", id).neq("role", "patient");

  return (
    <>
      <TopBar title="Novo agendamento" back={`/p/${id}/agenda`} />
      <Main>
        <ErrorBox message={erro} />
        <AppointmentForm action={saveAppointment.bind(null, id, null)} members={(members ?? []) as unknown as Member[]} />
      </Main>
    </>
  );
}
