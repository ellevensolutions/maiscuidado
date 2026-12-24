import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireMember } from "@/lib/access";
import { ErrorBox, Main, TopBar } from "@/components/ui";
import { ConfirmDelete } from "@/components/ConfirmDelete";
import { SubmitButton } from "@/components/SubmitButton";
import { formatDate, formatDateTime } from "@/lib/dates";
import { PENDING_INFO, RESOLUTION_LABEL, draftSummary, isEscalated, openForLabel, type PendingTask } from "@/lib/pending";
import { PENDING_SELECT } from "@/lib/pending-server";
import { memberNames } from "@/lib/pending-names";
import { assumePending, deletePending, mutePending, reopenPending, resolvePendingSimple } from "../../actions";

const OK: Record<string, string> = {
  criada: "Pendência criada. A família foi avisada e recebe um lembrete todo dia às 9h até alguém resolver.",
  resolvida: "Pronto! A família foi avisada.",
  silenciada: "Lembretes silenciados. A pendência continua aberta na lista, mas não gera mais notificações.",
  reativada: "Lembretes reativados: volta a aparecer no aviso diário das 9h.",
};

export default async function PendenciaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; taskId: string }>;
  searchParams: Promise<{ erro?: string; ok?: string }>;
}) {
  const { id, taskId } = await params;
  const { erro, ok } = await searchParams;
  const { supabase, user, full, owner } = await requireMember(id);
  if (!full) redirect(`/p/${id}`);

  const [{ data }, names] = await Promise.all([
    supabase.from("pending_tasks").select(PENDING_SELECT).eq("id", taskId).eq("patient_id", id).maybeSingle(),
    memberNames(supabase, id),
  ]);
  if (!data) notFound();
  const t = data as unknown as PendingTask;
  const info = PENDING_INFO[t.kind];
  const open = t.status === "aberta";
  const muted = open && Boolean(t.muted_at);
  const esc = open && !muted && isEscalated(t);

  const [{ data: srcAppt }, { data: srcDoc }, { data: med }] = await Promise.all([
    t.source_appointment_id ? supabase.from("appointments").select("id, title, starts_at").eq("id", t.source_appointment_id).maybeSingle() : Promise.resolve({ data: null }),
    t.source_document_id ? supabase.from("documents").select("id, title").eq("id", t.source_document_id).maybeSingle() : Promise.resolve({ data: null }),
    t.medication_id ? supabase.from("medications").select("id, name, active").eq("id", t.medication_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);

  const base = `/p/${id}/pendencias/${t.id}`;
  const mine = t.assigned_to === user.id;
  const canDelete = owner || t.created_by === user.id;

  return (
    <>
      <TopBar title={info.label} back={`/p/${id}/pendencias`} />
      <Main>
        <ErrorBox message={erro} />
        {ok && OK[ok] && <p className="rounded-xl bg-green-50 p-3 text-sm text-green-800">{OK[ok]}</p>}

        <div className={`card space-y-3 ${esc ? "border-amber-300 bg-amber-50" : ""}`}>
          <div className="flex items-start gap-3">
            <span className="text-4xl leading-none">{info.emoji}</span>
            <div className="flex-1">
              <h2 className="text-xl font-bold">{t.title}</h2>
              <p className="text-sm text-stone-500">
                {open ? `${openForLabel(t.created_at)}${esc ? " ⚠️" : ""}${muted ? " · 🔕 silenciada" : ""}` : `${t.resolution ? RESOLUTION_LABEL[t.resolution] : "Resolvida"}${t.resolved_at ? ` em ${formatDateTime(t.resolved_at)}` : ""}${t.resolved_by && names.get(t.resolved_by) ? ` por ${names.get(t.resolved_by)}` : ""}`}
              </p>
            </div>
          </div>
          <dl className="space-y-1 text-sm">
            {t.kind === "comprar_remedio" && draftSummary(t.med_draft) && (
              <div>
                <dt className="inline font-semibold">Posologia: </dt>
                <dd className="inline">{draftSummary(t.med_draft)}</dd>
              </div>
            )}
            {med && (
              <div>
                <dt className="inline font-semibold">Na rotina: </dt>
                <dd className="inline">
                  <Link className="text-brand-700 underline" href={`/p/${id}/remedios/${med.id}`}>
                    {med.name}
                  </Link>
                  {med.active ? "" : " (suspenso)"}
                </dd>
              </div>
            )}
            {t.specialty && (
              <div>
                <dt className="inline font-semibold">Especialidade/exame: </dt>
                <dd className="inline">{t.specialty}</dd>
              </div>
            )}
            {t.requested_by && (
              <div>
                <dt className="inline font-semibold">Pedido por: </dt>
                <dd className="inline">{t.requested_by}</dd>
              </div>
            )}
            {srcAppt && (
              <div>
                <dt className="inline font-semibold">Na consulta: </dt>
                <dd className="inline">
                  <Link className="text-brand-700 underline" href={`/p/${id}/agenda/${srcAppt.id}`}>
                    {srcAppt.title} · {formatDate(srcAppt.starts_at)}
                  </Link>
                </dd>
              </div>
            )}
            {srcDoc && (
              <div>
                <dt className="inline font-semibold">Documento: </dt>
                <dd className="inline">
                  <Link className="text-brand-700 underline" href={`/p/${id}/documentos`}>
                    {srcDoc.title}
                  </Link>
                </dd>
              </div>
            )}
            {t.due_date && (
              <div>
                <dt className="inline font-semibold">Resolver até: </dt>
                <dd className="inline">{formatDate(`${t.due_date}T12:00:00Z`)}</dd>
              </div>
            )}
            {t.details && <p className="whitespace-pre-line pt-1 text-stone-700">{t.details}</p>}
            {t.resolution_note && <p className="whitespace-pre-line pt-1 text-stone-700">Obs.: {t.resolution_note}</p>}
            <p className="pt-1 text-xs text-stone-400">
              Criada {formatDateTime(t.created_at)}
              {t.created_by && names.get(t.created_by) ? ` por ${names.get(t.created_by)}` : ""}
              {t.source === "receita" ? " · da receita" : t.source === "assistente" ? " · pelo assistente" : t.source === "consulta" ? " · da consulta" : ""}
            </p>
          </dl>
          {t.result_appointment_id && (
            <Link href={`/p/${id}/agenda/${t.result_appointment_id}`} className="btn-secondary w-full">
              📅 Ver na agenda
            </Link>
          )}
        </div>

        {open ? (
          <div className="space-y-3">
            {t.assigned_to && !mine && <p className="rounded-xl bg-brand-50 p-3 text-sm font-semibold text-brand-800">🙋 {names.get(t.assigned_to) ?? "Alguém"} está cuidando disso.</p>}
            <form action={assumePending.bind(null, id, t.id, !mine)}>
              <SubmitButton className={mine ? "btn-secondary w-full" : "btn-secondary w-full border-brand-300"}>{mine ? "Deixar para outra pessoa" : "🙋 Eu cuido disso"}</SubmitButton>
            </form>

            {t.kind === "comprar_remedio" &&
              (t.medication_id ? (
                <form action={resolvePendingSimple.bind(null, id, t.id, "comprado")}>
                  <SubmitButton className="btn-primary w-full py-4 text-lg">✅ Comprei</SubmitButton>
                </form>
              ) : (
                <>
                  <Link href={`${base}/comprei`} className="btn-primary flex w-full justify-center py-4 text-lg">
                    ✅ Comprei — colocar na rotina
                  </Link>
                  <Link href={`${base}/comprei?como=ja_tinha`} className="btn-secondary flex w-full justify-center">
                    🏠 Já tenho em casa
                  </Link>
                </>
              ))}

            {(t.kind === "agendar_exame" || t.kind === "agendar_consulta") && (
              <Link href={`${base}/agendei`} className="btn-primary flex w-full justify-center py-4 text-lg">
                ✅ Agendei — informar data
              </Link>
            )}

            {t.kind === "outro" && (
              <form action={resolvePendingSimple.bind(null, id, t.id, "feito")} className="space-y-2">
                <input name="note" className="input" placeholder="Observação (opcional)" />
                <SubmitButton className="btn-primary w-full py-4 text-lg">✅ Feito</SubmitButton>
              </form>
            )}

            <form action={mutePending.bind(null, id, t.id, !muted)}>
              <SubmitButton className="btn-secondary w-full">{muted ? "🔔 Voltar a lembrar" : "🔕 Silenciar lembretes"}</SubmitButton>
            </form>
            {muted && (
              <p className="-mt-1 text-center text-xs text-stone-500">
                Silenciada{t.muted_by && names.get(t.muted_by) ? ` por ${names.get(t.muted_by)}` : ""} em {formatDateTime(t.muted_at!)}. Continua aberta, sem notificações.
              </p>
            )}

            <details className="card">
              <summary className="cursor-pointer text-sm font-semibold text-stone-600">Não vai ser feito?</summary>
              <form action={resolvePendingSimple.bind(null, id, t.id, "nao_fara")} className="mt-3 space-y-2">
                <input name="note" className="input" placeholder="Motivo (ex.: médico suspendeu)" required />
                <SubmitButton className="btn-secondary w-full">Encerrar sem fazer</SubmitButton>
              </form>
            </details>
          </div>
        ) : (
          <form action={reopenPending.bind(null, id, t.id)}>
            <SubmitButton className="btn-secondary w-full">↩︎ Reabrir pendência</SubmitButton>
          </form>
        )}

        {canDelete && <ConfirmDelete action={deletePending.bind(null, id, t.id)} label="🗑 Apagar pendência" />}
      </Main>
    </>
  );
}
