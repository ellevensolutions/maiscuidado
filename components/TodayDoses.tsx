import { dosesForDay, type DoseLog, type Medication } from "@/lib/meds";
import { formatTime } from "@/lib/dates";
import { personName } from "@/lib/labels";
import { markDose } from "@/app/p/[id]/actions";

/**
 * Lista as doses de um dia. Os alertas só informam o horário; registrar "Tomou"
 * é opcional e fica só na tela Remédios (readOnly esconde os botões).
 */
export function TodayDoses({
  patientId,
  meds,
  logs,
  day,
  limit,
  onlyPending,
  readOnly,
  hidePast,
}: {
  patientId: string;
  meds: Medication[];
  logs: DoseLog[];
  day: string;
  limit?: number;
  onlyPending?: boolean;
  readOnly?: boolean;
  /** Esconde as doses cujo horário já passou há mais de 1 hora. */
  hidePast?: boolean;
}) {
  const byKey = new Map(logs.map((l) => [`${l.medication_id}|${new Date(l.scheduled_for).getTime()}`, l]));
  const now = Date.now();
  let doses = dosesForDay(meds, day).map((d) => ({ ...d, log: byKey.get(`${d.med.id}|${new Date(d.scheduledISO).getTime()}`) }));
  if (onlyPending) doses = doses.filter((d) => !d.log);
  if (hidePast) doses = doses.filter((d) => new Date(d.scheduledISO).getTime() >= now - 60 * 60_000);
  if (limit) doses = doses.slice(0, limit);
  if (!doses.length) return null;

  return (
    <ul className="space-y-2">
      {doses.map((d) => {
        const t = new Date(d.scheduledISO).getTime();
        const past = t < now - 30 * 60_000;
        const due = !d.log && !past && t <= now + 15 * 60_000;
        return (
          <li
            key={`${d.med.id}-${d.time}`}
            className={`card flex items-center gap-3 ${d.log?.status === "tomado" ? "border-brand-100 bg-brand-50" : due ? "border-amber-300 bg-amber-50" : past ? "opacity-60" : ""}`}
          >
            <div className="w-14 text-center text-lg font-bold tabular-nums">{d.time}</div>
            <div className="min-w-0 flex-1">
              <div className="font-semibold leading-tight">{d.med.name}</div>
              <div className="text-sm text-stone-600">{[d.med.dosage, d.med.instructions].filter(Boolean).join(" · ")}</div>
              {d.log ? (
                <div className="text-xs text-stone-500">
                  {d.log.status === "tomado" ? "✔ Tomou" : "⏭ Pulou"} · {formatTime(d.log.recorded_at)}
                  {d.log.recorder ? ` · ${personName(d.log.recorder)}` : ""}
                </div>
              ) : due ? (
                <div className="text-xs font-medium text-amber-700">Agora</div>
              ) : null}
            </div>
            {readOnly ? null : d.log ? (
              <form action={markDose.bind(null, patientId, d.med.id, d.scheduledISO, "desfazer")}>
                <button className="text-xs text-stone-400 underline">desfazer</button>
              </form>
            ) : (
              <div className="flex flex-col gap-1">
                <form action={markDose.bind(null, patientId, d.med.id, d.scheduledISO, "tomado")}>
                  <button className="btn-secondary w-full px-3 py-2 text-sm">✔ Tomou</button>
                </form>
                <form action={markDose.bind(null, patientId, d.med.id, d.scheduledISO, "pulado")}>
                  <button className="w-full text-xs text-stone-500 underline">pular</button>
                </form>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
