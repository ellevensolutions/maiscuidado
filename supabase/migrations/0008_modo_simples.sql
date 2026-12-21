-- =====================================================================
-- Mais Cuidados — 0008: modo simples por pessoa
-- Rode no SQL Editor do Supabase depois da 0007.
--
-- simple_mode: null = automático (ligado para quem tem o papel Paciente),
-- true/false = escolhido pelo administrador em Família → Editar dados.
-- =====================================================================

alter table public.patient_members add column if not exists simple_mode boolean;

create or replace function public.set_member_simple_mode(p_patient uuid, p_user uuid, p_simple boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Não autenticado'; end if;
  if not public.is_owner(p_patient) then raise exception 'Somente o administrador pode mudar o modo simples.'; end if;
  update patient_members set simple_mode = p_simple where patient_id = p_patient and user_id = p_user;
  if not found then raise exception 'Pessoa não participa deste prontuário.'; end if;
end $$;

revoke all on function public.set_member_simple_mode(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_member_simple_mode(uuid, uuid, boolean) to authenticated;
