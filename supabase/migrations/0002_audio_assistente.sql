-- =====================================================================
-- Mais Cuidados — 0002: áudios das consultas e assistente com IA
-- Rode no SQL Editor do Supabase depois da 0001.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Gravações de áudio das consultas (transcrição + sugestão de resumo)
-- O arquivo fica no bucket "documents" em {patient}/{appointment}/rec-*.ext
-- ---------------------------------------------------------------------
create type public.recording_status as enum ('enviado', 'transcrevendo', 'resumindo', 'pronto', 'erro');

create table public.recordings (
  id                 uuid primary key default gen_random_uuid(),
  patient_id         uuid not null references public.patients (id) on delete cascade,
  appointment_id     uuid not null references public.appointments (id) on delete cascade,
  storage_path       text not null unique,
  mime_type          text,
  size_bytes         bigint,
  duration_ms        integer,
  status             public.recording_status not null default 'enviado',
  error              text,
  transcript         text,
  suggested_summary  text,
  suggested_next_steps text,
  suggested_points   jsonb,          -- pontos de atenção (remédios citados, exames pedidos...)
  applied_at         timestamptz,    -- quando o resumo foi aplicado à consulta
  created_by         uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index on public.recordings (appointment_id, created_at);

create trigger recordings_touch before update on public.recordings
  for each row execute function public.touch_updated_at();
create trigger recordings_sync before insert or update on public.recordings
  for each row execute function public.sync_patient_from_appointment();

alter table public.recordings enable row level security;

-- Quem acessa a consulta (família completa ou acompanhante indicado) vê e grava áudios
create policy recordings_select on public.recordings for select
  using (public.can_access_appointment(appointment_id));
create policy recordings_insert on public.recordings for insert
  with check (created_by = auth.uid() and public.can_access_appointment(appointment_id));
create policy recordings_update on public.recordings for update
  using (public.can_access_appointment(appointment_id))
  with check (public.can_access_appointment(appointment_id));
create policy recordings_delete on public.recordings for delete
  using (created_by = auth.uid() or public.has_full_access(patient_id));

-- ---------------------------------------------------------------------
-- Uso de IA (limite diário por pessoa, controle de custo)
-- ---------------------------------------------------------------------
create table public.ai_usage (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  patient_id  uuid references public.patients (id) on delete set null,
  kind        text not null check (kind in ('assistente', 'transcricao', 'resumo')),
  input_tokens  integer,
  output_tokens integer,
  audio_ms    integer,
  created_at  timestamptz not null default now()
);
create index on public.ai_usage (user_id, created_at desc);
alter table public.ai_usage enable row level security;
create policy ai_usage_select on public.ai_usage for select using (user_id = auth.uid());
-- inserções somente pelo servidor (service role)

-- ---------------------------------------------------------------------
-- Storage: leitura também para os áudios; limite de 50 MB (máx. do plano Free)
-- ---------------------------------------------------------------------
create or replace function public.storage_can_read(object_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from documents d
    where d.storage_path = object_name
      and (
        public.has_full_access(d.patient_id)
        or (d.appointment_id is not null and public.can_access_appointment(d.appointment_id))
      )
  )
  or exists (
    select 1 from recordings r
    where r.storage_path = object_name
      and public.can_access_appointment(r.appointment_id)
  );
$$;

update storage.buckets set file_size_limit = 52428800 where id = 'documents';
