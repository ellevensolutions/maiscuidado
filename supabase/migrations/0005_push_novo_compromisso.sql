-- =====================================================================
-- Mais Cuidados — 0005: push automático a cada novo compromisso
-- Rode no SQL Editor do Supabase depois da 0004.
--
-- Como funciona: um trigger AFTER INSERT em appointments agenda (via pg_net)
-- uma chamada para https://www.maiscuidados.app/api/cron/new-appointment.
-- O app monta o push com os detalhes e envia para todos que devem saber:
-- quem tem acesso completo e o acompanhante indicado (inclusive quem criou).
-- Vale para qualquer origem: tela de agenda, assistente ou SQL.
--
-- ANTES de rodar este arquivo, guarde o CRON_SECRET no Vault UMA vez
-- (o mesmo valor do .env.local / Azure), num comando separado:
--
--   select vault.create_secret('COLE_AQUI_O_CRON_SECRET', 'maiscuidados_cron_secret');
--
-- Para trocar depois:
--   select vault.update_secret(id, 'NOVO_VALOR') from vault.secrets where name = 'maiscuidados_cron_secret';
-- =====================================================================

create extension if not exists pg_net;

create or replace function public.notify_new_appointment()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_secret text;
begin
  select decrypted_secret into v_secret
    from vault.decrypted_secrets
   where name = 'maiscuidados_cron_secret'
   limit 1;

  if v_secret is null then
    raise warning 'Mais Cuidados: segredo maiscuidados_cron_secret não está no Vault; push do compromisso % não enviado', new.id;
    return new;
  end if;

  -- pg_net só envia depois do COMMIT; se o insert for desfeito, nada sai.
  -- 30 s de prazo: o app pode estar "dormindo" no Azure e leva alguns segundos para acordar.
  perform net.http_post(
    url := 'https://www.maiscuidados.app/api/cron/new-appointment',
    body := jsonb_build_object('id', new.id),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_secret
    ),
    timeout_milliseconds := 30000
  );
  return new;
exception when others then
  -- Nunca impedir o agendamento por causa do aviso.
  raise warning 'Mais Cuidados: falha ao agendar push do compromisso %: %', new.id, sqlerrm;
  return new;
end;
$$;

revoke all on function public.notify_new_appointment() from public, anon, authenticated;

drop trigger if exists appointments_push_new on public.appointments;
create trigger appointments_push_new
  after insert on public.appointments
  for each row execute function public.notify_new_appointment();

-- Conferir as últimas chamadas (status 200 = enviado ao app):
--   select id, status_code, content::text, error_msg, created
--     from net._http_response order by created desc limit 5;
--
-- Para desligar:
--   drop trigger if exists appointments_push_new on public.appointments;
