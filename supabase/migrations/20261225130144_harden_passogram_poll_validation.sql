create or replace function private.track_passogram_poll_activity()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.passogram_polls
  set last_activity_at = now()
  where id = case when tg_op = 'DELETE' then old.poll_id else new.poll_id end
    and context_type in ('private_chat','group');
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function private.notify_passogram_poll_vote_batches()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare poll_row public.passogram_polls%rowtype; voter_count integer;
begin
  select * into poll_row from public.passogram_polls where id = new.poll_id;
  select count(*) into voter_count from public.passogram_poll_votes
  where poll_id = new.poll_id and user_id <> poll_row.creator_id;
  if voter_count > 0 and voter_count % 5 = 0 then
    insert into public.notifications(recipient_id,actor_id,type,entity_type,entity_id)
    values (poll_row.creator_id,new.user_id,'poll_votes_batch','poll',poll_row.id::text);
  end if;
  return new;
end;
$$;

create or replace function private.validate_passogram_poll_options()
returns trigger language plpgsql set search_path = ''
as $$
declare option_row jsonb; option_id text; option_label text; seen_ids text[] := array[]::text[];
begin
  new.created_at := now();
  new.last_activity_at := now();
  if new.expires_at <= now() or new.expires_at > now() + interval '24 hours' then
    raise exception 'Poll expiry must be within the next 24 hours.';
  end if;
  for option_row in select value from jsonb_array_elements(new.options)
  loop
    option_id := option_row->>'id';
    option_label := btrim(coalesce(option_row->>'label',''));
    if option_id is null or char_length(option_id) < 1 or char_length(option_id) > 80
      or option_label = '' or char_length(option_label) > 100 or option_id = any(seen_ids) then
      raise exception 'Poll options must have unique IDs and labels between 1 and 100 characters.';
    end if;
    seen_ids := array_append(seen_ids, option_id);
  end loop;
  return new;
end;
$$;
revoke all on function private.validate_passogram_poll_options() from public;
create trigger passogram_polls_validate_options before insert on public.passogram_polls
for each row execute function private.validate_passogram_poll_options();

drop policy if exists "Users can create polls in their own contexts" on public.passogram_polls;
create policy "Users can create polls in their own contexts" on public.passogram_polls
for insert to authenticated with check (
  creator_id = (select auth.uid()) and expires_at > now() and expires_at <= now() + interval '24 hours'
  and (
    (context_type = 'private_chat' and context_id <> (select auth.uid())
      and exists (select 1 from public.profiles p where p.id = context_id))
    or (context_type = 'group' and exists (
      select 1 from public.passogram_group_members gm where gm.group_id = context_id and gm.user_id = (select auth.uid())
    ))
    or (context_type = 'post' and exists (
      select 1 from public.media_items m where m.id = context_id and m.owner_id = (select auth.uid()) and m.content_type = 'Post'
    ))
  )
);
