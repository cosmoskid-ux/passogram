create table if not exists public.passogram_group_board_items (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.passogram_groups(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('Link','Poll','Pinned','Event','Announcement','Location','Note')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null default '' check (char_length(body) <= 4000),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists passogram_group_board_items_group_created_idx
  on public.passogram_group_board_items(group_id, created_at desc);

alter table public.passogram_group_board_items enable row level security;
grant select, insert, update, delete on public.passogram_group_board_items to authenticated;

create policy "Registered group members can read board items"
on public.passogram_group_board_items for select to authenticated
using (
  (select auth.jwt()->>'is_anonymous') is distinct from 'true'
  and (select private.is_passogram_group_member(group_id, (select auth.uid())))
);

create policy "Registered group members can add board items"
on public.passogram_group_board_items for insert to authenticated
with check (
  created_by = (select auth.uid())
  and (select auth.jwt()->>'is_anonymous') is distinct from 'true'
  and (select private.is_passogram_group_member(group_id, (select auth.uid())))
  and (
    kind <> 'Announcement'
    or (select private.is_passogram_group_admin(group_id, (select auth.uid())))
    or exists (
      select 1 from public.passogram_group_members m
      where m.group_id = passogram_group_board_items.group_id
        and m.user_id = (select auth.uid())
        and m.role = 'Moderator'
    )
  )
);

create policy "Board item creators or admins can update board items"
on public.passogram_group_board_items for update to authenticated
using (
  (select auth.jwt()->>'is_anonymous') is distinct from 'true'
  and (select private.is_passogram_group_member(group_id, (select auth.uid())))
  and (
    created_by = (select auth.uid())
    or (select private.is_passogram_group_admin(group_id, (select auth.uid())))
  )
)
with check (
  (select private.is_passogram_group_member(group_id, (select auth.uid())))
  and (
    created_by = (select auth.uid())
    or (select private.is_passogram_group_admin(group_id, (select auth.uid())))
  )
);

create policy "Board item creators or admins can delete board items"
on public.passogram_group_board_items for delete to authenticated
using (
  (select auth.jwt()->>'is_anonymous') is distinct from 'true'
  and (select private.is_passogram_group_member(group_id, (select auth.uid())))
  and (
    created_by = (select auth.uid())
    or (select private.is_passogram_group_admin(group_id, (select auth.uid())))
  )
);

do $$
begin
  if exists (select 1 from pg_publication where pubname='supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname='supabase_realtime'
         and schemaname='public'
         and tablename='passogram_group_board_items'
     ) then
    alter publication supabase_realtime add table public.passogram_group_board_items;
  end if;
end $$;
