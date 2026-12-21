import Link from "next/link";
import { requireMember } from "@/lib/access";
import { Empty, ErrorBox, Main, Section, TopBar } from "@/components/ui";
import { JournalComposer } from "@/components/JournalComposer";
import { ConfirmDelete } from "@/components/ConfirmDelete";
import { dayKey, formatDayHeader, formatTime } from "@/lib/dates";
import { personName } from "@/lib/labels";
import { JOURNAL_SELECT, moodOf, type JournalEntry } from "@/lib/journal";
import { createJournalEntry, deleteJournalEntry } from "../actions";

const DAYS = 30;

export default async function DiarioPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erro?: string; salvo?: string; novo?: string; sintoma?: string; tudo?: string }>;
}) {
  const { id } = await params;
  const { erro, salvo, novo, sintoma, tudo } = await searchParams;
  const { supabase, user, owner, full, simple } = await requireMember(id);

  const since = new Date(Date.now() - (tudo ? 3650 : DAYS) * 864e5).toISOString();
  let q = supabase.from("journal_entries").select(JOURNAL_SELECT).eq("patient_id", id).gte("occurred_at", since).order("occurred_at", { ascending: false }).limit(300);
  if (sintoma) q = q.contains("symptoms", [sintoma]);
  const [{ data, error }, { data: meds }] = await Promise.all([
    q,
    supabase.from("medications").select("name, as_needed").eq("patient_id", id).eq("active", true).order("as_needed", { ascending: false }),
  ]);
  const entries = (data ?? []) as JournalEntry[];
  const medNames = (meds ?? []).map((m) => m.name as string);

  // Resumo dos últimos 30 dias (sobre tudo que a pessoa pode ver, sem filtro)
  const recent = sintoma || tudo
    ? ((await supabase.from("journal_entries").select("occurred_at, mood, symptoms, intensity").eq("patient_id", id).gte("occurred_at", new Date(Date.now() - DAYS * 864e5).toISOString())).data ?? [])
    : entries;
  const byDay = new Map<string, number[]>();
  const symptomCount = new Map<string, number>();
  let strong = 0;
  for (const e of recent as Pick<JournalEntry, "occurred_at" | "mood" | "symptoms" | "intensity">[]) {
    if (e.mood) byDay.set(dayKey(e.occurred_at), [...(byDay.get(dayKey(e.occurred_at)) ?? []), e.mood]);
    for (const s of e.symptoms) symptomCount.set(s, (symptomCount.get(s) ?? 0) + 1);
    if (e.intensity === "forte") strong++;
  }
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(Date.now() - (13 - i) * 864e5).toISOString();
    const moods = byDay.get(dayKey(d)) ?? [];
    const avg = moods.length ? Math.round(moods.reduce((a, b) => a + b, 0) / moods.length) : null;
    return { key: dayKey(d), label: new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit" }).format(new Date(d)), avg };
  });
  const topSymptoms = [...symptomCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);

  const groups: { key: string; items: JournalEntry[] }[] = [];
  for (const e of entries) {
    const k = dayKey(e.occurred_at);
    const g = groups.at(-1);
    if (g && g.key === k) g.items.push(e);
    else groups.push({ key: k, items: [e] });
  }
  const openComposer = Boolean(novo) || simple || (!entries.length && !sintoma);

  return (
    <>
      <TopBar title={simple ? "Como estou" : "Diário"} back={simple ? undefined : `/p/${id}`} />
      <Main>
        <ErrorBox message={erro || (error?.message.includes("journal_entries") ? "Rode a migração 0007_diario.sql no Supabase." : undefined)} />
        {salvo && <div className="card border-brand-100 bg-brand-50 text-sm font-medium text-brand-700">✓ Relato salvo.</div>}

        <details open={openComposer} className="group">
          <summary className="btn-primary w-full list-none py-4 text-lg group-open:hidden">🎙️ {simple ? "Contar como estou" : "Novo relato"}</summary>
          <JournalComposer patientId={id} action={createJournalEntry.bind(null, id)} medNames={medNames} simple={simple} />
        </details>

        {full && !simple && (
          <Section title="Últimas 2 semanas">
            <div className="card space-y-3">
              <div className="grid grid-cols-7 gap-1 text-center" aria-label="Humor por dia">
                {days.map((d) => {
                  const m = moodOf(d.avg);
                  return (
                    <div key={d.key} className="flex flex-col items-center rounded-lg bg-stone-50 py-1" title={m ? m.label : "sem relato de humor"}>
                      <span className="text-xl leading-7">{m ? m.emoji : "·"}</span>
                      <span className="text-[10px] text-stone-500">{d.label}</span>
                    </div>
                  );
                })}
              </div>
              {topSymptoms.length > 0 ? (
                <div className="space-y-1">
                  <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">Mais citados em {DAYS} dias</div>
                  <div className="flex flex-wrap gap-2">
                    {topSymptoms.map(([s, n]) => (
                      <Link
                        key={s}
                        href={sintoma === s ? `/p/${id}/diario` : `/p/${id}/diario?sintoma=${encodeURIComponent(s)}`}
                        className={`rounded-full border px-3 py-1 text-sm ${sintoma === s ? "border-brand-500 bg-brand-50 font-semibold text-brand-700" : "border-stone-200 bg-white text-stone-700"}`}
                      >
                        {s} · {n}×
                      </Link>
                    ))}
                  </div>
                  {strong > 0 && <div className="text-sm font-medium text-red-700">⚠️ {strong} relato{strong > 1 ? "s" : ""} com intensidade forte.</div>}
                </div>
              ) : (
                <p className="text-sm text-stone-500">Os sintomas mais citados aparecem aqui.</p>
              )}
            </div>
          </Section>
        )}

        <Section
          title={simple ? "O que já contei" : sintoma ? `Relatos com "${sintoma}"` : tudo ? "Todos os relatos" : `Relatos dos últimos ${DAYS} dias`}
          action={
            sintoma ? (
              <Link href={`/p/${id}/diario`} className="text-sm font-medium text-brand-700">Ver todos</Link>
            ) : !tudo ? (
              <Link href={`/p/${id}/diario?tudo=1`} className="text-sm font-medium text-brand-700">Mais antigos</Link>
            ) : undefined
          }
        >
          {groups.length ? (
            <div className="space-y-4">
              {groups.map((g) => (
                <div key={g.key} className="space-y-2">
                  <div className="text-sm font-semibold capitalize text-stone-600">{formatDayHeader(g.items[0].occurred_at)}</div>
                  <ul className="space-y-2">
                    {g.items.map((e) => {
                      const m = moodOf(e.mood);
                      const mine = e.author_id === user.id;
                      return (
                        <li key={e.id} id={`r-${e.id}`} className={`card space-y-2 ${e.intensity === "forte" ? "border-red-200" : ""}`}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2">
                              {m && <span className="text-2xl" title={m.label}>{m.emoji}</span>}
                              <div>
                                <div className="font-semibold">{m ? m.label : "Relato"}</div>
                                <div className="text-xs text-stone-500">
                                  {formatTime(e.occurred_at)} · {mine ? "você" : personName(e.author)}
                                  {e.source === "voz" ? " · 🎙️ falado" : e.source === "assistente" ? " · ✨ pelo assistente" : ""}
                                </div>
                              </div>
                            </div>
                            {e.intensity && (
                              <span className={`chip ${e.intensity === "forte" ? "bg-red-50 text-red-700" : ""}`}>{e.intensity}</span>
                            )}
                          </div>
                          <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{e.body}</p>
                          {(e.symptoms.length > 0 || e.meds_taken.length > 0) && (
                            <div className="flex flex-wrap gap-1.5">
                              {e.symptoms.map((s) => (
                                <Link key={s} href={`/p/${id}/diario?sintoma=${encodeURIComponent(s)}`} className="chip">
                                  {s}
                                </Link>
                              ))}
                              {e.meds_taken.map((n) => (
                                <span key={n} className="chip">💊 {n}</span>
                              ))}
                            </div>
                          )}
                          {(mine || owner) && (
                            <div className="flex justify-end">
                              <ConfirmDelete action={deleteJournalEntry.bind(null, id, e.id)} compact label="Apagar" confirmLabel="Confirmar" />
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <Empty>{sintoma ? "Nenhum relato com esse sintoma." : "Nenhum relato ainda. Toque em Novo relato e conte como foi o dia."}</Empty>
          )}
        </Section>
      </Main>
    </>
  );
}
