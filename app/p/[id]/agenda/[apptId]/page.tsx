import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMember } from "@/lib/access";
import { Empty, ErrorBox, Main, Section, TopBar } from "@/components/ui";
import { DocumentItem } from "@/components/DocumentItem";
import { DocumentUpload } from "@/components/DocumentUpload";
import { APPT_SELECT } from "@/lib/queries";
import { KIND_EMOJI, KIND_LABEL, STATUS_LABEL, personName } from "@/lib/labels";
import { formatDateTime, formatTime } from "@/lib/dates";
import { addEntry, applyRecording, deleteAppointment, deleteDocument, deleteEntry, deleteRecording, setAppointmentStatus } from "../../actions";
import { RecordingPanel, type RecordingView } from "@/components/RecordingPanel";
import { ConfirmDelete } from "@/components/ConfirmDelete";
import type { Appointment, DocumentRow, Entry } from "@/lib/types";
import { ContactActions } from "@/components/ContactActions";
import { findContact, type CareContact } from "@/lib/contacts";

export default async function AppointmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; apptId: string }>;
  searchParams: Promise<{ erro?: string; ok?: string }>;
}) {
  const { id, apptId } = await params;
  const { erro, ok } = await searchParams;
  const { supabase, user, full, owner } = await requireMember(id);

  const [{ data: a }, { data: entries }, { data: docs }, { data: recs }, { data: contacts }] = await Promise.all([
    supabase.from("appointments").select(APPT_SELECT).eq("id", apptId).eq("patient_id", id).single<Appointment>(),
    supabase
      .from("appointment_entries")
      .select("id, body, created_at, author_id, author:profiles!appointment_entries_author_id_fkey(full_name, email)")
      .eq("appointment_id", apptId)
      .order("created_at"),
    supabase.from("documents").select("*").eq("appointment_id", apptId).order("created_at"),
    supabase
      .from("recordings")
      .select("id, status, error, duration_ms, transcript, suggested_summary, suggested_next_steps, suggested_points, applied_at, created_at, created_by, author:profiles!recordings_created_by_fkey(full_name, email)")
      .eq("appointment_id", apptId)
      .order("created_at"),
    supabase.from("care_contacts").select("*").eq("patient_id", id),
  ]);
  if (!a) notFound();
  const contactList = (contacts ?? []) as CareContact[];
  const doctor = findContact(contactList, a.professional, a.title);
  const place = findContact(contactList.filter((c) => c.id !== doctor?.id), a.location);

  const companion = a.companion ? personName(a.companion) : a.companion_name;

  type RecRow = Omit<RecordingView, "author"> & { created_by: string | null; author: { full_name: string | null; email: string | null } | null };
  const recordings = ((recs ?? []) as unknown as RecRow[]).map(({ author, created_by, ...r }) => ({
    ...r,
    author: created_by === user.id ? "você" : personName(author),
  }));
  const applyActions = Object.fromEntries(
    recordings.map((r) => [
      r.id,
      {
        consulta: applyRecording.bind(null, id, apptId, r.id, "consulta"),
        anotacao: applyRecording.bind(null, id, apptId, r.id, "anotacao"),
      },
    ]),
  );
  const canDeleteRec = new Set(((recs ?? []) as unknown as RecRow[]).filter((r) => full || r.created_by === user.id).map((r) => r.id));
  const deleteActions = Object.fromEntries(
    recordings.filter((r) => canDeleteRec.has(r.id)).map((r) => [r.id, deleteRecording.bind(null, id, apptId, r.id)]),
  );
  const isPastOrNow = new Date(a.starts_at).getTime() < Date.now() + 3600_000;

  return (
    <>
      <TopBar
        title={KIND_LABEL[a.kind]}
        back={`/p/${id}/agenda`}
        right={
          full && (
            <Link href={`/p/${id}/agenda/${apptId}/editar`} className="btn-secondary px-3 py-2 text-sm">
              Editar
            </Link>
          )
        }
      />
      <Main>
        <ErrorBox message={erro} />
        {ok && <p className="rounded-xl bg-green-50 p-3 text-sm text-green-800">✅ {ok} {ok.includes("pendên") ? <Link href={`/p/${id}/pendencias`} className="font-semibold underline">Ver pendências</Link> : null}</p>}
        <div className="card space-y-2">
          <div className="flex items-start gap-3">
            <span className="text-3xl">{KIND_EMOJI[a.kind]}</span>
            <div className="flex-1">
              <h2 className="text-xl font-bold leading-tight">{a.title}</h2>
              <p className="text-stone-600">
                {[a.specialty, a.professional].filter(Boolean).join(" · ") || KIND_LABEL[a.kind]}
              </p>
            </div>
            <span className={`chip ${a.status === "cancelado" ? "bg-red-50 text-red-700" : a.status === "realizado" ? "bg-brand-50 text-brand-700" : ""}`}>
              {STATUS_LABEL[a.status]}
            </span>
          </div>
          <p className="font-semibold text-brand-700">
            🕒 {formatDateTime(a.starts_at)}
            {a.ends_at ? ` – ${formatTime(a.ends_at)}` : ""}
          </p>
          {a.location && (
            <p>
              📍{" "}
              <a className="underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a.location)}`}>
                {a.location}
              </a>
            </p>
          )}
          {[doctor, place].filter(Boolean).map((c) => (
            <div key={c!.id} className="space-y-2 rounded-xl bg-stone-50 p-3">
              <div className="text-sm font-semibold">📇 {c!.name}{c!.specialty ? ` · ${c!.specialty}` : ""}</div>
              <ContactActions c={c!} compact />
            </div>
          ))}
          <p>👤 {companion ? <>Acompanhante: <strong>{companion}</strong></> : <span className="text-stone-500">Acompanhante a definir</span>}</p>
          {a.preparation && <p className="whitespace-pre-line rounded-xl bg-amber-50 p-3 text-sm text-amber-900">⚠️ {a.preparation}</p>}

          {full && a.status === "agendado" && isPastOrNow && (
            <form action={setAppointmentStatus.bind(null, id, apptId, "realizado")}>
              <button className="btn-primary mt-2 w-full">✔ Marcar como realizada</button>
            </form>
          )}
        </div>

        <Section title="O que foi dito">
          {a.summary || a.next_steps ? (
            <div className="card space-y-3">
              {a.summary && <p className="whitespace-pre-line">{a.summary}</p>}
              {a.next_steps && (
                <div>
                  <div className="text-xs font-semibold uppercase text-stone-500">Próximos passos</div>
                  <p className="whitespace-pre-line">{a.next_steps}</p>
                </div>
              )}
            </div>
          ) : (
            <Empty>
              {full ? (
                <Link className="font-semibold text-brand-700" href={`/p/${id}/agenda/${apptId}/editar`}>
                  Registrar resumo da consulta
                </Link>
              ) : (
                "Use as anotações abaixo para registrar o que o médico disse."
              )}
            </Empty>
          )}
        </Section>

        <Section title="Áudio da consulta">
          <RecordingPanel
            patientId={id}
            appointmentId={apptId}
            initial={recordings}
            existingSummary={a.summary}
            existingNextSteps={a.next_steps}
            canEditAppointment={full}
            applyActions={applyActions}
            deleteActions={deleteActions}
          />
        </Section>

        <Section title="Anotações">
          <div className="space-y-2">
            {((entries ?? []) as unknown as Entry[]).map((e) => (
              <div key={e.id} className="card">
                <div className="mb-1 flex items-center justify-between text-xs text-stone-500">
                  <span className="font-semibold text-stone-700">{personName(e.author)}</span>
                  <span>{formatDateTime(e.created_at)}</span>
                </div>
                <p className="whitespace-pre-line">{e.body}</p>
                {(e.author_id === user.id || owner) && (
                  <form action={deleteEntry.bind(null, id, apptId, e.id)} className="mt-1 text-right">
                    <button className="text-xs text-stone-400 hover:text-red-600">excluir</button>
                  </form>
                )}
              </div>
            ))}
            <form action={addEntry.bind(null, id, apptId)} className="card space-y-2">
              <textarea name="body" rows={3} className="input" placeholder="Ex.: Médico pediu ecocardiograma; ajustar losartana para 50mg..." required />
              <button className="btn-primary w-full">Adicionar anotação</button>
            </form>
          </div>
        </Section>

        <Section title="Documentos desta consulta">
          <div className="space-y-2">
            {(docs as DocumentRow[] | null)?.length ? (
              (docs as DocumentRow[]).map((d) => (
                <div key={d.id} className="space-y-1">
                  <DocumentItem d={d} />
                  <div className="flex items-center justify-between px-2">
                    {d.category === "receita" && full ? (
                      <Link className="text-xs font-medium text-brand-700 underline" href={`/p/${id}/assistente?receita=${d.id}`}>
                        💊 Ler esta receita e cadastrar os remédios
                      </Link>
                    ) : (
                      <span />
                    )}
                    {(full || d.uploaded_by === user.id) && (
                      <ConfirmDelete compact action={deleteDocument.bind(null, id, d.id, `/p/${id}/agenda/${apptId}`)} />
                    )}
                  </div>
                </div>
              ))
            ) : (
              <p className="text-sm text-stone-500">Pedidos médicos, receitas, laudos e resultados ligados a esta consulta.</p>
            )}
            <DocumentUpload patientId={id} appointmentId={apptId} userId={user.id} defaultCategory="pedido_medico" canManageMeds={full} />
          </div>
        </Section>

        {full && (
          <details className="pt-4">
            <summary className="cursor-pointer text-sm text-stone-500">Excluir este agendamento</summary>
            <form action={deleteAppointment.bind(null, id, apptId)} className="mt-2">
              <button className="btn-danger w-full">Confirmar exclusão (anotações também serão apagadas)</button>
            </form>
          </details>
        )}
      </Main>
    </>
  );
}
