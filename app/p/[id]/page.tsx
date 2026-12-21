import Link from "next/link";
import { requireMember } from "@/lib/access";
import { Empty, Main, Section, TopBar } from "@/components/ui";
import { AppointmentCard } from "@/components/AppointmentCard";
import { DocumentItem } from "@/components/DocumentItem";
import { ageFrom, formatPlainDate } from "@/lib/dates";
import { APPT_SELECT } from "@/lib/queries";
import { TodayDoses } from "@/components/TodayDoses";
import { loadMedsForDay } from "@/lib/meds-server";
import { SimpleHome } from "@/components/SimpleHome";
import type { Appointment, DocumentRow, Patient } from "@/lib/types";


export default async function PatientHome({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, full, simple } = await requireMember(id);

  const [{ data: patient }, { data: upcoming }, { data: docs }, medsToday] = await Promise.all([
    supabase.from("patients").select("*").eq("id", id).single<Patient>(),
    supabase
      .from("appointments")
      .select(APPT_SELECT)
      .eq("patient_id", id)
      .eq("status", "agendado")
      .gte("starts_at", new Date(Date.now() - 3 * 3600_000).toISOString())
      .order("starts_at")
      .limit(5),
    supabase.from("documents").select("*").eq("patient_id", id).order("created_at", { ascending: false }).limit(4),
    loadMedsForDay(supabase, id),
  ]);
  if (!patient) return null;
  if (simple) {
    const next = ((upcoming ?? []) as Appointment[]).find((a) => new Date(a.starts_at).getTime() > Date.now() - 3600_000) ?? null;
    return (
      <SimpleHome
        patientId={id}
        firstName={patient.full_name.split(" ")[0]}
        next={next}
        meds={medsToday.meds}
        logs={medsToday.logs}
        day={medsToday.day}
      />
    );
  }
  const age = ageFrom(patient.birth_date);

  const facts: [string, string | null][] = [
    ["Alergias", patient.allergies],
    ["Condições / diagnósticos", patient.chronic_conditions],
    ["Medicamentos em uso", patient.medications],
    ["Tipo sanguíneo", patient.blood_type],
    ["Plano de saúde", [patient.health_plan, patient.health_plan_number].filter(Boolean).join(" · ") || null],
    ["Observações importantes", patient.emergency_notes],
  ];

  return (
    <>
      <TopBar
        title={patient.full_name}
        back="/"
        right={
          <Link href={`/p/${id}/familia`} className="btn-secondary px-3 py-2 text-sm">
            👥 Família
          </Link>
        }
      />
      <Main>
        <div className="card space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-lg font-bold">{patient.full_name}</div>
              <div className="text-sm text-stone-500">
                {age !== null ? `${age} anos` : "Idade não informada"}
                {patient.birth_date ? ` · nasc. ${formatPlainDate(patient.birth_date)}` : ""}
              </div>
            </div>
            {full && (
              <Link href={`/p/${id}/ficha`} className="btn-secondary px-3 py-2 text-sm">
                Editar ficha
              </Link>
            )}
          </div>
          <dl className="grid gap-2 sm:grid-cols-2">
            {facts.map(([k, v]) => (
              <div key={k} className="rounded-xl bg-stone-50 p-3">
                <dt className="text-xs font-medium uppercase text-stone-500">{k}</dt>
                <dd className="whitespace-pre-line text-sm">{v || <span className="text-stone-400">—</span>}</dd>
              </div>
            ))}
          </dl>
        </div>

        {medsToday.meds.some((m) => m.active && !m.as_needed) && (
          <Section
            title="Remédios de hoje"
            action={
              <Link href={`/p/${id}/remedios`} className="text-sm font-semibold text-brand-700">
                Ver todos
              </Link>
            }
          >
            <TodayDoses patientId={id} meds={medsToday.meds} logs={medsToday.logs} day={medsToday.day} readOnly hidePast limit={4} />
            <p className="text-xs text-stone-500">Os alertas avisam no horário. Registrar que tomou é opcional, na tela Remédios.</p>
          </Section>
        )}

        <Link href={`/p/${id}/diario?novo=1`} className="card flex items-center gap-3 hover:border-brand-500">
          <span className="text-2xl">📓</span>
          <span className="flex-1">
            <span className="block font-semibold">Como está hoje?</span>
            <span className="block text-sm text-stone-600">Conte no Diário, falando ou escrevendo: sintomas, humor, remédios que precisou tomar.</span>
          </span>
          <span className="text-stone-400">›</span>
        </Link>

        <Link href={`/p/${id}/assistente`} className="card flex items-center gap-3 border-brand-100 bg-brand-50 hover:border-brand-500">
          <span className="text-2xl">✨</span>
          <span className="flex-1">
            <span className="block font-semibold text-brand-700">Pergunte ao assistente</span>
            <span className="block text-sm text-stone-600">“Qual a próxima consulta?” “O que o médico orientou?” — por texto ou voz.</span>
          </span>
          <span className="text-stone-400">›</span>
        </Link>

        <Section
          title={full ? "Próximos compromissos" : "Consultas que você acompanha"}
          action={
            full && (
              <Link href={`/p/${id}/agenda/nova`} className="text-sm font-semibold text-brand-700">
                + Agendar
              </Link>
            )
          }
        >
          {upcoming?.length ? (
            <div className="space-y-3">
              {(upcoming as Appointment[]).map((a) => (
                <AppointmentCard key={a.id} a={a} />
              ))}
            </div>
          ) : (
            <Empty>Nenhum compromisso agendado.</Empty>
          )}
        </Section>

        <Section
          title="Documentos recentes"
          action={
            <Link href={`/p/${id}/documentos`} className="text-sm font-semibold text-brand-700">
              Ver todos
            </Link>
          }
        >
          {docs?.length ? (
            <div className="space-y-2">
              {(docs as DocumentRow[]).map((d) => (
                <DocumentItem key={d.id} d={d} />
              ))}
            </div>
          ) : (
            <Empty>Nenhum documento ainda.</Empty>
          )}
        </Section>
      </Main>
    </>
  );
}
