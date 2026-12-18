import { notFound, redirect } from "next/navigation";
import { requireMember } from "@/lib/access";
import { ErrorBox, Main, TopBar } from "@/components/ui";
import { MedicationForm } from "@/components/MedicationForm";
import { todaySP } from "@/lib/meds-server";
import type { Medication } from "@/lib/meds";
import { deleteMedication, saveMedication, setMedicationActive } from "../../actions";

export default async function EditarRemedio({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; medId: string }>;
  searchParams: Promise<{ erro?: string }>;
}) {
  const { id, medId } = await params;
  const { erro } = await searchParams;
  const { supabase, full } = await requireMember(id);
  if (!full) redirect(`/p/${id}/remedios`);
  const { data: med } = await supabase.from("medications").select("*").eq("id", medId).eq("patient_id", id).single<Medication>();
  if (!med) notFound();

  return (
    <>
      <TopBar title={med.name} back={`/p/${id}/remedios`} />
      <Main>
        <ErrorBox message={erro} />
        <MedicationForm action={saveMedication.bind(null, id, medId)} initial={med} today={todaySP()} />
        <form action={setMedicationActive.bind(null, id, medId, !med.active)}>
          <button className="btn-secondary w-full">{med.active ? "⏸ Suspender (encerra hoje)" : "▶ Voltar a usar"}</button>
        </form>
        <details className="pt-2">
          <summary className="cursor-pointer text-sm text-stone-500">Excluir remédio</summary>
          <form action={deleteMedication.bind(null, id, medId)} className="mt-2">
            <button className="btn-danger w-full">Excluir definitivamente (apaga o histórico de doses)</button>
          </form>
        </details>
      </Main>
    </>
  );
}
