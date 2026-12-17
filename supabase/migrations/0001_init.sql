-- =====================================================================
-- Mais Cuidados — prontuário digital compartilhado
-- Migração inicial: tabelas, funções de acesso, RLS, storage e RPCs
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------
create type public.member_role as enum ('owner', 'family', 'patient', 'companion');
-- owner     = administrador do prontuário (gerencia membros)
-- family    = familiar com acesso completo
-- patient   = o próprio paciente (acesso completo)
-- companion = acompanhante/cuidador: acesso limitado às consultas em que é o acompanhante

create type public.appointment_kind as enum ('consulta', 'exame', 'retorno', 'procedimento', 'terapia', 'outro');
create type public.appointment_status as enum ('agendado', 'realizado', 'cancelado');
create type public.document_category as enum ('exame', 'laudo', 'relatorio', 'pedido_medico', 'receita', 'atestado', 'outro');

-- ---------------------------------------------------------------------
-- Perfis (1:1 com auth.users)
-- ---------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text,
  email       text,
  phone       text,
  created_at  timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- Pacientes e membros (grupo de cuidado)
-- ---------------------------------------------------------------------
create table public.patients (
  id                  uuid primary key default gen_random_uuid(),
  full_name           text not null,
  birth_date          date,
  blood_type          text,
  allergies           text,
  chronic_conditions  text,
  medications         text,
  health_plan         text,
  health_plan_number  text,
  emergency_notes     text,
  created_by          uuid references auth.users (id) on delete set null default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table public.patient_members (
  patient_id    uuid not null references public.patients (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  role          public.member_role not null,
  relationship  text,              -- ex.: filho, filha, cuidador
  created_at    timestamptz not null default now(),
  primary key (patient_id, user_id)
);
create index on public.patient_members (user_id);

create table public.invitations (
  id            uuid primary key default gen_random_uuid(),
  patient_id    uuid not null references public.patients (id) on delete cascade,
  email         text not null,
  role          public.member_role not null check (role <> 'owner'),
  relationship  text,
  token         text not null unique default encode(gen_random_bytes(24), 'hex'),
  invited_by    uuid references auth.users (id) on delete set null default auth.uid(),
  accepted_by   uuid references auth.users (id) on delete set null,
  accepted_at   timestamptz,
  expires_at    timestamptz not null default now() + interval '14 days',
  created_at    timestamptz not null default now()
);
create index on public.invitations (patient_id);

-- ---------------------------------------------------------------------
-- Agenda (consultas, exames...) e registros
-- ---------------------------------------------------------------------
create table public.appointments (
  id                 uuid primary key default gen_random_uuid(),
  patient_id         uuid not null references public.patients (id) on delete cascade,
  kind               public.appointment_kind not null default 'consulta',
  title              text not null,
  specialty          text,
  professional       text,
  location           text,
  starts_at          timestamptz not null,
  ends_at            timestamptz,
  status             public.appointment_status not null default 'agendado',
  companion_user_id  uuid references public.profiles (id) on delete set null, -- acompanhante com conta
  companion_name     text,                                                   -- acompanhante sem conta (texto livre)
  preparation        text,   -- preparo: jejum, levar exames anteriores...
  summary            text,   -- o que foi dito na consulta
  next_steps         text,   -- condutas, retorno, novos pedidos
  created_by         uuid references auth.users (id) on delete set null default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index on public.appointments (patient_id, starts_at);
create index on public.appointments (starts_at) where status = 'agendado';
create index on public.appointments (companion_user_id);

-- Anotações com autor e horário (protocolo do que cada pessoa registrou)
create table public.appointment_entries (
  id              uuid primary key default gen_random_uuid(),
  appointment_id  uuid not null references public.appointments (id) on delete cascade,
  patient_id      uuid not null references public.patients (id) on delete cascade,
  author_id       uuid references public.profiles (id) on delete set null default auth.uid(),
  body            text not null check (length(body) between 1 and 10000),
  created_at      timestamptz not null default now()
);
create index on public.appointment_entries (appointment_id, created_at);

create table public.documents (
  id              uuid primary key default gen_random_uuid(),
  patient_id      uuid not null references public.patients (id) on delete cascade,
  appointment_id  uuid references public.appointments (id) on delete set null,
  category        public.document_category not null default 'outro',
  title           text not null,
  document_date   date,
  storage_path    text not null unique,
  mime_type       text,
  size_bytes      bigint,
  notes           text,
  uploaded_by     uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now()
);
create index on public.documents (patient_id, document_date desc);
create index on public.documents (appointment_id);

-- ---------------------------------------------------------------------
-- Push notifications
-- ---------------------------------------------------------------------
create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade default auth.uid(),
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now()
);
create index on public.push_subscriptions (user_id);

-- Evita lembretes duplicados (somente service role acessa)
create table public.notification_log (
  appointment_id  uuid not null references public.appointments (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  kind            text not null,
  sent_at         timestamptz not null default now(),
  primary key (appointment_id, user_id, kind)
);

-- ---------------------------------------------------------------------
-- updated_at e consistência de patient_id
-- ---------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create trigger patients_touch before update on public.patients
  for each row execute function public.touch_updated_at();
create trigger appointments_touch before update on public.appointments
  for each row execute function public.touch_updated_at();

-- Anotações e documentos vinculados a uma consulta herdam o paciente da consulta
create or replace function public.sync_patient_from_appointment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.appointment_id is not null then
    select patient_id into new.patient_id from public.appointments where id = new.appointment_id;
    if new.patient_id is null then
      raise exception 'Consulta não encontrada';
    end if;
  end if;
  return new;
end $$;

create trigger entries_sync before insert or update on public.appointment_entries
  for each row execute function public.sync_patient_from_appointment();
create trigger documents_sync before insert or update on public.documents
  for each row execute function public.sync_patient_from_appointment();

-- ---------------------------------------------------------------------
-- Funções de acesso (security definer para evitar recursão de RLS)
-- ---------------------------------------------------------------------
create or replace function public.is_member(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from patient_members where patient_id = p and user_id = auth.uid());
$$;

create or replace function public.has_full_access(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from patient_members
    where patient_id = p and user_id = auth.uid() and role in ('owner', 'family', 'patient')
  );
$$;

create or replace function public.is_owner(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from patient_members where patient_id = p and user_id = auth.uid() and role = 'owner');
$$;

create or replace function public.can_access_appointment(a uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from appointments ap
    where ap.id = a
      and (
        public.has_full_access(ap.patient_id)
        or (ap.companion_user_id = auth.uid() and public.is_member(ap.patient_id))
      )
  );
$$;

create or replace function public.shares_patient_with(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from patient_members a
    join patient_members b on b.patient_id = a.patient_id
    where a.user_id = auth.uid() and b.user_id = other
  );
$$;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.profiles            enable row level security;
alter table public.patients            enable row level security;
alter table public.patient_members     enable row level security;
alter table public.invitations         enable row level security;
alter table public.appointments        enable row level security;
alter table public.appointment_entries enable row level security;
alter table public.documents           enable row level security;
alter table public.push_subscriptions  enable row level security;
alter table public.notification_log    enable row level security;

-- profiles
create policy profiles_select on public.profiles for select
  using (id = auth.uid() or public.shares_patient_with(id));
create policy profiles_update on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

-- patients (criação somente via RPC create_patient)
create policy patients_select on public.patients for select using (public.is_member(id));
create policy patients_update on public.patients for update
  using (public.has_full_access(id)) with check (public.has_full_access(id));
create policy patients_delete on public.patients for delete using (public.is_owner(id));

-- patient_members (entrada somente via RPCs)
create policy members_select on public.patient_members for select using (public.is_member(patient_id));
create policy members_update on public.patient_members for update
  using (public.is_owner(patient_id)) with check (public.is_owner(patient_id));
create policy members_delete on public.patient_members for delete
  using (public.is_owner(patient_id) or user_id = auth.uid());

-- invitations
create policy invitations_select on public.invitations for select using (public.is_owner(patient_id));
create policy invitations_insert on public.invitations for insert with check (public.is_owner(patient_id));
create policy invitations_delete on public.invitations for delete using (public.is_owner(patient_id));

-- appointments: acompanhante só vê as consultas em que foi indicado; não edita (registra via anotações)
create policy appointments_select on public.appointments for select
  using (
    public.has_full_access(patient_id)
    or (companion_user_id = auth.uid() and public.is_member(patient_id))
  );
create policy appointments_insert on public.appointments for insert with check (public.has_full_access(patient_id));
create policy appointments_update on public.appointments for update
  using (public.has_full_access(patient_id)) with check (public.has_full_access(patient_id));
create policy appointments_delete on public.appointments for delete using (public.has_full_access(patient_id));

-- appointment_entries
create policy entries_select on public.appointment_entries for select
  using (public.can_access_appointment(appointment_id));
create policy entries_insert on public.appointment_entries for insert
  with check (author_id = auth.uid() and public.can_access_appointment(appointment_id));
create policy entries_delete on public.appointment_entries for delete
  using (author_id = auth.uid() or public.is_owner(patient_id));

-- documents
create policy documents_select on public.documents for select
  using (
    public.has_full_access(patient_id)
    or (appointment_id is not null and public.can_access_appointment(appointment_id))
  );
create policy documents_insert on public.documents for insert
  with check (
    uploaded_by = auth.uid()
    and (
      public.has_full_access(patient_id)
      or (appointment_id is not null and public.can_access_appointment(appointment_id))
    )
  );
create policy documents_update on public.documents for update
  using (public.has_full_access(patient_id)) with check (public.has_full_access(patient_id));
create policy documents_delete on public.documents for delete
  using (public.has_full_access(patient_id) or uploaded_by = auth.uid());

-- push_subscriptions
create policy push_all on public.push_subscriptions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- notification_log: sem políticas => apenas service role

-- ---------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------
create or replace function public.create_patient(p_full_name text, p_birth_date date default null, p_relationship text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Não autenticado'; end if;
  insert into patients (full_name, birth_date, created_by)
  values (p_full_name, p_birth_date, auth.uid()) returning id into v_id;
  insert into patient_members (patient_id, user_id, role, relationship)
  values (v_id, auth.uid(), 'owner', p_relationship);
  return v_id;
end $$;

-- Pré-visualização do convite (antes de aceitar)
create or replace function public.get_invitation(p_token text)
returns table (patient_name text, role public.member_role, email text, expired boolean, accepted boolean)
language sql stable security definer set search_path = public as $$
  select p.full_name, i.role, i.email, i.expires_at < now(), i.accepted_at is not null
  from invitations i join patients p on p.id = i.patient_id
  where i.token = p_token;
$$;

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

  update invitations set accepted_by = auth.uid(), accepted_at = now() where id = v_inv.id;
  return v_inv.patient_id;
end $$;

-- ---------------------------------------------------------------------
-- Storage: bucket privado "documents"
-- Caminho: {patient_id}/{appointment_id | 'geral'}/{uuid}-{arquivo}
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('documents', 'documents', false, 26214400) -- 25 MB
on conflict (id) do nothing;

create or replace function public.storage_can_write(object_name text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  parts text[] := string_to_array(object_name, '/');
  v_patient uuid;
  v_appt uuid;
begin
  if array_length(parts, 1) < 3 then return false; end if;
  begin
    v_patient := parts[1]::uuid;
  exception when others then return false;
  end;
  if public.has_full_access(v_patient) then return true; end if;
  if parts[2] = 'geral' then return false; end if;
  begin
    v_appt := parts[2]::uuid;
  exception when others then return false;
  end;
  return exists (
    select 1 from appointments where id = v_appt and patient_id = v_patient
  ) and public.can_access_appointment(v_appt);
end $$;

create or replace function public.storage_can_read(object_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from documents d
    where d.storage_path = object_name
      and (
        public.has_full_access(d.patient_id)
        or (d.appointment_id is not null and public.can_access_appointment(d.appointment_id))
      )
  );
$$;

create policy documents_bucket_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and public.storage_can_write(name));
create policy documents_bucket_select on storage.objects for select to authenticated
  using (bucket_id = 'documents' and public.storage_can_read(name));
create policy documents_bucket_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and (public.storage_can_read(name) and public.storage_can_write(name)));
