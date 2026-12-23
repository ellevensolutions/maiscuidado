import Link from "next/link";
import { redirect } from "next/navigation";
import { requireMember } from "@/lib/access";
import { Empty, ErrorBox, Main, TopBar } from "@/components/ui";
import { PendingCard } from "@/components/PendingCard";
import { PENDING_INFO, PENDING_KINDS, isEscalated, type PendingTask } from "@/lib/pending";
import { PENDING_SELECT } from "@/lib/pending-server";
import { memberNames } from "@/lib/pending-names";

/** Pendências: o que precisa ser comprado, agendado ou resolvido. */
export default async function PendenciasPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string }> }) {
  const { id } = await params;
  const { erro } = await searchParams;
  const { supabase, full } = await requireMember(id);
  if (!full) redirect(`/p/${id}`);

  const since = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10);
  const [{ data, error }, names] = await Promise.all([
    supabase.from("pending_tasks").select(PENDING_SELECT).eq("patient_id", id).or(`status.eq.aberta,resolved_at.gte.${since}`).order("created_at", { ascending: false }).limit(200),
    memberNames(supabase, id),
  ]);
  const all = (data ?? []) as unknown as PendingTask[];
  const open = all
    .filter((t) => t.status === "aberta")
    .sort((a, b) => Number(isEscalated(b)) - Number(isEscalated(a)) || a.created_at.localeCompare(b.created_at));
  const done = all.filter((t) => t.status !== "aberta").sort((a, b) => (b.resolved_at ?? "").localeCompare(a.resolved_at ?? ""));

  return (
    <>
      <TopBar
        title="Pendências"
        back={`/p/${id}`}
        right={
          <Link href={`/p/${id}/pendencias/nova`} className="btn-primary px-3 py-2 text-sm">
            + Nova
          </Link>
        }
      />
      <Main>
        <ErrorBox message={erro ?? (error?.message.includes("pending_tasks") ? "Rode a migração 0011_pendencias_notificacoes.sql no Supabase." : undefined)} />
        <p className="text-sm text-stone-600">
          Receitas, pedidos de exame e encaminhamentos viram pendências. A família recebe um lembrete todo dia às 9h até alguém resolver.
        </p>

        {open.length === 0 ? (
          <Empty>Nada pendente agora. 🎉</Empty>
        ) : (
          PENDING_KINDS.map((k) => {
            const items = open.filter((t) => t.kind === k);
            if (!items.length) return null;
            return (
              <section key={k} className="space-y-2">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-stone-500">
                  {PENDING_INFO[k].emoji} {PENDING_INFO[k].label} ({items.length})
                </h2>
                {items.map((t) => (
                  <PendingCard key={t.id} t={t} names={names} />
                ))}
              </section>
            );
          })
        )}

        {done.length > 0 && (
          <details className="space-y-2">
            <summary className="cursor-pointer text-sm font-semibold text-stone-500">Resolvidas nos últimos 45 dias ({done.length})</summary>
            <div className="mt-2 space-y-2">
              {done.map((t) => (
                <PendingCard key={t.id} t={t} names={names} />
              ))}
            </div>
          </details>
        )}
      </Main>
    </>
  );
}
