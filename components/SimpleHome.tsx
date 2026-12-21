import Link from "next/link";
import { TodayDoses } from "@/components/TodayDoses";
import { formatDayHeader, formatTime } from "@/lib/dates";
import { KIND_LABEL, personName } from "@/lib/labels";
import type { DoseLog, Medication } from "@/lib/meds";
import type { Appointment } from "@/lib/types";

/**
 * Início do modo simples (pensado para a própria paciente): letras grandes,
 * só o essencial e quatro coisas para fazer.
 */
export function SimpleHome({
  patientId,
  firstName,
  next,
  meds,
  logs,
  day,
}: {
  patientId: string;
  firstName: string;
  next: Appointment | null;
  meds: Medication[];
  logs: DoseLog[];
  day: string;
}) {
  const hour = Number(new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  const hello = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  const today = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" }).format(new Date());
  const hasDoses = meds.some((m) => m.active && !m.as_needed);
  const companion = next ? (next.companion ? personName(next.companion) : next.companion_name) : null;

  return (
    <main className="mx-auto max-w-xl space-y-5 px-4 pb-10 pt-6" style={{ paddingTop: "calc(env(safe-area-inset-top) + 1.5rem)" }}>
      <div>
        <h1 className="text-3xl font-bold">
          {hello}, {firstName}!
        </h1>
        <p className="text-lg capitalize text-stone-600">{today}</p>
      </div>

      <Link href={`/p/${patientId}/diario?novo=1`} className="btn-primary flex w-full items-center justify-center gap-3 rounded-3xl py-6 text-2xl">
        🎙️ Contar como estou
      </Link>

      <section className="card space-y-2">
        <h2 className="text-xl font-bold">📅 Próxima consulta</h2>
        {next ? (
          <div className="space-y-1 text-lg">
            <div className="font-semibold capitalize">
              {formatDayHeader(next.starts_at)}, às {formatTime(next.starts_at)}
            </div>
            <div>
              {KIND_LABEL[next.kind]}: {next.title}
              {next.specialty ? ` · ${next.specialty}` : ""}
            </div>
            {next.location && <div className="text-stone-600">📍 {next.location}</div>}
            <div className="text-stone-600">👤 {companion ? `Vai com você: ${companion}` : "Ainda não sabemos quem vai com você"}</div>
            {next.preparation && <div className="rounded-xl bg-amber-50 p-3 text-base">⚠️ {next.preparation}</div>}
          </div>
        ) : (
          <p className="text-lg text-stone-600">Nenhuma consulta marcada.</p>
        )}
        <Link href={`/p/${patientId}/agenda`} className="block pt-1 text-base font-semibold text-brand-700">
          Ver todas as consultas ›
        </Link>
      </section>

      {hasDoses && (
        <section className="space-y-2">
          <h2 className="text-xl font-bold">💊 Remédios de hoje</h2>
          <TodayDoses patientId={patientId} meds={meds} logs={logs} day={day} readOnly hidePast />
          <p className="text-base text-stone-600">O celular avisa na hora de cada remédio.</p>
        </section>
      )}

      <Link href={`/p/${patientId}/assistente`} className="card flex items-center gap-4 border-brand-100 bg-brand-50 py-5">
        <span className="text-4xl">💬</span>
        <span className="flex-1">
          <span className="block text-xl font-semibold text-brand-700">Tirar uma dúvida</span>
          <span className="block text-base text-stone-600">Pergunte falando: “quando é minha consulta?”</span>
        </span>
      </Link>
    </main>
  );
}
