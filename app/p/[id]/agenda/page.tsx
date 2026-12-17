import Link from "next/link";
import { requireMember } from "@/lib/access";
import { Empty, Main, TopBar } from "@/components/ui";
import { AppointmentCard } from "@/components/AppointmentCard";
import { APPT_SELECT } from "@/lib/queries";
import { dayKey, formatDayHeader } from "@/lib/dates";
import type { Appointment } from "@/lib/types";

export default async function AgendaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ver?: string }> }) {
  const { id } = await params;
  const { ver } = await searchParams;
  const past = ver === "anteriores";
  const { supabase, full } = await requireMember(id);

  const cutoff = new Date(Date.now() - 3 * 3600_000).toISOString();
  let q = supabase.from("appointments").select(APPT_SELECT).eq("patient_id", id);
  q = past ? q.lt("starts_at", cutoff).order("starts_at", { ascending: false }).limit(100) : q.gte("starts_at", cutoff).order("starts_at");
  const { data } = await q;
  const list = (data ?? []) as Appointment[];

  const groups = new Map<string, Appointment[]>();
  for (const a of list) {
    const k = dayKey(a.starts_at);
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }

  return (
    <>
      <TopBar
        title="Agenda"
        back={`/p/${id}`}
        right={
          full && (
            <Link href={`/p/${id}/agenda/nova`} className="btn-primary px-3 py-2 text-sm">
              + Agendar
            </Link>
          )
        }
      />
      <Main>
        <div className="grid grid-cols-2 rounded-xl bg-stone-200 p-1 text-sm font-semibold">
          <Link href={`/p/${id}/agenda`} className={`rounded-lg py-2 text-center ${!past ? "bg-white shadow" : "text-stone-600"}`}>
            Próximos
          </Link>
          <Link href={`/p/${id}/agenda?ver=anteriores`} className={`rounded-lg py-2 text-center ${past ? "bg-white shadow" : "text-stone-600"}`}>
            Histórico
          </Link>
        </div>
        {!full && (
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
            Como acompanhante, você vê apenas as consultas em que foi indicado.
          </p>
        )}
        {groups.size === 0 ? (
          <Empty>{past ? "Nenhum registro anterior." : "Nenhum compromisso futuro."}</Empty>
        ) : (
          [...groups.entries()].map(([k, items]) => (
            <section key={k} className="space-y-2">
              <h2 className="text-sm font-semibold capitalize text-stone-500">{formatDayHeader(items[0].starts_at)}</h2>
              {items.map((a) => (
                <AppointmentCard key={a.id} a={a} showDate={false} />
              ))}
            </section>
          ))
        )}
      </Main>
    </>
  );
}
