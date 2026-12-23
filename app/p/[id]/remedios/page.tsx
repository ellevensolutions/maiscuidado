import Link from "next/link";
import { requireMember } from "@/lib/access";
import { Empty, ErrorBox, Main, Section, TopBar } from "@/components/ui";
import { TodayDoses } from "@/components/TodayDoses";
import { loadMedsForDay } from "@/lib/meds-server";
import { scheduleLabel } from "@/lib/meds";
import { formatPlainDate } from "@/lib/dates";
import { setMyMedAlerts } from "../actions";

export default async function RemediosPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string; ok?: string }> }) {
  const { id } = await params;
  const { erro, ok } = await searchParams;
  const { supabase, user, full, simple } = await requireMember(id);
  const [{ meds, logs, day }, { data: me }] = await Promise.all([
    loadMedsForDay(supabase, id),
    supabase.from("patient_members").select("med_alerts").eq("patient_id", id).eq("user_id", user.id).single(),
  ]);
  const active = meds.filter((m) => m.active);
  const inactive = meds.filter((m) => !m.active);
  const alertsOn = Boolean(me?.med_alerts);

  if (simple) {
    return (
      <>
        <TopBar title="Meus remédios" back={`/p/${id}`} />
        <Main>
          <ErrorBox message={erro} />
        {ok && <p className="rounded-xl bg-green-50 p-3 text-sm text-green-800">✅ {ok} {ok.includes("pendên") ? <Link href={`/p/${id}/pendencias`} className="font-semibold underline">Ver pendências</Link> : null}</p>}
          {!alertsOn && (
            <form action={setMyMedAlerts.bind(null, id, true)} className="card space-y-3 border-amber-300 bg-amber-50">
              <p className="text-lg font-semibold">🔔 Quer que o celular avise na hora de cada remédio?</p>
              <button className="btn-primary w-full py-4 text-xl">Sim, quero o aviso</button>
            </form>
          )}
          <Section title="Hoje">
            <TodayDoses patientId={id} meds={meds} logs={logs} day={day} readOnly />
            {!active.some((m) => !m.as_needed) && <Empty>Nenhum remédio com horário hoje.</Empty>}
          </Section>
          {active.length > 0 && (
            <Section title="Remédios que estou tomando">
              <ul className="space-y-2">
                {active.map((m) => (
                  <li key={m.id} className="card space-y-1">
                    <div className="text-lg font-semibold">💊 {m.name}</div>
                    {(m.dosage || m.instructions) && <div className="text-stone-600">{[m.dosage, m.instructions].filter(Boolean).join(" · ")}</div>}
                    <div className="font-medium text-brand-700">{m.as_needed ? "Só quando precisar" : scheduleLabel(m)}</div>
                    {m.reason && <div className="text-stone-500">Para: {m.reason}</div>}
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {alertsOn && (
            <p className="text-center text-base text-stone-500">🔔 O celular avisa na hora de cada remédio.</p>
          )}
        </Main>
      </>
    );
  }

  return (
    <>
      <TopBar
        title="Remédios"
        back={`/p/${id}`}
        right={
          full && (
            <Link href={`/p/${id}/remedios/novo`} className="btn-primary px-3 py-2 text-sm">
              + Remédio
            </Link>
          )
        }
      />
      <Main>
        <ErrorBox message={erro} />
        {ok && <p className="rounded-xl bg-green-50 p-3 text-sm text-green-800">✅ {ok} {ok.includes("pendên") ? <Link href={`/p/${id}/pendencias`} className="font-semibold underline">Ver pendências</Link> : null}</p>}

        <form action={setMyMedAlerts.bind(null, id, !alertsOn)} className={`card flex items-center gap-3 ${alertsOn ? "border-brand-100 bg-brand-50" : "border-amber-300 bg-amber-50"}`}>
          <span className="text-2xl">{alertsOn ? "🔔" : "🔕"}</span>
          <span className="flex-1 text-sm">
            <span className="block font-semibold">{alertsOn ? "Você recebe os alertas dos horários" : "Você não recebe os alertas dos horários"}</span>
            <span className="block text-stone-600">Ative em quem dá o remédio (ex.: cuidador, a própria paciente).</span>
          </span>
          <button className={alertsOn ? "btn-secondary px-3 py-2 text-sm" : "btn-primary px-3 py-2 text-sm"}>{alertsOn ? "Desativar" : "Ativar"}</button>
        </form>

        <Section title="Hoje">
          <TodayDoses patientId={id} meds={meds} logs={logs} day={day} readOnly />
          {!active.some((m) => !m.as_needed) && <Empty>Nenhuma dose com horário hoje.</Empty>}
        </Section>

        <Section title="Remédios em uso">
          {active.length ? (
            <ul className="space-y-2">
              {active.map((m) => (
                <li key={m.id}>
                  <Link href={full ? `/p/${id}/remedios/${m.id}` : "#"} className="card block space-y-1 hover:border-brand-500">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold">💊 {m.name}</span>
                      {!m.notify && !m.as_needed && <span className="chip">sem alerta</span>}
                    </div>
                    {(m.dosage || m.instructions) && <div className="text-sm text-stone-600">{[m.dosage, m.instructions].filter(Boolean).join(" · ")}</div>}
                    <div className="text-sm font-medium text-brand-700">{scheduleLabel(m)}</div>
                    <div className="text-xs text-stone-500">
                      {[m.reason && `Para: ${m.reason}`, m.prescriber && `Receitado por ${m.prescriber}`, m.end_date ? `até ${formatPlainDate(m.end_date)}` : "uso contínuo"]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>{full ? "Cadastre os remédios para receber os alertas dos horários." : "Nenhum remédio cadastrado."}</Empty>
          )}
        </Section>

        {inactive.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm font-semibold uppercase tracking-wide text-stone-500">Suspensos / encerrados ({inactive.length})</summary>
            <ul className="mt-2 space-y-2">
              {inactive.map((m) => (
                <li key={m.id}>
                  <Link href={full ? `/p/${id}/remedios/${m.id}` : "#"} className="card block opacity-70">
                    <span className="font-medium">{m.name}</span>
                    <span className="block text-sm text-stone-500">{[m.dosage, m.end_date && `encerrado em ${formatPlainDate(m.end_date)}`].filter(Boolean).join(" · ")}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        )}
      </Main>
    </>
  );
}
