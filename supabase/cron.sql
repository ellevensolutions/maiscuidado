-- Agendamentos no próprio Supabase (pg_cron + pg_net).
-- Rode no SQL Editor depois do deploy, trocando SEU_CRON_SECRET pelo valor do .env.
-- (Database > Extensions: habilite pg_cron e pg_net)

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 1) Lembretes de consultas e exames (véspera e 2h antes) — a cada 30 minutos
select cron.schedule(
  'maiscuidados-lembretes',
  '*/30 * * * *',
  $$
  select net.http_get(
    url := 'https://www.maiscuidados.app/api/cron/reminders',
    headers := jsonb_build_object('Authorization', 'Bearer SEU_CRON_SECRET')
  );
  $$
);

-- 2) Remédios — o banco confere a cada minuto e SÓ chama o app quando há dose
--    no horário. O aviso só informa (não cobra confirmação).
--    Assim o app continua dormindo no resto do tempo.
select cron.schedule(
  'maiscuidados-remedios',
  '* * * * *',
  $$
  select net.http_get(
    url := 'https://www.maiscuidados.app/api/cron/medications',
    headers := jsonb_build_object('Authorization', 'Bearer SEU_CRON_SECRET')
  )
  where exists (select 1 from public.medication_doses_between(now() - interval '1 minute', now() + interval '1 minute'));
  $$
);

-- Para remover:
--   select cron.unschedule('maiscuidados-lembretes');
--   select cron.unschedule('maiscuidados-remedios');
-- Se o job de lembretes já existir, rode só o bloco 2.

-- 3) Pendências — lembrete diário às 09:00 de Brasília (12:00 UTC).
--    Já é criado pela migração 0011 (usa o segredo do Vault). Para conferir:
--      select jobname, schedule from cron.job where jobname = 'maiscuidados-pendencias';
