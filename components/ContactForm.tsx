import { Field } from "@/components/ui";
import { CONTACT_KINDS, type CareContact } from "@/lib/contacts";

/** Formulário de contato (novo ou edição). Só o nome é obrigatório. */
export function ContactForm({
  action,
  initial,
  submitLabel,
}: {
  action: (fd: FormData) => void | Promise<void>;
  initial: Partial<CareContact>;
  submitLabel: string;
}) {
  return (
    <form action={action} className="card space-y-3">
      <Field label="Tipo">
        <select name="kind" className="input" defaultValue={initial.kind ?? "medico"}>
          {CONTACT_KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.emoji} {k.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Nome">
        <input name="name" className="input" required defaultValue={initial.name ?? ""} placeholder="Ex.: Dr. Leandro Lemos Minarro, Laboratório Fleury" />
      </Field>
      <Field label="Especialidade / serviço">
        <input name="specialty" className="input" defaultValue={initial.specialty ?? ""} placeholder="Ex.: Otorrino, exames de sangue, fisioterapia" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Telefone">
          <input name="phone" type="tel" className="input" defaultValue={initial.phone ?? ""} placeholder="(11) 3333-4444" />
        </Field>
        <Field label="WhatsApp">
          <input name="whatsapp" type="tel" className="input" defaultValue={initial.whatsapp ?? ""} placeholder="(11) 98888-7777" />
        </Field>
      </div>
      <Field label="Endereço">
        <input name="address" className="input" defaultValue={initial.address ?? ""} placeholder="Rua, número, bairro, cidade" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="E-mail">
          <input name="email" type="email" className="input" defaultValue={initial.email ?? ""} />
        </Field>
        <Field label="Site / agendamento on-line">
          <input name="website" className="input" defaultValue={initial.website ?? ""} placeholder="www..." />
        </Field>
      </div>
      <Field label="Observações" hint="Convênio, CRM, secretária, horário de atendimento…">
        <textarea name="notes" rows={3} className="input" defaultValue={initial.notes ?? ""} />
      </Field>
      <button className="btn-primary w-full py-3">{submitLabel}</button>
    </form>
  );
}
