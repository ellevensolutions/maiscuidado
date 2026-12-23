import { redirect } from "next/navigation";
import { requireMember } from "@/lib/access";
import { ErrorBox, Main, TopBar } from "@/components/ui";
import { PendingForm } from "@/components/PendingForm";
import { formatDate } from "@/lib/dates";
import { isPendingKind } from "@/lib/pending";
import { createPending } from "../../actions";

export default async function NovaPendenciaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erro?: string; tipo?: string; consulta?: string }>;
}) {
  const { id } = await params;
  const { erro, tipo, consulta } = await searchParams;
  const { supabase, full } = await requireMember(id);
  if (!full) redirect(`/p/${id}`);

  // Consultas dos últimos 90 dias (e de hoje), para dizer de onde veio o pedido
  const { data: appts } = await supabase
    .from("appointments")
    .select("id, title, professional, starts_at")
    .eq("patient_id", id)
    .gte("starts_at", new Date(Date.now() - 90 * 864e5).toISOString())
    .lte("starts_at", new Date(Date.now() + 864e5).toISOString())
    .neq("status", "cancelado")
    .order("starts_at", { ascending: false })
    .limit(30);

  return (
    <>
      <TopBar title="Nova pendência" back={`/p/${id}/pendencias`} />
      <Main>
        <ErrorBox message={erro} />
        <PendingForm
          action={createPending.bind(null, id)}
          initialKind={isPendingKind(tipo) ? tipo : undefined}
          initialAppt={consulta}
          appointments={(appts ?? []).map((a) => ({ id: a.id, label: `${formatDate(a.starts_at)} · ${a.title}`, professional: a.professional }))}
        />
      </Main>
    </>
  );
}
