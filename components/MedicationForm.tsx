"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { WEEKDAYS, everyNHours, isTime, type Medication } from "@/lib/meds";

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button className="btn-primary w-full" disabled={pending}>
      {pending ? "Salvando..." : label}
    </button>
  );
}

export function MedicationForm({
  action,
  initial,
  today,
}: {
  action: (fd: FormData) => void | Promise<void>;
  initial?: Partial<Medication>;
  today: string;
}) {
  const [asNeeded, setAsNeeded] = useState(Boolean(initial?.as_needed));
  const [times, setTimes] = useState<string[]>(initial?.times?.length ? [...initial.times].sort() : ["08:00"]);
  const [everyDay, setEveryDay] = useState(!initial?.days_of_week || initial.days_of_week.length === 0 || initial.days_of_week.length === 7);
  const [days, setDays] = useState<number[]>(initial?.days_of_week ?? [1, 2, 3, 4, 5]);
  const [continuous, setContinuous] = useState(!initial?.end_date);
  const [helperStart, setHelperStart] = useState("08:00");
  const [helperHours, setHelperHours] = useState(8);

  const validTimes = times.filter(isTime);

  return (
    <form action={action} className="space-y-4">
      <label className="block">
        <span className="label">Nome do remédio *</span>
        <input name="name" className="input" required defaultValue={initial?.name ?? ""} placeholder="Ex.: Losartana" />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Dose / posologia</span>
          <input name="dosage" className="input" defaultValue={initial?.dosage ?? ""} placeholder="50 mg · 1 comprimido" />
        </label>
        <label className="block">
          <span className="label">Como tomar</span>
          <input name="instructions" className="input" defaultValue={initial?.instructions ?? ""} placeholder="Em jejum, com água" />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Para que serve</span>
          <input name="reason" className="input" defaultValue={initial?.reason ?? ""} placeholder="Pressão" />
        </label>
        <label className="block">
          <span className="label">Quem receitou</span>
          <input name="prescriber" className="input" defaultValue={initial?.prescriber ?? ""} placeholder="Dr(a). ..." />
        </label>
      </div>

      <label className="flex items-center gap-3 rounded-xl border border-stone-200 bg-white p-3">
        <input type="checkbox" name="as_needed" checked={asNeeded} onChange={(e) => setAsNeeded(e.target.checked)} className="h-5 w-5" />
        <span>
          <span className="block font-medium">Tomar só se necessário</span>
          <span className="block text-xs text-stone-500">Ex.: remédio para dor. Fica na lista, sem horários e sem alertas.</span>
        </span>
      </label>

      {!asNeeded && (
        <div className="card space-y-4">
          <div className="space-y-2">
            <span className="label">Horários *</span>
            <input type="hidden" name="times" value={validTimes.join(",")} />
            <div className="flex flex-wrap gap-2">
              {times.map((t, i) => (
                <div key={i} className="flex items-center gap-1">
                  <input
                    type="time"
                    value={t}
                    onChange={(e) => setTimes((prev) => prev.map((x, j) => (j === i ? e.target.value : x)))}
                    className="input w-32 py-2"
                  />
                  {times.length > 1 && (
                    <button type="button" aria-label="Remover horário" className="px-2 text-stone-400" onClick={() => setTimes((prev) => prev.filter((_, j) => j !== i))}>
                      ✕
                    </button>
                  )}
                </div>
              ))}
              <button type="button" className="btn-secondary py-2 text-sm" onClick={() => setTimes((prev) => [...prev, "12:00"])}>
                + horário
              </button>
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer text-brand-700">Gerar horários "de X em X horas"</summary>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                a cada
                <select value={helperHours} onChange={(e) => setHelperHours(Number(e.target.value))} className="input w-20 py-2">
                  {[4, 6, 8, 12, 24].map((h) => (
                    <option key={h} value={h}>
                      {h}h
                    </option>
                  ))}
                </select>
                começando às
                <input type="time" value={helperStart} onChange={(e) => setHelperStart(e.target.value)} className="input w-32 py-2" />
                <button type="button" className="btn-secondary py-2 text-sm" onClick={() => setTimes(everyNHours(helperStart, helperHours))}>
                  Aplicar
                </button>
              </div>
            </details>
          </div>

          <div className="space-y-2">
            <span className="label">Dias</span>
            <input type="hidden" name="days" value={everyDay ? "" : days.join(",")} />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={everyDay} onChange={(e) => setEveryDay(e.target.checked)} className="h-5 w-5" /> Todos os dias
            </label>
            {!everyDay && (
              <div className="flex flex-wrap gap-2">
                {WEEKDAYS.map((d, i) => {
                  const on = days.includes(i);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDays((prev) => (on ? prev.filter((x) => x !== i) : [...prev, i]))}
                      className={`h-11 w-12 rounded-xl border text-sm font-semibold ${on ? "border-brand-600 bg-brand-600 text-white" : "border-stone-300 bg-white text-stone-600"}`}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <label className="flex items-center gap-3">
            <input type="checkbox" name="notify" defaultChecked={initial?.notify ?? true} className="h-5 w-5" />
            <span className="text-sm">🔔 Enviar alerta nos horários</span>
          </label>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Começa em</span>
          <input type="date" name="start_date" className="input" defaultValue={initial?.start_date ?? today} />
        </label>
        <label className="block">
          <span className="label">Termina em</span>
          <input type="date" name="end_date" className="input" defaultValue={initial?.end_date ?? ""} disabled={continuous} />
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="continuous" checked={continuous} onChange={(e) => setContinuous(e.target.checked)} className="h-5 w-5" /> Uso contínuo (sem data para terminar)
      </label>

      <Submit label={initial?.id ? "Salvar alterações" : "Cadastrar remédio"} />
    </form>
  );
}
