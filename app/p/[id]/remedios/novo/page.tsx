import { redirect } from "next/navigation";
import { requireMember } from "@/lib/access";
import { ErrorBox, Main, TopBar } from "@/components/ui";
import { MedicationForm } from "@/components/MedicationForm";
import { todaySP } from "@/lib/meds-server";
import { saveMedication } from "../../actions";

export default async function NovoRemedio({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string }> }) {
  const { id } = await params;
  const { erro } = await searchParams;
  const { full } = await requireMember(id);
  if (!full) redirect(`/p/${id}/remedios`);
  return (
    <>
      <TopBar title="Novo remédio" back={`/p/${id}/remedios`} />
      <Main>
        <ErrorBox message={erro} />
        <MedicationForm action={saveMedication.bind(null, id, null)} today={todaySP()} />
      </Main>
    </>
  );
}
