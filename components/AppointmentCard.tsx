import Link from "next/link";
import { KIND_EMOJI, KIND_LABEL, STATUS_LABEL, personName } from "@/lib/labels";
import { formatDateTime } from "@/lib/dates";
import type { Appointment } from "@/lib/types";

export function AppointmentCard({ a, showDate = true }: { a: Appointment; showDate?: boolean }) {
  const companion = a.companion ? personName(a.companion) : a.companion_name;
  const timeLabel = showDate
    ? formatDateTime(a.starts_at)
    : new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(a.starts_at));
  return (
    <Link href={`/p/${a.patient_id}/agenda/${a.id}`} className="card flex gap-3 hover:border-brand-500">
      <div className="text-2xl">{KIND_EMOJI[a.kind]}</div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="font-semibold leading-tight">{a.title}</div>
          {a.status !== "agendado" && (
            <span className={`chip ${a.status === "cancelado" ? "bg-red-50 text-red-700" : "bg-brand-50 text-brand-700"}`}>
              {STATUS_LABEL[a.status]}
            </span>
          )}
        </div>
        <div className="text-sm text-stone-600">
          {KIND_LABEL[a.kind]}
          {a.specialty ? ` · ${a.specialty}` : ""}
          {a.professional ? ` · ${a.professional}` : ""}
        </div>
        <div className="mt-1 text-sm font-medium text-brand-700">{timeLabel}</div>
        {a.location && <div className="truncate text-sm text-stone-500">📍 {a.location}</div>}
        <div className="text-sm text-stone-500">👤 {companion ? `Acompanhante: ${companion}` : "Sem acompanhante definido"}</div>
      </div>
    </Link>
  );
}
