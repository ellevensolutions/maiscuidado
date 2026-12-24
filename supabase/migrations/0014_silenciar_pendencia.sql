-- =====================================================================
-- Mais Cuidados — 0014: silenciar uma pendência
-- Rode no SQL Editor do Supabase depois da 0013.
-- A pendência continua aberta (na lista e no Início), mas sai do
-- lembrete diário das 9h até alguém reativar ou resolver.
-- =====================================================================

alter table public.pending_tasks add column if not exists muted_at timestamptz;
alter table public.pending_tasks add column if not exists muted_by uuid references public.profiles(id) on delete set null;

-- Ao resolver ou reabrir, o silêncio é desfeito
create or replace function public.pending_tasks_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.title := trim(new.title);
  if new.status = 'aberta' then
    new.resolution := null; new.resolved_at := null; new.resolved_by := null;
    if tg_op = 'UPDATE' and old.status <> 'aberta' then
      new.muted_at := null; new.muted_by := null;
    end if;
  else
    if new.resolved_at is null then
      new.resolved_at := now();
      new.resolved_by := coalesce(new.resolved_by, auth.uid());
    end if;
    new.muted_at := null; new.muted_by := null;
  end if;
  if new.muted_at is not null and new.muted_by is null then new.muted_by := auth.uid(); end if;
  if new.muted_at is null then new.muted_by := null; end if;
  return new;
end $$;
