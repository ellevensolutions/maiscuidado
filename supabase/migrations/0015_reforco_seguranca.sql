-- =====================================================================
-- Mais Cuidados — 0015: reforço de segurança (avisos do verificador do Supabase)
--
-- 1) search_path fixo nas funções que não tinham.
-- 2) Funções SECURITY DEFINER não respondem mais a quem não fez login (anon).
--    Todas as telas que as usam exigem login (inclusive o convite).
--    Funções usadas só por triggers não podem mais ser chamadas pela API:
--    o trigger continua funcionando (a permissão é conferida ao criar o trigger).
-- =====================================================================

-- 1) search_path fixo
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('pending_tasks_touch', 'touch_updated_at', 'valid_med_times', 'journal_touch', 'care_contacts_touch', 'patient_alert_defaults')
  loop
    execute format('alter function %s set search_path = public, pg_temp', f.sig);
  end loop;
end $$;

-- 2) SECURITY DEFINER: fora do alcance de anon; trigger-only fora da API
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname, t.typname as ret
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      join pg_type t on t.oid = p.prorettype
     where n.nspname = 'public' and p.prosecdef
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    if f.ret = 'trigger' then
      execute format('revoke execute on function %s from authenticated', f.sig);
    else
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- Funções criadas no futuro no schema public não ficam executáveis por anon por padrão
alter default privileges in schema public revoke execute on functions from public, anon;
