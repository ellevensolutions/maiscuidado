-- =====================================================================
-- Mais Cuidados — 0013: padrão de avisos do paciente
-- Rode no SQL Editor do Supabase depois da 0012.
--
-- Quem tem o papel Paciente recebe, por padrão, só:
--   💊 hora do remédio · 📅 consultas e exames agendados · ⏰ lembretes deles
-- Pendências, relatos do diário e emergência (de outra pessoa) vêm desligados.
-- A família continua podendo mudar em Família › Notificações do paciente.
-- =====================================================================

-- Pacientes que já existem: liga a hora do remédio
update public.patient_members set med_alerts = true where role = 'patient' and med_alerts is distinct from true;

-- Novo paciente (convite aceito ou papel trocado para Paciente): já entra com a hora do remédio ligada
create or replace function public.patient_alert_defaults() returns trigger language plpgsql as $$
begin
  if new.role = 'patient' and (tg_op = 'INSERT' or old.role is distinct from 'patient') then
    new.med_alerts := true;
  end if;
  return new;
end $$;

drop trigger if exists patient_alert_defaults on public.patient_members;
create trigger patient_alert_defaults before insert or update of role on public.patient_members
  for each row execute function public.patient_alert_defaults();
