create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  published_at timestamptz
);

alter table public.announcements enable row level security;
grant select on public.announcements to authenticated;
grant all on public.announcements to service_role;
revoke insert, update, delete, truncate, references, trigger on public.announcements from anon, authenticated;

create policy "Registered members can read published announcements"
on public.announcements
for select
to authenticated
using (published_at is not null);

alter table public.notifications
  add column if not exists announcement_id uuid
  references public.announcements(id) on delete cascade;

create unique index if not exists notifications_announcement_recipient_unique
  on public.notifications (announcement_id, recipient_id)
  where announcement_id is not null;

create index if not exists announcements_published_at_idx
  on public.announcements (published_at desc)
  where published_at is not null;

create or replace function private.notify_existing_members_of_announcement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.published_at is null then
    return new;
  end if;

  insert into public.notifications (
    recipient_id, actor_id, type, entity_type, entity_id, announcement_id, created_at
  )
  select
    u.id, null, 'announcement', 'Announcement', new.id::text, new.id, new.published_at
  from auth.users as u
  where u.is_anonymous is false
  on conflict (announcement_id, recipient_id)
    where announcement_id is not null
    do nothing;

  return new;
end;
$$;

revoke all on function private.notify_existing_members_of_announcement() from public, anon, authenticated;

create or replace function private.notify_announcements_to_new_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_anonymous is false then
    insert into public.notifications (
      recipient_id, actor_id, type, entity_type, entity_id, announcement_id, created_at
    )
    select
      new.id, null, 'announcement', 'Announcement', a.id::text, a.id, a.published_at
    from public.announcements as a
    where a.published_at is not null
    on conflict (announcement_id, recipient_id)
      where announcement_id is not null
      do nothing;
  end if;

  return new;
end;
$$;

revoke all on function private.notify_announcements_to_new_member() from public, anon, authenticated;

drop trigger if exists notify_members_of_published_announcement on public.announcements;
create trigger notify_members_of_published_announcement
after insert or update of published_at on public.announcements
for each row
when (new.published_at is not null)
execute function private.notify_existing_members_of_announcement();

drop trigger if exists notify_new_members_of_published_announcements on auth.users;
create trigger notify_new_members_of_published_announcements
after insert on auth.users
for each row
when (new.is_anonymous is false)
execute function private.notify_announcements_to_new_member();

insert into public.announcements (title, body, published_at)
values (
  'Safer private messages',
  'Private Chat now enforces message ownership on the server. Only the person who sent a message can edit it or delete it for everyone. These changes are saved to your Passogram account, while recipients can still mark messages as read.',
  now()
);
