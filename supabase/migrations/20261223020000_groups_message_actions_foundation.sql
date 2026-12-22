alter table public.passogram_group_messages
  add column if not exists deleted_at timestamptz,
  add column if not exists pinned_at timestamptz,
  add column if not exists pinned_by uuid references auth.users(id) on delete set null,
  add column if not exists translation_cache jsonb not null default '{}'::jsonb;

create index if not exists passogram_group_messages_pinned_idx
  on public.passogram_group_messages(group_id, pinned_at desc)
  where pinned_at is not null;

drop policy if exists "Senders can delete their own group messages" on public.passogram_group_messages;
create policy "Senders can unsend recent messages or remove own drawings"
  on public.passogram_group_messages
  for delete
  to authenticated
  using (
    sender_id = (select auth.uid())
    and private.is_passogram_group_member(group_id)
    and (
      attachment_type = 'drawing'
      or created_at >= now() - interval '14 minutes'
    )
  );

create table if not exists public.passogram_group_message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.passogram_group_messages(id) on delete cascade,
  group_id uuid not null references public.passogram_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  unique (message_id, user_id, emoji)
);

create index if not exists passogram_group_message_reactions_message_idx
  on public.passogram_group_message_reactions(message_id, created_at);

alter table public.passogram_group_message_reactions enable row level security;
grant select, insert, delete on public.passogram_group_message_reactions to authenticated;

create policy "Group members can view message reactions"
  on public.passogram_group_message_reactions
  for select
  to authenticated
  using (private.is_passogram_group_member(group_id));

create policy "Members can react as themselves"
  on public.passogram_group_message_reactions
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and private.is_passogram_group_member(group_id)
    and exists (
      select 1 from public.passogram_group_messages m
      where m.id = message_id
        and m.group_id = passogram_group_message_reactions.group_id
        and m.deleted_at is null
    )
  );

create policy "Members can remove their own reactions"
  on public.passogram_group_message_reactions
  for delete
  to authenticated
  using (
    user_id = (select auth.uid())
    and private.is_passogram_group_member(group_id)
  );


create table if not exists public.passogram_group_message_reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.passogram_group_messages(id) on delete cascade,
  group_id uuid not null references public.passogram_groups(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null default 'Other' check (char_length(reason) between 1 and 120),
  created_at timestamptz not null default now(),
  unique (message_id, reporter_id)
);

alter table public.passogram_group_message_reports enable row level security;
grant select, insert on public.passogram_group_message_reports to authenticated;

create policy "Members can report messages in their groups"
  on public.passogram_group_message_reports
  for insert
  to authenticated
  with check (
    reporter_id = (select auth.uid())
    and private.is_passogram_group_member(group_id)
    and exists (
      select 1 from public.passogram_group_messages m
      where m.id = message_id
        and m.group_id = passogram_group_message_reports.group_id
        and m.sender_id <> (select auth.uid())
    )
  );

create policy "Reporters and group admins can view reports"
  on public.passogram_group_message_reports
  for select
  to authenticated
  using (
    reporter_id = (select auth.uid())
    or private.is_passogram_group_admin(group_id)
  );

do $
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'passogram_group_message_reactions'
     ) then
    alter publication supabase_realtime add table public.passogram_group_message_reactions;
  end if;
end $$;
