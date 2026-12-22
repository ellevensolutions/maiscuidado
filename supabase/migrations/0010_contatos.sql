-- =====================================================================
-- Mais Cuidados — 0010: Contatos de saúde (médicos, clínicas, laboratórios…)
-- Rode no SQL Editor do Supabase depois da 0009.
--
-- Todos do prontuário veem (inclusive o cuidador, para poder ligar).
-- Cadastrar, editar e apagar: quem tem acesso completo.
-- =====================================================================

create table if not exists public.care_contacts (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,
  kind        text not null default 'medico'
              check (kind in ('medico', 'clinica', 'laboratorio', 'hospital', 'terapeuta', 'farmacia', 'outro')),
  name        text not null check (length(trim(name)) between 1 and 160),
  specialty   text,
  phone       text,
  whatsapp    text,
  email       text,
  address     text,
  website     text,
  notes       text,
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists care_contacts_patient on public.care_contacts (patient_id, kind, name);

alter table public.care_contacts enable row level security;

drop policy if exists care_contacts_select on public.care_contacts;
create policy care_contacts_select on public.care_contacts for select using (public.is_member(patient_id));

drop policy if exists care_contacts_insert on public.care_contacts;
create policy care_contacts_insert on public.care_contacts for insert with check (public.has_full_access(patient_id));

drop policy if exists care_contacts_update on public.care_contacts;
create policy care_contacts_update on public.care_contacts for update
  using (public.has_full_access(patient_id)) with check (public.has_full_access(patient_id));

drop policy if exists care_contacts_delete on public.care_contacts;
create policy care_contacts_delete on public.care_contacts for delete using (public.has_full_access(patient_id));

create or replace function public.care_contacts_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists care_contacts_touch on public.care_contacts;
create trigger care_contacts_touch before update on public.care_contacts
  for each row execute function public.care_contacts_touch();
