import Link from "next/link";
import { PENDING_INFO, RESOLUTION_LABEL, draftSummary, isEscalated, openForLabel, type PendingTask } from "@/lib/pending";
import { formatDate } from "@/lib/dates";

/** Cartão de uma pendência na lista. */
export function PendingCard({ t, names }: { t: PendingTask; names: Map<string, string> }) {
  const info = PENDING_INFO[t.kind];
  const muted = t.status === "aberta" && Boolean(t.muted_at);
  const esc = t.status === "aberta" && !muted && isEscalated(t);
  const open = t.status === "aberta";
  return (
    <Link
      href={`/p/${t.patient_id}/pendencias/${t.id}`}
      className={`card flex gap-3 ${esc ? "border-amber-300 bg-amber-50" : ""} ${open ? "" : "opacity-70"}`}
    >
      <span className="text-3xl leading-none">{info.emoji}</span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="font-bold">{t.title}</p>
        {t.kind === "comprar_remedio" && draftSummary(t.med_draft) && <p className="text-sm text-stone-600">{draftSummary(t.med_draft)}</p>}
        {t.details && <p className="line-clamp-2 text-sm text-stone-600">{t.details}</p>}
        <p className="text-xs text-stone-500">
          {open ? (
            <>
              {info.label} · {openForLabel(t.created_at)}
              {esc ? " ⚠️" : ""}
              {muted ? " · 🔕 silenciada" : ""}
              {t.requested_by ? ` · pedido por ${t.requested_by}` : ""}
            </>
          ) : (
            <>
              {t.resolution ? RESOLUTION_LABEL[t.resolution] : "Resolvida"}
              {t.resolved_at ? ` em ${formatDate(t.resolved_at)}` : ""}
              {t.resolved_by && names.get(t.resolved_by) ? ` por ${names.get(t.resolved_by)}` : ""}
            </>
          )}
        </p>
        {open && t.assigned_to && (
          <p className="text-xs font-semibold text-brand-700">🙋 {names.get(t.assigned_to) ?? "Alguém"} está cuidando disso</p>
        )}
      </div>
      <span className="self-center text-xl text-stone-300">›</span>
    </Link>
  );
}
