-- Agenda os lembretes a cada 15 minutos usando pg_cron + pg_net do próprio Supabase.
-- Rode no SQL Editor depois do deploy, trocando SEU_CRON_SECRET pelo valor do .env.
-- (Database > Extensions: habilite pg_cron e pg_net)

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'maiscuidados-lembretes',
  '*/15 * * * *',
  $$
  select net.http_get(
    url := 'https://www.maiscuidados.app/api/cron/reminders',
    headers := jsonb_build_object('Authorization', 'Bearer SEU_CRON_SECRET')
  );
  $$
);

-- Para remover: select cron.unschedule('maiscuidados-lembretes');
