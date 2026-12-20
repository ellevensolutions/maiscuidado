-- =====================================================================
-- Mais Cuidados — 0007: Diário de saúde (relatos do dia a dia)
-- Rode no SQL Editor do Supabase depois da 0006.
--
-- Cada relato: o que a pessoa contou (texto, digitado ou falado), como está
-- (humor 1 a 5), sintomas, intensidade e remédios que precisou tomar.
-- Quem lê: quem tem acesso completo (administrador, família, a paciente).
-- O cuidador (acesso limitado) pode registrar e vê só os relatos que ele escreveu.
-- =====================================================================

create table if not exists public.journal_entries (
  id            uuid primary key default gen_random_uuid(),
  patient_id    uuid not null references public.patients(id) on delete cascade,
  author_id     uuid references public.profiles(id) on delete set null default auth.uid(),
  occurred_at   timestamptz not null default now(),          -- quando aconteceu
  body          text not null check (length(trim(body)) between 1 and 4000),
  mood          smallint check (mood between 1 and 5),        -- 1 muito mal … 5 muito bem
  symptoms      text[] not null default '{}',
  intensity     text check (intensity in ('leve', 'moderada', 'forte')),
  meds_taken    text[] not null default '{}',
  source        text not null default 'texto' check (source in ('texto', 'voz', 'assistente')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists journal_entries_patient_time on public.journal_entries (patient_id, occurred_at desc);

alter table public.journal_entries enable row level security;

drop policy if exists journal_select on public.journal_entries;
create policy journal_select on public.journal_entries for select
  using (public.has_full_access(patient_id) or (public.is_member(patient_id) and author_id = auth.uid()));

drop policy if exists journal_insert on public.journal_entries;
create policy journal_insert on public.journal_entries for insert
  with check (public.is_member(patient_id) and author_id = auth.uid());

-- Corrigir: quem escreveu. Apagar: quem escreveu ou o administrador.
drop policy if exists journal_update on public.journal_entries;
create policy journal_update on public.journal_entries for update
  using (author_id = auth.uid() and public.is_member(patient_id))
  with check (author_id = auth.uid() and public.is_member(patient_id));

drop policy if exists journal_delete on public.journal_entries;
create policy journal_delete on public.journal_entries for delete
  using ((author_id = auth.uid() and public.is_member(patient_id)) or public.is_owner(patient_id));

create or replace function public.journal_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.symptoms := coalesce(array(select distinct lower(trim(s)) from unnest(new.symptoms) s where trim(s) <> '' limit 12), '{}');
  new.meds_taken := coalesce(array(select distinct trim(m) from unnest(new.meds_taken) m where trim(m) <> '' limit 12), '{}');
  return new;
end $$;

drop trigger if exists journal_touch on public.journal_entries;
create trigger journal_touch before insert or update on public.journal_entries
  for each row execute function public.journal_touch();
