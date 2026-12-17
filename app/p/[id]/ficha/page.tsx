import { redirect } from "next/navigation";
import { requireMember } from "@/lib/access";
import { ErrorBox, Field, Main, TopBar } from "@/components/ui";
import { updatePatient } from "../actions";
import type { Patient } from "@/lib/types";

export default async function FichaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string }> }) {
  const { id } = await params;
  const { erro } = await searchParams;
  const { supabase, full } = await requireMember(id);
  if (!full) redirect(`/p/${id}`);
  const { data: p } = await supabase.from("patients").select("*").eq("id", id).single<Patient>();
  if (!p) redirect("/");

  const area = (name: keyof Patient, label: string, placeholder?: string) => (
    <Field label={label}>
      <textarea name={name} rows={3} className="input" defaultValue={p[name] ?? ""} placeholder={placeholder} />
    </Field>
  );

  return (
    <>
      <TopBar title="Ficha do paciente" back={`/p/${id}`} />
      <Main>
        <form action={updatePatient.bind(null, id)} className="space-y-4">
          <ErrorBox message={erro} />
          <Field label="Nome completo">
            <input name="full_name" className="input" defaultValue={p.full_name} required />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nascimento">
              <input name="birth_date" type="date" className="input" defaultValue={p.birth_date ?? ""} />
            </Field>
            <Field label="Tipo sanguíneo">
              <input name="blood_type" className="input" defaultValue={p.blood_type ?? ""} placeholder="O+" />
            </Field>
          </div>
          {area("allergies", "Alergias", "Ex.: dipirona, frutos do mar")}
          {area("chronic_conditions", "Condições / diagnósticos", "Ex.: hipertensão, diabetes tipo 2")}
          {area("medications", "Medicamentos em uso", "Nome, dose e horário")}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Plano de saúde">
              <input name="health_plan" className="input" defaultValue={p.health_plan ?? ""} />
            </Field>
            <Field label="Nº da carteirinha">
              <input name="health_plan_number" className="input" defaultValue={p.health_plan_number ?? ""} />
            </Field>
          </div>
          {area("emergency_notes", "Observações importantes", "Contatos de emergência, cuidados especiais...")}
          <button className="btn-primary w-full">Salvar ficha</button>
        </form>
      </Main>
    </>
  );
}
