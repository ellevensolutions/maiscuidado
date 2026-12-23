"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { PENDING_INFO, PENDING_KINDS, type PendingKind } from "@/lib/pending";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button className="btn-primary w-full" disabled={pending}>
      {pending ? "Salvando..." : "Criar pendência e avisar a família"}
    </button>
  );
}

const WHAT: Record<PendingKind, { label: string; placeholder: string }> = {
  comprar_remedio: { label: "Remédio *", placeholder: "Ex.: Losartana 50 mg" },
  agendar_exame: { label: "Exame *", placeholder: "Ex.: Endoscopia digestiva alta" },
  agendar_consulta: { label: "Especialidade *", placeholder: "Ex.: Cardiologista" },
  outro: { label: "O que precisa ser feito *", placeholder: "Ex.: Renovar a carteirinha do plano" },
};

export function PendingForm({
  action,
  appointments,
  initialKind = "comprar_remedio",
  initialAppt,
}: {
  action: (fd: FormData) => void | Promise<void>;
  appointments: { id: string; label: string; professional: string | null }[];
  initialKind?: PendingKind;
  initialAppt?: string;
}) {
  const [kind, setKind] = useState<PendingKind>(initialKind);
  const [asNeeded, setAsNeeded] = useState(false);
  const [appt, setAppt] = useState(initialAppt ?? "");
  const prof = appointments.find((a) => a.id === appt)?.professional ?? "";

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="kind" value={kind} />
      <div className="grid grid-cols-2 gap-2">
        {PENDING_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            className={`flex flex-col items-center gap-1 rounded-2xl border p-3 text-center ${k === kind ? "border-brand-600 bg-brand-50 font-bold" : "border-stone-200 bg-white"}`}
          >
            <span className="text-3xl">{PENDING_INFO[k].emoji}</span>
            <span className="text-sm">{PENDING_INFO[k].label}</span>
          </button>
        ))}
      </div>

      <label className="block">
        <span className="label">{WHAT[kind].label}</span>
        <input name="what" className="input" required placeholder={WHAT[kind].placeholder} />
      </label>

      {kind === "comprar_remedio" && (
        <div className="card space-y-3">
          <p className="text-sm text-stone-600">Como está na receita (vai para a rotina quando alguém confirmar a compra):</p>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="label">Dose</span>
              <input name="dose" className="input" placeholder="1 comprimido" />
            </label>
            <label className="block">
              <span className="label">Como tomar</span>
              <input name="como_tomar" className="input" placeholder="Após o almoço" />
            </label>
          </div>
          <label className="flex items-center gap-3">
            <input type="checkbox" name="se_necessario" checked={asNeeded} onChange={(e) => setAsNeeded(e.target.checked)} className="h-5 w-5" />
            <span className="text-sm">Só se necessário (sem horários)</span>
          </label>
          {!asNeeded && (
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="label">Horários</span>
                <input name="horarios" className="input" placeholder="08:00, 20:00" />
              </label>
              <label className="block">
                <span className="label">Por quantos dias</span>
                <input name="duracao_dias" type="number" min={1} max={3650} className="input" placeholder="vazio = contínuo" />
              </label>
            </div>
          )}
        </div>
      )}

      {appointments.length > 0 && (
        <label className="block">
          <span className="label">Pedido em qual consulta</span>
          <select name="source_appointment_id" className="input" value={appt} onChange={(e) => setAppt(e.target.value)}>
            <option value="">— nenhuma —</option>
            {appointments.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Médico que pediu</span>
          <input name="requested_by" key={prof} defaultValue={prof} className="input" placeholder="Dr(a). ..." />
        </label>
        <label className="block">
          <span className="label">Resolver até</span>
          <input name="due_date" type="date" className="input" />
        </label>
      </div>

      <label className="block">
        <span className="label">Observações</span>
        <textarea name="details" rows={2} className="input" placeholder={kind === "agendar_exame" ? "Ex.: jejum de 8 horas; pedido está em Documentos" : "Opcional"} />
      </label>

      <Submit />
    </form>
  );
}
