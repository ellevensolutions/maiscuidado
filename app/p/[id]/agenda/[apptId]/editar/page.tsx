import { notFound, redirect } from "next/navigation";
import { requireMember } from "@/lib/access";
import { ErrorBox, Main, TopBar } from "@/components/ui";
import { AppointmentForm } from "@/components/AppointmentForm";
import { saveAppointment } from "../../../actions";
import { MEMBER_SELECT } from "@/lib/queries";
import { toLocalInput } from "@/lib/dates";
import type { Appointment, Member } from "@/lib/types";

export default async function EditarPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; apptId: string }>;
  searchParams: Promise<{ erro?: string }>;
}) {
  const { id, apptId } = await params;
  const { erro } = await searchParams;
  const { supabase, full } = await requireMember(id);
  if (!full) redirect(`/p/${id}/agenda/${apptId}`);
  const [{ data: a }, { data: members }] = await Promise.all([
    supabase.from("appointments").select("*").eq("id", apptId).eq("patient_id", id).single<Appointment>(),
    supabase.from("patient_members").select(MEMBER_SELECT).eq("patient_id", id).neq("role", "patient"),
  ]);
  if (!a) notFound();

  return (
    <>
      <TopBar title="Editar agendamento" back={`/p/${id}/agenda/${apptId}`} />
      <Main>
        <ErrorBox message={erro} />
        <AppointmentForm
          isEdit
          action={saveAppointment.bind(null, id, apptId)}
          members={(members ?? []) as unknown as Member[]}
          initial={{ ...a, starts_local: toLocalInput(a.starts_at), ends_local: toLocalInput(a.ends_at) }}
        />
      </Main>
    </>
  );
}
