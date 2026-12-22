-- =====================================================================
-- Mais Cuidados — 0009: botão de emergência
-- Rode no SQL Editor do Supabase depois da 0008.
--
-- Qualquer pessoa do prontuário (paciente, família, administrador, cuidador)
-- pode acionar. Todos os outros recebem um push urgente. Quem atende marca
-- "Estou cuidando disso", e os demais ficam sabendo.
-- =====================================================================

create table if not exists public.emergency_alerts (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  lat         double precision,
  lng         double precision,
  accuracy_m  integer,
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null
);
create index if not exists emergency_alerts_patient_time on public.emergency_alerts (patient_id, created_at desc);

create table if not exists public.emergency_acks (
  alert_id   uuid not null references public.emergency_alerts(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (alert_id, user_id)
);

alter table public.emergency_alerts enable row level security;
alter table public.emergency_acks enable row level security;

drop policy if exists emergency_select on public.emergency_alerts;
create policy emergency_select on public.emergency_alerts for select using (public.is_member(patient_id));

drop policy if exists emergency_insert on public.emergency_alerts;
create policy emergency_insert on public.emergency_alerts for insert
  with check (public.is_member(patient_id) and created_by = auth.uid());

-- Encerrar ("resolvido"): qualquer membro
drop policy if exists emergency_update on public.emergency_alerts;
create policy emergency_update on public.emergency_alerts for update
  using (public.is_member(patient_id)) with check (public.is_member(patient_id));

drop policy if exists emergency_acks_select on public.emergency_acks;
create policy emergency_acks_select on public.emergency_acks for select
  using (exists (select 1 from public.emergency_alerts a where a.id = alert_id and public.is_member(a.patient_id)));

drop policy if exists emergency_acks_insert on public.emergency_acks;
create policy emergency_acks_insert on public.emergency_acks for insert
  with check (user_id = auth.uid() and exists (select 1 from public.emergency_alerts a where a.id = alert_id and public.is_member(a.patient_id)));
