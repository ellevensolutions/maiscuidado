-- =====================================================================
-- Mais Cuidados — 0003: rotina de remédios com alertas por push
-- Rode no SQL Editor do Supabase depois da 0002.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Remédios
-- ---------------------------------------------------------------------
create or replace function public.valid_med_times(p text[])
returns boolean language sql immutable as $$
  select coalesce(bool_and(t ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'), true) from unnest(p) t;
$$;

create table public.medications (
  id            uuid primary key default gen_random_uuid(),
  patient_id    uuid not null references public.patients (id) on delete cascade,
  name          text not null,                 -- Losartana
  dosage        text,                          -- 50 mg · 1 comprimido
  instructions  text,                          -- em jejum, após o almoço...
  reason        text,                          -- para que serve
  prescriber    text,                          -- quem receitou
  times         text[] not null default '{}',  -- horários locais "HH:MM" (Brasília)
  days_of_week  smallint[],                    -- 0=dom ... 6=sáb; null = todos os dias
  start_date    date,
  end_date      date,                          -- null = uso contínuo
  as_needed     boolean not null default false, -- "se necessário": sem alertas
  notify        boolean not null default true,
  active        boolean not null default true,
  created_by    uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint medications_times_format check (public.valid_med_times(times)),
  constraint medications_days_range check (days_of_week is null or days_of_week <@ array[0,1,2,3,4,5,6]::smallint[])
);
create index on public.medications (patient_id, active);

create trigger medications_touch before update on public.medications
  for each row execute function public.touch_updated_at();

-- Registro de cada dose (tomada ou pulada)
create table public.medication_doses (
  id             uuid primary key default gen_random_uuid(),
  medication_id  uuid not null references public.medications (id) on delete cascade,
  patient_id     uuid not null references public.patients (id) on delete cascade,
  scheduled_for  timestamptz not null,
  status         text not null check (status in ('tomado', 'pulado')),
  note           text,
  recorded_by    uuid references public.profiles (id) on delete set null default auth.uid(),
  recorded_at    timestamptz not null default now(),
  unique (medication_id, scheduled_for)
);
create index on public.medication_doses (patient_id, scheduled_for desc);

create or replace function public.sync_patient_from_medication()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select patient_id into new.patient_id from public.medications where id = new.medication_id;
  if new.patient_id is null then raise exception 'Remédio não encontrado'; end if;
  return new;
end $$;
create trigger medication_doses_sync before insert or update on public.medication_doses
  for each row execute function public.sync_patient_from_medication();

-- Alertas já enviados (evita duplicados; só service role)
create table public.medication_alerts (
  medication_id  uuid not null references public.medications (id) on delete cascade,
  scheduled_for  timestamptz not null,
  kind           text not null check (kind in ('hora', 'atraso')),
  sent_at        timestamptz not null default now(),
  primary key (medication_id, scheduled_for, kind)
);

-- Quem recebe os alertas de remédio (cada pessoa escolhe)
alter table public.patient_members add column med_alerts boolean not null default false;

create or replace function public.set_med_alerts(p_patient uuid, p_on boolean)
returns void language sql security definer set search_path = public as $$
  update patient_members set med_alerts = p_on where patient_id = p_patient and user_id = auth.uid();
$$;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.medications enable row level security;
alter table public.medication_doses enable row level security;
alter table public.medication_alerts enable row level security;

-- Todos os membros (inclusive cuidador) veem os remédios: quem dá o remédio precisa saber
create policy medications_select on public.medications for select using (public.is_member(patient_id));
create policy medications_insert on public.medications for insert with check (public.has_full_access(patient_id));
create policy medications_update on public.medications for update
  using (public.has_full_access(patient_id)) with check (public.has_full_access(patient_id));
create policy medications_delete on public.medications for delete using (public.has_full_access(patient_id));

-- Qualquer membro registra dose (o cuidador costuma dar o remédio)
create policy doses_select on public.medication_doses for select using (public.is_member(patient_id));
create policy doses_insert on public.medication_doses for insert
  with check (recorded_by = auth.uid() and public.is_member(patient_id));
create policy doses_update on public.medication_doses for update
  using (public.is_member(patient_id)) with check (recorded_by = auth.uid() and public.is_member(patient_id));
create policy doses_delete on public.medication_doses for delete
  using (recorded_by = auth.uid() or public.has_full_access(patient_id));

-- ---------------------------------------------------------------------
-- Doses previstas num intervalo (horário de Brasília). Uso interno (cron/servidor).
-- ---------------------------------------------------------------------
create or replace function public.medication_doses_between(p_from timestamptz, p_to timestamptz)
returns table (medication_id uuid, patient_id uuid, scheduled_for timestamptz)
language sql stable security definer set search_path = public as $$
  with days as (
    select d::date as day
    from generate_series(
      (p_from at time zone 'America/Sao_Paulo')::date,
      (p_to at time zone 'America/Sao_Paulo')::date,
      interval '1 day'
    ) d
  ),
  slots as (
    select m.id, m.patient_id, ((days.day + t::time) at time zone 'America/Sao_Paulo') as at_time
    from medications m
    cross join days
    cross join lateral unnest(m.times) t
    where m.active and m.notify and not m.as_needed
      and (m.start_date is null or days.day >= m.start_date)
      and (m.end_date is null or days.day <= m.end_date)
      and (m.days_of_week is null or cardinality(m.days_of_week) = 0
           or extract(dow from days.day)::smallint = any (m.days_of_week))
  )
  select id, patient_id, at_time from slots where at_time >= p_from and at_time < p_to;
$$;

revoke execute on function public.medication_doses_between(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.medication_doses_between(timestamptz, timestamptz) to service_role;
