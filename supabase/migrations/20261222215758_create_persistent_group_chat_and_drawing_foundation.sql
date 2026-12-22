
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.passogram_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  description text not null default '' check (char_length(description) <= 180),
  avatar_path text,
  theme text not null default 'midnight' check (theme in ('midnight','violet','gold','ocean','rose')),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.passogram_group_members (
  group_id uuid not null references public.passogram_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'Member' check (role in ('Admin','Moderator','Member')),
  added_by uuid references auth.users(id) on delete set null,
  joined_at timestamptz not null default now(),
  primary key (group_id,user_id)
);

create table public.passogram_group_messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.passogram_groups(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null default '' check (char_length(body) <= 4000),
  attachment_path text,
  attachment_type text not null default 'text' check (attachment_type in ('text','image','video','drawing','sticker','voice')),
  attachment_mime_type text,
  reply_to uuid references public.passogram_group_messages(id) on delete set null,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  constraint passogram_group_message_content_check check (char_length(btrim(body)) > 0 or attachment_path is not null)
);

create index passogram_group_members_user_idx on public.passogram_group_members(user_id,group_id);
create index passogram_group_messages_group_created_idx on public.passogram_group_messages(group_id,created_at);
create index passogram_group_messages_sender_idx on public.passogram_group_messages(sender_id,created_at);

create table public.passogram_user_saved_stickers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'Saved drawing' check (char_length(btrim(name)) between 1 and 60),
  storage_path text not null unique,
  created_at timestamptz not null default now()
);
create index passogram_user_saved_stickers_owner_idx on public.passogram_user_saved_stickers(user_id,created_at desc);

create or replace function private.is_passogram_group_member(target_group uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.passogram_group_members m
    where m.group_id = target_group and m.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_passogram_group_admin(target_group uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.passogram_groups g
    where g.id = target_group and g.created_by = (select auth.uid())
  ) or exists (
    select 1 from public.passogram_group_members m
    where m.group_id = target_group and m.user_id = (select auth.uid()) and m.role = 'Admin'
  );
$$;

revoke all on function private.is_passogram_group_member(uuid) from public;
revoke all on function private.is_passogram_group_admin(uuid) from public;
grant execute on function private.is_passogram_group_member(uuid) to authenticated;
grant execute on function private.is_passogram_group_admin(uuid) to authenticated;

alter table public.passogram_groups enable row level security;
alter table public.passogram_group_members enable row level security;
alter table public.passogram_group_messages enable row level security;
alter table public.passogram_user_saved_stickers enable row level security;

grant select,insert,update,delete on public.passogram_groups to authenticated;
grant select,insert,update,delete on public.passogram_group_members to authenticated;
grant select,insert,update,delete on public.passogram_group_messages to authenticated;
grant select,insert,delete on public.passogram_user_saved_stickers to authenticated;

create policy "Group members can view their groups" on public.passogram_groups for select to authenticated using (private.is_passogram_group_member(id));
create policy "Registered users can create groups as themselves" on public.passogram_groups for insert to authenticated with check (created_by = (select auth.uid()) and (select auth.jwt()->>'is_anonymous') is distinct from 'true');
create policy "Group admins can update group details" on public.passogram_groups for update to authenticated using (private.is_passogram_group_admin(id)) with check (private.is_passogram_group_admin(id));
create policy "Group creators can delete their groups" on public.passogram_groups for delete to authenticated using (created_by = (select auth.uid()));

create policy "Group members can view member identities" on public.passogram_group_members for select to authenticated using (private.is_passogram_group_member(group_id));
create policy "Group admins can add members" on public.passogram_group_members for insert to authenticated with check (private.is_passogram_group_admin(group_id) and (select auth.jwt()->>'is_anonymous') is distinct from 'true');
create policy "Group admins can update member roles" on public.passogram_group_members for update to authenticated using (private.is_passogram_group_admin(group_id)) with check (private.is_passogram_group_admin(group_id));
create policy "Members can leave or admins can remove members" on public.passogram_group_members for delete to authenticated using (user_id = (select auth.uid()) or private.is_passogram_group_admin(group_id));

create policy "Group members can read messages" on public.passogram_group_messages for select to authenticated using (private.is_passogram_group_member(group_id));
create policy "Group members can send messages as themselves" on public.passogram_group_messages for insert to authenticated with check (sender_id = (select auth.uid()) and private.is_passogram_group_member(group_id) and (select auth.jwt()->>'is_anonymous') is distinct from 'true');
create policy "Senders can edit their own group messages" on public.passogram_group_messages for update to authenticated using (sender_id = (select auth.uid()) and private.is_passogram_group_member(group_id)) with check (sender_id = (select auth.uid()) and private.is_passogram_group_member(group_id));
create policy "Senders can delete their own group messages" on public.passogram_group_messages for delete to authenticated using (sender_id = (select auth.uid()) and private.is_passogram_group_member(group_id));

create policy "Users can read their saved stickers" on public.passogram_user_saved_stickers for select to authenticated using (user_id = (select auth.uid()));
create policy "Users can save their own stickers" on public.passogram_user_saved_stickers for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Users can delete their own saved stickers" on public.passogram_user_saved_stickers for delete to authenticated using (user_id = (select auth.uid()));

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values
 ('passogram-group-media','passogram-group-media',false,12582912,array['image/png','image/jpeg','image/webp','image/gif','video/mp4','video/webm','audio/webm','audio/ogg']),
 ('passogram-user-stickers','passogram-user-stickers',false,5242880,array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

create policy "Group members can view group media" on storage.objects for select to authenticated using (bucket_id='passogram-group-media' and split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and private.is_passogram_group_member(split_part(name,'/',1)::uuid));
create policy "Group members can upload their own group media" on storage.objects for insert to authenticated with check (bucket_id='passogram-group-media' and split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and split_part(name,'/',2)=(select auth.uid())::text and private.is_passogram_group_member(split_part(name,'/',1)::uuid));
create policy "Users can delete their own group media" on storage.objects for delete to authenticated using (bucket_id='passogram-group-media' and split_part(name,'/',2)=(select auth.uid())::text and split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and private.is_passogram_group_member(split_part(name,'/',1)::uuid));

create policy "Users can view their saved sticker media" on storage.objects for select to authenticated using (bucket_id='passogram-user-stickers' and split_part(name,'/',1)=(select auth.uid())::text);
create policy "Users can upload their saved sticker media" on storage.objects for insert to authenticated with check (bucket_id='passogram-user-stickers' and split_part(name,'/',1)=(select auth.uid())::text);
create policy "Users can delete their saved sticker media" on storage.objects for delete to authenticated using (bucket_id='passogram-user-stickers' and split_part(name,'/',1)=(select auth.uid())::text);

do $$
begin
  if exists (select 1 from pg_publication where pubname='supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='passogram_group_messages') then
    alter publication supabase_realtime add table public.passogram_group_messages;
  end if;
end $$;
