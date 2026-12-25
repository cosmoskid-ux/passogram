create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.passogram_polls (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  context_type text not null check (context_type in ('private_chat','group','post')),
  context_id uuid not null,
  question text not null check (char_length(btrim(question)) between 1 and 240),
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 8),
  colour text not null check (colour ~ '^#[0-9A-Fa-f]{6}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_activity_at timestamptz not null default now(),
  constraint passogram_polls_expiry_window check (expires_at > created_at and expires_at <= created_at + interval '24 hours')
);
create index passogram_polls_context_activity_idx on public.passogram_polls(context_type, context_id, last_activity_at desc);
create index passogram_polls_expiry_idx on public.passogram_polls(expires_at);

create table public.passogram_poll_votes (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.passogram_polls(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  option_id text,
  first_voted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint passogram_poll_votes_one_per_user unique (poll_id,user_id)
);
create index passogram_poll_votes_poll_option_idx on public.passogram_poll_votes(poll_id,option_id) where option_id is not null;
create index passogram_poll_votes_user_idx on public.passogram_poll_votes(user_id,poll_id);

create or replace function private.can_view_passogram_poll(target_poll uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.passogram_polls p
    where p.id = target_poll and (
      (p.context_type = 'private_chat' and (p.creator_id = (select auth.uid()) or p.context_id = (select auth.uid())))
      or (p.context_type = 'group' and exists (
        select 1 from public.passogram_group_members gm where gm.group_id = p.context_id and gm.user_id = (select auth.uid())
      ))
      or (p.context_type = 'post' and exists (
        select 1 from public.media_items m where m.id = p.context_id and m.content_type = 'Post'
          and (m.owner_id = (select auth.uid()) or m.audience = 'Everyone'
            or (m.audience = 'Followers' and exists (
              select 1 from public.follows f where f.follower_id = (select auth.uid()) and f.following_id = m.owner_id
            )))
      ))
    )
  );
$$;

create or replace function private.validate_passogram_poll_vote()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare poll_row public.passogram_polls%rowtype; option_found boolean;
begin
  select * into poll_row from public.passogram_polls where id = new.poll_id;
  if not found then raise exception 'Poll not found.'; end if;
  if poll_row.expires_at <= now() then raise exception 'Voting has ended for this poll.'; end if;
  if new.option_id is not null then
    select exists (select 1 from jsonb_array_elements(poll_row.options) opt where opt->>'id' = new.option_id) into option_found;
    if not option_found then raise exception 'Choose a valid poll option.'; end if;
  elsif tg_op = 'INSERT' then
    raise exception 'A new vote must select an option.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.track_passogram_poll_activity()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.passogram_polls set last_activity_at = now()
  where id = coalesce(new.poll_id,old.poll_id) and context_type in ('private_chat','group');
  return coalesce(new,old);
end;
$$;

create or replace function private.notify_passogram_poll_vote_batches()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare poll_row public.passogram_polls%rowtype; voter_count integer;
begin
  select * into poll_row from public.passogram_polls where id = new.poll_id;
  select count(*) into voter_count from public.passogram_poll_votes where poll_id = new.poll_id;
  if poll_row.creator_id <> new.user_id and voter_count > 0 and voter_count % 5 = 0 then
    insert into public.notifications(recipient_id,actor_id,type,entity_type,entity_id)
    values (poll_row.creator_id,new.user_id,'poll_votes_batch','poll',poll_row.id::text);
  end if;
  return new;
end;
$$;

revoke all on function private.can_view_passogram_poll(uuid) from public;
revoke all on function private.validate_passogram_poll_vote() from public;
revoke all on function private.track_passogram_poll_activity() from public;
revoke all on function private.notify_passogram_poll_vote_batches() from public;
grant execute on function private.can_view_passogram_poll(uuid) to authenticated;

create trigger passogram_poll_votes_validate before insert or update on public.passogram_poll_votes
for each row execute function private.validate_passogram_poll_vote();
create trigger passogram_poll_votes_activity after insert or update or delete on public.passogram_poll_votes
for each row execute function private.track_passogram_poll_activity();
create trigger passogram_poll_votes_notifications after insert on public.passogram_poll_votes
for each row execute function private.notify_passogram_poll_vote_batches();

alter table public.passogram_polls enable row level security;
alter table public.passogram_poll_votes enable row level security;
grant select,insert,delete on public.passogram_polls to authenticated;
grant select,insert,update on public.passogram_poll_votes to authenticated;

create policy "Poll participants can view visible polls" on public.passogram_polls
for select to authenticated using (
  (context_type = 'private_chat' and (creator_id = (select auth.uid()) or context_id = (select auth.uid())))
  or (context_type = 'group' and exists (
    select 1 from public.passogram_group_members gm where gm.group_id = context_id and gm.user_id = (select auth.uid())
  ))
  or (context_type = 'post' and exists (
    select 1 from public.media_items m where m.id = context_id and m.content_type = 'Post'
      and (m.owner_id = (select auth.uid()) or m.audience = 'Everyone'
        or (m.audience = 'Followers' and exists (
          select 1 from public.follows f where f.follower_id = (select auth.uid()) and f.following_id = m.owner_id
        )))
  ))
);
create policy "Users can create polls in their own contexts" on public.passogram_polls
for insert to authenticated with check (
  creator_id = (select auth.uid()) and expires_at <= created_at + interval '24 hours'
  and (
    (context_type = 'private_chat' and context_id <> (select auth.uid()))
    or (context_type = 'group' and exists (
      select 1 from public.passogram_group_members gm where gm.group_id = context_id and gm.user_id = (select auth.uid())
    ))
    or (context_type = 'post' and exists (
      select 1 from public.media_items m where m.id = context_id and m.owner_id = (select auth.uid()) and m.content_type = 'Post'
    ))
  )
);
create policy "Poll creators can delete their polls" on public.passogram_polls
for delete to authenticated using (creator_id = (select auth.uid()));

create policy "Participants can view votes on visible polls" on public.passogram_poll_votes
for select to authenticated using (private.can_view_passogram_poll(poll_id));
create policy "Users can cast one vote on visible active polls" on public.passogram_poll_votes
for insert to authenticated with check (user_id = (select auth.uid()) and option_id is not null and private.can_view_passogram_poll(poll_id));
create policy "Users can change or withdraw their own active vote" on public.passogram_poll_votes
for update to authenticated using (
  user_id = (select auth.uid()) and private.can_view_passogram_poll(poll_id)
  and exists (select 1 from public.passogram_polls p where p.id = poll_id and p.expires_at > now())
) with check (user_id = (select auth.uid()) and private.can_view_passogram_poll(poll_id));

do $$
begin
  if exists (select 1 from pg_publication where pubname='supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='passogram_polls') then
      alter publication supabase_realtime add table public.passogram_polls;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='passogram_poll_votes') then
      alter publication supabase_realtime add table public.passogram_poll_votes;
    end if;
  end if;
end $$;
