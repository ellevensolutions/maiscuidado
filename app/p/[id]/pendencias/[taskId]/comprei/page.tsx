import { notFound, redirect } from "next/navigation";
import { requireMember } from "@/lib/access";
import { ErrorBox, Main, TopBar } from "@/components/ui";
import { MedicationForm } from "@/components/MedicationForm";
import { medFromDraft, todayBR, type PendingTask } from "@/lib/pending";
import { PENDING_SELECT } from "@/lib/pending-server";
import { resolvePurchase } from "../../../actions";

/** "Comprei": confere a posologia da receita e coloca o remédio na rotina. */
export default async function CompreiPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; taskId: string }>;
  searchParams: Promise<{ erro?: string; como?: string }>;
}) {
  const { id, taskId } = await params;
  const { erro, como } = await searchParams;
  const { supabase, full } = await requireMember(id);
  if (!full) redirect(`/p/${id}`);
  const { data } = await supabase.from("pending_tasks").select(PENDING_SELECT).eq("id", taskId).eq("patient_id", id).maybeSingle();
  if (!data) notFound();
  const t = data as unknown as PendingTask;
  if (t.status !== "aberta" || t.kind !== "comprar_remedio") redirect(`/p/${id}/pendencias/${taskId}`);

  const resolution = como === "ja_tinha" ? "ja_tinha" : "comprado";
  const today = todayBR();
  const initial = medFromDraft(t, today);
  const guessed = !t.med_draft?.horarios?.length && !t.med_draft?.se_necessario;

  return (
    <>
      <TopBar title={resolution === "ja_tinha" ? "Já tenho em casa" : "Comprei"} back={`/p/${id}/pendencias/${taskId}`} />
      <Main>
        <ErrorBox message={erro} />
        <p className="rounded-xl bg-brand-50 p-3 text-sm text-brand-900">
          Confira a posologia e quando vai começar. Ao salvar, <b>{initial.name}</b> entra na rotina de remédios com os alertas de horário e a pendência é encerrada.
          {guessed ? " A receita não tinha horário: escolha os horários abaixo." : ""}
        </p>
        <MedicationForm action={resolvePurchase.bind(null, id, taskId, resolution)} initial={initial} today={today} />
      </Main>
    </>
  );
}
