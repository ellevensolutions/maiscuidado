-- =====================================================================
-- Mais Cuidados — 0006: nome no convite e edição de participantes pelo admin
-- Rode no SQL Editor do Supabase depois da 0005.
-- =====================================================================

-- 1) Nome da pessoa convidada (usado quando ela aceitar)
alter table public.invitations add column if not exists full_name text;

-- 2) Ao aceitar: grava parentesco e, se a pessoa ainda está com o nome
--    "automático" (o começo do e-mail) ou sem nome, usa o nome do convite.
create or replace function public.accept_invitation(p_token text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_inv invitations%rowtype;
  v_email text;
begin
  if auth.uid() is null then raise exception 'Não autenticado'; end if;
  select * into v_inv from invitations where token = p_token for update;
  if not found then raise exception 'Convite inválido'; end if;
  if v_inv.accepted_at is not null then raise exception 'Convite já utilizado'; end if;
  if v_inv.expires_at < now() then raise exception 'Convite expirado'; end if;

  select email into v_email from auth.users where id = auth.uid();
  if lower(v_email) <> lower(v_inv.email) then
    raise exception 'Este convite foi enviado para outro e-mail (%).', v_inv.email;
  end if;

  insert into patient_members (patient_id, user_id, role, relationship)
  values (v_inv.patient_id, auth.uid(), v_inv.role, v_inv.relationship)
  on conflict (patient_id, user_id) do update
    set role = case when patient_members.role = 'owner' then 'owner'::member_role else excluded.role end,
        relationship = coalesce(excluded.relationship, patient_members.relationship);

  if nullif(trim(v_inv.full_name), '') is not null then
    update profiles
       set full_name = trim(v_inv.full_name)
     where id = auth.uid()
       and (full_name is null or trim(full_name) = '' or full_name = split_part(email, '@', 1));
  end if;

  update invitations set accepted_by = auth.uid(), accepted_at = now() where id = v_inv.id;
  return v_inv.patient_id;
end $$;

-- 3) Administrador edita nome, telefone e parentesco de quem participa do prontuário.
--    Só vale para pessoas que são membros deste paciente.
create or replace function public.admin_update_member(
  p_patient uuid,
  p_user uuid,
  p_full_name text,
  p_relationship text,
  p_phone text
) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Não autenticado'; end if;
  if not public.is_owner(p_patient) then raise exception 'Somente o administrador pode editar participantes.'; end if;
  if not exists (select 1 from patient_members where patient_id = p_patient and user_id = p_user) then
    raise exception 'Pessoa não participa deste prontuário.';
  end if;
  if nullif(trim(p_full_name), '') is null then raise exception 'Informe o nome.'; end if;

  update profiles
     set full_name = left(trim(p_full_name), 120),
         phone = nullif(left(trim(coalesce(p_phone, '')), 40), '')
   where id = p_user;

  update patient_members
     set relationship = nullif(left(trim(coalesce(p_relationship, '')), 60), '')
   where patient_id = p_patient and user_id = p_user;
end $$;

revoke all on function public.admin_update_member(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.admin_update_member(uuid, uuid, text, text, text) to authenticated;
