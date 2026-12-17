"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { KIND_LABEL, ROLE_LABEL, STATUS_LABEL, personName } from "@/lib/labels";
import type { Appointment, AppointmentKind, AppointmentStatus, Member } from "@/lib/types";

type Props = {
  action: (fd: FormData) => void | Promise<void>;
  members: Member[];
  initial?: Partial<Appointment> & { starts_local?: string; ends_local?: string };
  isEdit?: boolean;
};

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button className="btn-primary w-full" disabled={pending}>
      {pending ? "Salvando..." : label}
    </button>
  );
}

export function AppointmentForm({ action, members, initial = {}, isEdit }: Props) {
  const initialCompanion = initial.companion_user_id
    ? `user:${initial.companion_user_id}`
    : initial.companion_name
      ? "outro"
      : "";
  const [companion, setCompanion] = useState(initialCompanion);
  const [showRecord, setShowRecord] = useState(Boolean(isEdit));

  return (
    <form action={action} className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Tipo</span>
          <select name="kind" className="input" defaultValue={initial.kind ?? "consulta"}>
            {(Object.keys(KIND_LABEL) as AppointmentKind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Situação</span>
          <select name="status" className="input" defaultValue={initial.status ?? "agendado"}>
            {(Object.keys(STATUS_LABEL) as AppointmentStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="block">
        <span className="label">Título *</span>
        <input name="title" className="input" required defaultValue={initial.title ?? ""} placeholder="Ex.: Cardiologista — check-up" />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Especialidade</span>
          <input name="specialty" className="input" defaultValue={initial.specialty ?? ""} placeholder="Cardiologia" />
        </label>
        <label className="block">
          <span className="label">Profissional</span>
          <input name="professional" className="input" defaultValue={initial.professional ?? ""} placeholder="Dr(a). ..." />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Início *</span>
          <input name="starts_at" type="datetime-local" className="input" required defaultValue={initial.starts_local ?? ""} />
        </label>
        <label className="block">
          <span className="label">Término</span>
          <input name="ends_at" type="datetime-local" className="input" defaultValue={initial.ends_local ?? ""} />
        </label>
      </div>

      <label className="block">
        <span className="label">Local</span>
        <input name="location" className="input" defaultValue={initial.location ?? ""} placeholder="Hospital / clínica, endereço" />
      </label>

      <div className="card space-y-3 bg-brand-50/50">
        <label className="block">
          <span className="label">Quem vai acompanhar?</span>
          <select name="companion" className="input" value={companion} onChange={(e) => setCompanion(e.target.value)}>
            <option value="">A definir</option>
            {members.map((m) => (
              <option key={m.user_id} value={`user:${m.user_id}`}>
                {personName(m.profiles)} {m.relationship ? `(${m.relationship})` : `— ${ROLE_LABEL[m.role]}`}
              </option>
            ))}
            <option value="outro">Outra pessoa (sem acesso ao app)</option>
          </select>
        </label>
        {companion === "outro" && (
          <input name="companion_name" className="input" defaultValue={initial.companion_name ?? ""} placeholder="Nome de quem vai acompanhar" />
        )}
        <p className="text-xs text-stone-500">
          Quem tem acesso ao app recebe notificação do agendamento e dos lembretes, e pode registrar o que foi dito na consulta.
        </p>
      </div>

      <label className="block">
        <span className="label">Preparo / o que levar</span>
        <textarea name="preparation" rows={2} className="input" defaultValue={initial.preparation ?? ""} placeholder="Jejum de 8h, levar exames anteriores, carteirinha..." />
      </label>

      {!showRecord ? (
        <button type="button" className="text-sm font-semibold text-brand-700" onClick={() => setShowRecord(true)}>
          + Registrar o que foi dito (consulta já realizada)
        </button>
      ) : (
        <>
          <label className="block">
            <span className="label">O que foi dito na consulta</span>
            <textarea name="summary" rows={5} className="input" defaultValue={initial.summary ?? ""} placeholder="Avaliação, diagnóstico, orientações do médico..." />
          </label>
          <label className="block">
            <span className="label">Próximos passos</span>
            <textarea name="next_steps" rows={3} className="input" defaultValue={initial.next_steps ?? ""} placeholder="Novos exames, mudança de remédio, retorno em 30 dias..." />
          </label>
        </>
      )}
      {!showRecord && (
        <>
          <input type="hidden" name="summary" value={initial.summary ?? ""} />
          <input type="hidden" name="next_steps" value={initial.next_steps ?? ""} />
        </>
      )}

      <Submit label={isEdit ? "Salvar alterações" : "Agendar"} />
    </form>
  );
}
