-- =====================================================================
-- Mais Cuidados — 0011: Pendências e central de notificações
-- Rode no SQL Editor do Supabase depois da 0010.
-- (Usa o segredo maiscuidados_cron_secret do Vault, o mesmo da 0005.)
--
-- Pendências: tudo que o médico pede e alguém da família precisa resolver.
--   comprar_remedio  → ao confirmar "comprei", entra na rotina de remédios
--   agendar_exame    → ao confirmar "agendei", vira compromisso na agenda
--   agendar_consulta → encaminhamento para outra especialidade, idem
--   outro            → qualquer outra providência
-- Quem vê e resolve: quem tem acesso completo (administrador, família, paciente).
-- O cuidador não vê nem recebe avisos de pendências.
--
-- Notificações: cada push enviado também fica guardado aqui, por pessoa,
-- para a central (sininho). Só o servidor grava; cada um lê e marca as suas.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Quem recebe avisos de pendências
--   null  = automático: administrador e família recebem; paciente não
--   true  = recebe (o administrador pode ligar para o paciente)
--   false = não recebe
-- ---------------------------------------------------------------------
alter table public.patient_members add column if not exists notify_pending boolean;

create or replace function public.set_member_notify_pending(p_patient uuid, p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Não autenticado'; end if;
  if not public.is_owner(p_patient) and p_user <> auth.uid() then
    raise exception 'Somente o administrador pode mudar os avisos de outra pessoa.';
  end if;
  update patient_members set notify_pending = p_on where patient_id = p_patient and user_id = p_user;
  if not found then raise exception 'Pessoa não participa deste prontuário.'; end if;
end $$;

revoke all on function public.set_member_notify_pending(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_member_notify_pending(uuid, uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- Pendências
-- ---------------------------------------------------------------------
create table if not exists public.pending_tasks (
  id                    uuid primary key default gen_random_uuid(),
  patient_id            uuid not null references public.patients(id) on delete cascade,
  kind                  text not null check (kind in ('comprar_remedio', 'agendar_exame', 'agendar_consulta', 'outro')),
  title                 text not null check (length(trim(title)) between 1 and 200),
  details               text,
  specialty             text,                      -- exame/especialidade pedida
  requested_by          text,                      -- médico que pediu
  source                text not null default 'manual' check (source in ('manual', 'receita', 'consulta', 'assistente')),
  source_appointment_id uuid references public.appointments(id) on delete set null,
  source_document_id    uuid references public.documents(id) on delete set null,
  med_draft             jsonb,                     -- posologia que veio da receita (vira o remédio ao comprar)
  medication_id         uuid references public.medications(id) on delete set null, -- remédio já existente (reposição) ou criado ao resolver
  due_date              date,
  status                text not null default 'aberta' check (status in ('aberta', 'resolvida', 'cancelada')),
  assigned_to           uuid references public.profiles(id) on delete set null,
  assigned_at           timestamptz,
  resolution            text check (resolution in ('comprado', 'ja_tinha', 'agendado', 'feito', 'nao_fara')),
  resolution_note       text,
  result_appointment_id uuid references public.appointments(id) on delete set null,
  resolved_by           uuid references public.profiles(id) on delete set null,
  resolved_at           timestamptz,
  last_reminded_on      date,
  created_by            uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index if not exists pending_tasks_patient on public.pending_tasks (patient_id, status, created_at desc);
create index if not exists pending_tasks_open on public.pending_tasks (status, last_reminded_on) where status = 'aberta';

alter table public.pending_tasks enable row level security;

drop policy if exists pending_tasks_select on public.pending_tasks;
create policy pending_tasks_select on public.pending_tasks for select using (public.has_full_access(patient_id));

drop policy if exists pending_tasks_insert on public.pending_tasks;
create policy pending_tasks_insert on public.pending_tasks for insert with check (public.has_full_access(patient_id));

drop policy if exists pending_tasks_update on public.pending_tasks;
create policy pending_tasks_update on public.pending_tasks for update
  using (public.has_full_access(patient_id)) with check (public.has_full_access(patient_id));

drop policy if exists pending_tasks_delete on public.pending_tasks;
create policy pending_tasks_delete on public.pending_tasks for delete
  using (public.is_owner(patient_id) or (created_by = auth.uid() and public.has_full_access(patient_id)));

create or replace function public.pending_tasks_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.title := trim(new.title);
  if new.status = 'aberta' then
    new.resolution := null; new.resolved_at := null; new.resolved_by := null;
  elsif new.resolved_at is null then
    new.resolved_at := now();
    new.resolved_by := coalesce(new.resolved_by, auth.uid());
  end if;
  return new;
end $$;
drop trigger if exists pending_tasks_touch on public.pending_tasks;
create trigger pending_tasks_touch before insert or update on public.pending_tasks
  for each row execute function public.pending_tasks_touch();

-- ---------------------------------------------------------------------
-- Central de notificações
-- ---------------------------------------------------------------------
create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  patient_id  uuid references public.patients(id) on delete cascade,
  kind        text not null default 'aviso',
  title       text not null,
  body        text,
  url         text,
  tag         text,
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index if not exists notifications_user on public.notifications (user_id, patient_id, created_at desc);
create index if not exists notifications_unread on public.notifications (user_id, patient_id) where read_at is null;

alter table public.notifications enable row level security;

-- Sem política de insert: só o servidor (service role) grava.
drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications for select using (user_id = auth.uid());

drop policy if exists notifications_update on public.notifications;
create policy notifications_update on public.notifications for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists notifications_delete on public.notifications;
create policy notifications_delete on public.notifications for delete using (user_id = auth.uid());

-- Só a coluna read_at pode ser alterada pelo usuário
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- ---------------------------------------------------------------------
-- Lembrete diário das pendências às 09:00 (Brasília) = 12:00 UTC
-- ---------------------------------------------------------------------
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  perform cron.unschedule('maiscuidados-pendencias');
exception when others then null;
end $$;

select cron.schedule(
  'maiscuidados-pendencias',
  '0 12 * * *',
  $cron$
  select net.http_get(
    url := 'https://www.maiscuidados.app/api/cron/pending',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'maiscuidados_cron_secret' limit 1)),
    timeout_milliseconds := 30000
  );
  $cron$
);
