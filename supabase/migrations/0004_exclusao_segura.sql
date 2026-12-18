-- =====================================================================
-- Mais Cuidados — 0004: exclusão segura de arquivos
-- Só quem pode excluir o registro (família com acesso completo ou quem
-- enviou) pode apagar o arquivo no Storage. Antes, um acompanhante
-- conseguia apagar o arquivo de um documento enviado por outra pessoa.
-- =====================================================================

create or replace function public.storage_can_delete(object_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from documents d
    where d.storage_path = object_name
      and (public.has_full_access(d.patient_id) or d.uploaded_by = auth.uid())
  )
  or exists (
    select 1 from recordings r
    where r.storage_path = object_name
      and (public.has_full_access(r.patient_id) or r.created_by = auth.uid())
  )
  -- arquivo enviado mas ainda sem registro (upload interrompido): quem pode gravar na pasta pode limpar
  or (
    not exists (select 1 from documents d where d.storage_path = object_name)
    and not exists (select 1 from recordings r where r.storage_path = object_name)
    and public.storage_can_write(object_name)
  );
$$;

drop policy if exists documents_bucket_delete on storage.objects;
create policy documents_bucket_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and public.storage_can_delete(name));

-- Leitura: inclui arquivos sem registro (envio interrompido) para quem pode gravar
-- na pasta. Sem isso, o Postgres não deixa apagar o arquivo órfão (DELETE exige ler).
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
  )
  or (
    not exists (select 1 from documents d where d.storage_path = object_name)
    and not exists (select 1 from recordings r where r.storage_path = object_name)
    and public.storage_can_write(object_name)
  );
$$;
