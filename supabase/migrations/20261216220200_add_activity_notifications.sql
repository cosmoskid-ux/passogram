-- Secure activity notifications for follows, likes, comments and reposts.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  type text not null,
  entity_type text,
  entity_id text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists notifications_recipient_created_idx
  on public.notifications (recipient_id, created_at desc);
create index if not exists notifications_unread_idx
  on public.notifications (recipient_id, created_at desc)
  where read_at is null;

alter table public.notifications enable row level security;
grant select, update on public.notifications to authenticated;

drop policy if exists "Members read their own notifications" on public.notifications;
create policy "Members read their own notifications"
  on public.notifications for select to authenticated
  using ((select auth.uid()) = recipient_id);

drop policy if exists "Members mark their own notifications read" on public.notifications;
create policy "Members mark their own notifications read"
  on public.notifications for update to authenticated
  using ((select auth.uid()) = recipient_id)
  with check ((select auth.uid()) = recipient_id);

create or replace function private.create_activity_notification()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid;
  v_recipient uuid;
  v_type text;
  v_entity_type text;
  v_entity_id text;
begin
  if tg_table_name = 'follows' then
    v_actor := new.follower_id;
    v_recipient := new.following_id;
    v_type := 'follow';
    v_entity_type := 'profile';
    v_entity_id := new.following_id::text;
  elsif tg_table_name = 'post_likes' then
    v_actor := new.user_id;
    v_type := 'post_like';
    v_entity_id := new.post_id;
    v_entity_type := 'Post';
    select owner_id into v_recipient from public.media_items
      where id::text = new.post_id and content_type = 'Post' limit 1;
  elsif tg_table_name = 'reel_likes' then
    v_actor := new.user_id;
    v_type := 'reel_like';
    v_entity_id := new.reel_id;
    v_entity_type := 'Reel';
    select owner_id into v_recipient from public.media_items
      where id::text = new.reel_id and content_type = 'Reel' limit 1;
  elsif tg_table_name = 'moment_item_likes' then
    v_actor := new.user_id;
    v_type := 'moment_like';
    v_entity_id := new.media_item_id::text;
    v_entity_type := 'Moment';
    select owner_id into v_recipient from public.media_items
      where id = new.media_item_id and content_type = 'Moments' limit 1;
  elsif tg_table_name = 'spotlight_likes' then
    v_actor := new.user_id;
    v_type := 'spotlight_like';
    v_entity_id := new.spotlight_id::text;
    v_entity_type := 'Spotlight';
    select owner_id into v_recipient from public.spotlights
      where id = new.spotlight_id limit 1;
  elsif tg_table_name = 'comments' then
    v_actor := new.user_id;
    v_entity_id := new.post_id;
    v_entity_type := 'Post';
    select owner_id, case when content_type = 'Reel' then 'Reel' else 'Post' end
      into v_recipient, v_entity_type
      from public.media_items where id::text = new.post_id limit 1;
    v_type := case when v_entity_type = 'Reel' then 'reel_comment' else 'post_comment' end;
  elsif tg_table_name = 'moment_item_comments' then
    v_actor := new.user_id;
    v_type := 'moment_comment';
    v_entity_id := new.media_item_id::text;
    v_entity_type := 'Moment';
    select owner_id into v_recipient from public.media_items
      where id = new.media_item_id and content_type = 'Moments' limit 1;
  elsif tg_table_name = 'spotlight_comments' then
    v_actor := new.user_id;
    v_type := 'spotlight_comment';
    v_entity_id := new.spotlight_id::text;
    v_entity_type := 'Spotlight';
    select owner_id into v_recipient from public.spotlights
      where id = new.spotlight_id limit 1;
  elsif tg_table_name = 'post_reposts' then
    v_actor := new.user_id;
    v_type := 'post_repost';
    v_entity_id := new.post_id;
    v_entity_type := 'Post';
    select owner_id into v_recipient from public.media_items
      where id::text = new.post_id and content_type = 'Post' limit 1;
  elsif tg_table_name = 'reel_reposts' then
    v_actor := new.user_id;
    v_type := 'reel_repost';
    v_entity_id := new.reel_id;
    v_entity_type := 'Reel';
    select owner_id into v_recipient from public.media_items
      where id::text = new.reel_id and content_type = 'Reel' limit 1;
  end if;

  if v_actor is not null and v_recipient is not null and v_actor <> v_recipient then
    insert into public.notifications (recipient_id, actor_id, type, entity_type, entity_id)
    values (v_recipient, v_actor, v_type, v_entity_type, v_entity_id);
  end if;
  return new;
end;
$$;

revoke all on function private.create_activity_notification() from public, anon, authenticated;

drop trigger if exists notify_follow_activity on public.follows;
create trigger notify_follow_activity after insert on public.follows
for each row execute function private.create_activity_notification();
drop trigger if exists notify_post_like_activity on public.post_likes;
create trigger notify_post_like_activity after insert on public.post_likes
for each row execute function private.create_activity_notification();
drop trigger if exists notify_reel_like_activity on public.reel_likes;
create trigger notify_reel_like_activity after insert on public.reel_likes
for each row execute function private.create_activity_notification();
drop trigger if exists notify_moment_like_activity on public.moment_item_likes;
create trigger notify_moment_like_activity after insert on public.moment_item_likes
for each row execute function private.create_activity_notification();
drop trigger if exists notify_spotlight_like_activity on public.spotlight_likes;
create trigger notify_spotlight_like_activity after insert on public.spotlight_likes
for each row execute function private.create_activity_notification();
drop trigger if exists notify_comment_activity on public.comments;
create trigger notify_comment_activity after insert on public.comments
for each row execute function private.create_activity_notification();
drop trigger if exists notify_moment_comment_activity on public.moment_item_comments;
create trigger notify_moment_comment_activity after insert on public.moment_item_comments
for each row execute function private.create_activity_notification();
drop trigger if exists notify_spotlight_comment_activity on public.spotlight_comments;
create trigger notify_spotlight_comment_activity after insert on public.spotlight_comments
for each row execute function private.create_activity_notification();
drop trigger if exists notify_post_repost_activity on public.post_reposts;
create trigger notify_post_repost_activity after insert on public.post_reposts
for each row execute function private.create_activity_notification();
drop trigger if exists notify_reel_repost_activity on public.reel_reposts;
create trigger notify_reel_repost_activity after insert on public.reel_reposts
for each row execute function private.create_activity_notification();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'notifications'
     ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;
