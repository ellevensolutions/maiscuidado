import Link from "next/link";
import { requireMember } from "@/lib/access";
import { TopBar } from "@/components/ui";
import { ageFrom, formatTime } from "@/lib/dates";
import { dosesForDay } from "@/lib/meds";
import { loadMedsForDay } from "@/lib/meds-server";
import type { Patient } from "@/lib/types";
import { isEscalated, pendingLine, type PendingTask } from "@/lib/pending";

/**
 * Início: só botões grandes, em duas colunas, e o botão de emergência.
 * Cada botão mostra uma linha curta do que importa agora (próxima consulta, próximo remédio).
 */
export default async function PatientHome({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, full, simple, owner } = await requireMember(id);

  const [{ data: patient }, { data: next }, { count: docCount }, meds, { data: openAlert }, { data: pendRows }] = await Promise.all([
    supabase.from("patients").select("id, full_name, birth_date").eq("id", id).single<Pick<Patient, "id" | "full_name" | "birth_date">>(),
    supabase
      .from("appointments")
      .select("starts_at, title")
      .eq("patient_id", id)
      .eq("status", "agendado")
      .gte("starts_at", new Date(Date.now() - 3600_000).toISOString())
      .order("starts_at")
      .limit(1)
      .maybeSingle(),
    supabase.from("documents").select("id", { count: "exact", head: true }).eq("patient_id", id),
    loadMedsForDay(supabase, id),
    supabase
      .from("emergency_alerts")
      .select("id")
      .eq("patient_id", id)
      .is("resolved_at", null)
      .gte("created_at", new Date(Date.now() - 6 * 3600_000).toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    full
      ? supabase.from("pending_tasks").select("id, kind, title, created_at, due_date").eq("patient_id", id).eq("status", "aberta").order("created_at")
      : Promise.resolve({ data: [] }),
  ]);
  if (!patient) return null;
  const pend = (pendRows ?? []) as Pick<PendingTask, "id" | "kind" | "title" | "created_at" | "due_date">[];
  const showPending = full && !simple;

  const first = patient.full_name.split(" ")[0];
  const age = ageFrom(patient.birth_date);
  const hour = Number(new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  const hello = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";

  const nextDose = dosesForDay(meds.meds.filter((m) => m.active), meds.day).find((d) => new Date(d.scheduledISO).getTime() > Date.now() - 15 * 60_000);
  const apptHint = next
    ? `${new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "2-digit" }).format(new Date(next.starts_at))} · ${formatTime(next.starts_at)}`
    : "Nada marcado";
  const doseHint = nextDose ? `Próximo: ${nextDose.time} · ${nextDose.med.name}` : "Sem mais horários hoje";

  const tiles: { href: string; icon: string; label: string; hint?: string; show: boolean }[] = [
    { href: `/p/${id}/agenda`, icon: "📅", label: "Agenda", hint: apptHint, show: true },
    { href: `/p/${id}/remedios`, icon: "💊", label: "Remédios", hint: doseHint, show: true },
    { href: `/p/${id}/documentos`, icon: "📄", label: "Documentos", hint: docCount ? `${docCount} guardado${docCount > 1 ? "s" : ""}` : "Receitas e exames", show: true },
    { href: `/p/${id}/assistente`, icon: "💬", label: simple ? "Conversar" : "Assistente", hint: "Pergunte falando", show: true },
    { href: `/p/${id}/diario${simple ? "?novo=1" : ""}`, icon: "📓", label: simple ? "Como estou" : "Diário", hint: simple ? "Contar como foi o dia" : "Relatos e evolução", show: true },
    { href: `/p/${id}/contatos`, icon: "📇", label: "Contatos", hint: "Médicos e clínicas", show: true },
    { href: `/p/${id}/pendencias`, icon: "📋", label: "Pendências", hint: pend.length ? `${pend.length} em aberto` : "Nada pendente", show: showPending },
    { href: `/p/${id}/familia`, icon: "👥", label: "Família", hint: owner ? "Convidar e editar" : "Quem acompanha", show: full && !simple },
    { href: `/p/${id}/ficha`, icon: "🩺", label: "Ficha", hint: age != null ? `${age} anos` : "Dados de saúde", show: full && !simple },
  ];

  const shown = tiles.filter((t) => t.show);

  return (
    <>
      <TopBar title={simple ? `${hello}, ${first}!` : patient.full_name} back={simple ? undefined : "/"} />
      <main className="mx-auto max-w-3xl space-y-4 px-4 pb-10 pt-4">
        {openAlert && (
          <Link href={`/p/${id}/emergencia/${openAlert.id}`} className="card flex items-center gap-3 border-red-300 bg-red-50 font-semibold text-red-800">
            <span className="text-2xl">🆘</span>
            <span className="flex-1">Há uma emergência em aberto. Toque para ver.</span>
          </Link>
        )}

        <Link
          href={`/p/${id}/emergencia`}
          className="flex w-full items-center justify-center gap-3 rounded-3xl bg-red-600 px-4 py-5 text-white shadow-lg active:scale-[.99]"
        >
          <span className="text-4xl">🆘</span>
          <span className="text-left">
            <span className="block text-2xl font-bold">Emergência</span>
            <span className="block text-sm text-red-100">Avisa todos da família na hora</span>
          </span>
        </Link>

        {showPending && pend.length > 0 && (
          <Link
            href={`/p/${id}/pendencias`}
            className={`card block space-y-1 ${pend.some((t) => isEscalated(t)) ? "border-amber-300 bg-amber-50" : "border-brand-200 bg-brand-50"}`}
          >
            <span className="block text-lg font-bold">
              📋 {pend.length} pendência{pend.length > 1 ? "s" : ""} para resolver
            </span>
            <span className="block text-sm text-stone-700">
              {pend.slice(0, 3).map((t) => (
                <span key={t.id} className="block truncate">
                  {pendingLine(t)}
                </span>
              ))}
              {pend.length > 3 && <span className="block text-stone-500">e mais {pend.length - 3}…</span>}
            </span>
          </Link>
        )}

        <div className="grid grid-cols-2 gap-3">
          {shown.map((t, i) => {
            const wide = shown.length % 2 === 1 && i === shown.length - 1; // sobra um: ocupa a linha toda
            return (
              <Link
                key={t.href}
                href={t.href}
                className={`flex min-h-36 flex-col items-center justify-center gap-1 rounded-3xl border border-stone-200 bg-white p-4 text-center shadow-sm active:scale-[.98] active:bg-brand-50 ${wide ? "col-span-2 min-h-28" : ""}`}
              >
                <span className="text-5xl leading-none">{t.icon}</span>
                <span className="mt-1 text-xl font-bold">{t.label}</span>
                {t.hint && <span className="text-sm leading-tight text-stone-500">{t.hint}</span>}
              </Link>
            );
          })}
        </div>

      </main>
    </>
  );
}
