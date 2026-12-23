-- =====================================================================
-- Mais Cuidados — 0012: a família escolhe o que o paciente recebe
-- Rode no SQL Editor do Supabase depois da 0011.
--
-- Cada tipo de aviso pode ser ligado/desligado por pessoa:
--   remedio     → coluna med_alerts (já existia)
--   pendencia   → coluna notify_pending (0011)
--   compromisso, lembrete, relato, emergencia → notify_prefs (jsonb)
-- Quem pode mudar: a própria pessoa, o administrador (qualquer um) e
-- os familiares (só os avisos de quem tem o papel Paciente).
-- =====================================================================

alter table public.patient_members add column if not exists notify_prefs jsonb not null default '{}'::jsonb;

create or replace function public.can_manage_alerts(p_patient uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    p_user = auth.uid()
    or public.is_owner(p_patient)
    or (
      exists (select 1 from patient_members where patient_id = p_patient and user_id = auth.uid() and role in ('owner', 'family'))
      and exists (select 1 from patient_members where patient_id = p_patient and user_id = p_user and role = 'patient')
    )
  );
$$;
revoke all on function public.can_manage_alerts(uuid, uuid) from public, anon;
grant execute on function public.can_manage_alerts(uuid, uuid) to authenticated;

create or replace function public.set_member_alert(p_patient uuid, p_user uuid, p_kind text, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_manage_alerts(p_patient, p_user) then
    raise exception 'Sem permissão para mudar os avisos desta pessoa.';
  end if;
  if p_kind = 'remedio' then
    update patient_members set med_alerts = p_on where patient_id = p_patient and user_id = p_user;
  elsif p_kind = 'pendencia' then
    update patient_members set notify_pending = p_on where patient_id = p_patient and user_id = p_user;
  elsif p_kind in ('compromisso', 'lembrete', 'relato', 'emergencia') then
    update patient_members set notify_prefs = coalesce(notify_prefs, '{}'::jsonb) || jsonb_build_object(p_kind, p_on)
     where patient_id = p_patient and user_id = p_user;
  else
    raise exception 'Tipo de aviso inválido: %', p_kind;
  end if;
  if not found then raise exception 'Pessoa não participa deste prontuário.'; end if;
end $$;
revoke all on function public.set_member_alert(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.set_member_alert(uuid, uuid, text, boolean) to authenticated;

-- A regra da 0011 passa a ser a mesma (familiares também ligam/desligam para o paciente)
create or replace function public.set_member_notify_pending(p_patient uuid, p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.set_member_alert(p_patient, p_user, 'pendencia', p_on);
end $$;
