import { notFound, redirect } from "next/navigation";
import { requireMember } from "@/lib/access";
import { ErrorBox, Main, TopBar } from "@/components/ui";
import { AppointmentForm } from "@/components/AppointmentForm";
import { MEMBER_SELECT } from "@/lib/queries";
import type { PendingTask } from "@/lib/pending";
import { PENDING_SELECT } from "@/lib/pending-server";
import type { Member } from "@/lib/types";
import { resolveSchedule } from "../../../actions";

/** "Agendei": informa data, hora e local; vira compromisso na agenda. */
export default async function AgendeiPage({ params, searchParams }: { params: Promise<{ id: string; taskId: string }>; searchParams: Promise<{ erro?: string }> }) {
  const { id, taskId } = await params;
  const { erro } = await searchParams;
  const { supabase, full } = await requireMember(id);
  if (!full) redirect(`/p/${id}`);
  const [{ data }, { data: members }] = await Promise.all([
    supabase.from("pending_tasks").select(PENDING_SELECT).eq("id", taskId).eq("patient_id", id).maybeSingle(),
    supabase.from("patient_members").select(MEMBER_SELECT).eq("patient_id", id).neq("role", "patient"),
  ]);
  if (!data) notFound();
  const t = data as unknown as PendingTask;
  if (t.status !== "aberta" || (t.kind !== "agendar_exame" && t.kind !== "agendar_consulta")) redirect(`/p/${id}/pendencias/${taskId}`);

  const isExam = t.kind === "agendar_exame";
  const what = t.title.replace(/^agendar\s+(consulta:\s*)?/i, "").trim() || t.title;
  const prep = [t.details, t.requested_by ? `Pedido por ${t.requested_by}` : null].filter(Boolean).join("\n");

  return (
    <>
      <TopBar title="Agendei" back={`/p/${id}/pendencias/${taskId}`} />
      <Main>
        <ErrorBox message={erro} />
        <p className="rounded-xl bg-brand-50 p-3 text-sm text-brand-900">
          Informe a data, a hora e o local. Ao salvar, o {isExam ? "exame" : "atendimento"} entra na agenda, a família é avisada e a pendência é encerrada.
        </p>
        <AppointmentForm
          action={resolveSchedule.bind(null, id, taskId)}
          members={(members ?? []) as unknown as Member[]}
          initial={{
            kind: isExam ? "exame" : "consulta",
            title: what.charAt(0).toUpperCase() + what.slice(1),
            specialty: t.specialty ?? (isExam ? null : what),
            preparation: prep || null,
          }}
        />
      </Main>
    </>
  );
}
