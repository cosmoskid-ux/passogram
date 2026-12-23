create table if not exists public.passogram_group_live_drawings (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.passogram_groups(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '10 minutes'),
  deleted_at timestamptz
);

create index if not exists passogram_group_live_drawings_active_idx
  on public.passogram_group_live_drawings(group_id, created_at desc)
  where deleted_at is null;

alter table public.passogram_group_live_drawings enable row level security;
grant select, insert, update on public.passogram_group_live_drawings to authenticated;

drop policy if exists "Group members can view live drawings" on public.passogram_group_live_drawings;
create policy "Group members can view live drawings"
  on public.passogram_group_live_drawings
  for select
  to authenticated
  using (
    (select auth.jwt() ->> 'is_anonymous') is distinct from 'true'
    and private.is_passogram_group_member(group_id, (select auth.uid()))
  );

drop policy if exists "Members can create their own live drawings" on public.passogram_group_live_drawings;
create policy "Members can create their own live drawings"
  on public.passogram_group_live_drawings
  for insert
  to authenticated
  with check (
    sender_id = (select auth.uid())
    and (select auth.jwt() ->> 'is_anonymous') is distinct from 'true'
    and private.is_passogram_group_member(group_id, (select auth.uid()))
  );

drop policy if exists "Creators can end their live drawings" on public.passogram_group_live_drawings;
create policy "Creators can end their live drawings"
  on public.passogram_group_live_drawings
  for update
  to authenticated
  using (
    sender_id = (select auth.uid())
    and private.is_passogram_group_member(group_id, (select auth.uid()))
  )
  with check (
    sender_id = (select auth.uid())
    and deleted_at is not null
    and private.is_passogram_group_member(group_id, (select auth.uid()))
  );

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'passogram_group_live_drawings'
  ) then
    alter publication supabase_realtime add table public.passogram_group_live_drawings;
  end if;
end;
$$;
