create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.sticker_moderators (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table private.sticker_moderators enable row level security;
revoke all on private.sticker_moderators from public, anon, authenticated;

-- The Passogram official account owns the current pending Love, Art and Beautiful submissions.
insert into private.sticker_moderators (user_id)
values ('02ed6195-94bc-4251-b87e-1fefa6639166')
on conflict (user_id) do nothing;

alter table public.sticker_packs
  add column if not exists reviewed_by uuid references auth.users(id),
  add column if not exists review_note text;
alter table public.stickers
  add column if not exists reviewed_by uuid references auth.users(id),
  add column if not exists review_note text;

create or replace function public.is_sticker_moderator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and exists (
      select 1 from private.sticker_moderators m
      where m.user_id = auth.uid()
    );
$$;
revoke all on function public.is_sticker_moderator() from public, anon;
grant execute on function public.is_sticker_moderator() to authenticated;

create or replace function public.get_pending_sticker_moderation()
returns table (
  pack_id uuid,
  sticker_id uuid,
  pack_name text,
  sticker_name text,
  storage_path text,
  mime_type text,
  creator_id uuid,
  creator_username text,
  creator_avatar_url text,
  destinations text[],
  is_donation boolean,
  submitted_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from private.sticker_moderators m where m.user_id = auth.uid()
  ) then
    raise exception using errcode = '42501', message = 'Not authorized to review sticker submissions.';
  end if;

  return query
  select p.id, s.id, p.name, s.name, s.storage_path, s.mime_type,
         p.creator_id, pr.username, pr.avatar_url, p.destinations,
         p.is_donation, p.created_at
  from public.sticker_packs p
  join public.stickers s on s.pack_id = p.id
  left join public.profiles pr on pr.id = p.creator_id
  where p.status = 'pending' and s.status = 'pending'
  order by p.created_at asc;
end;
$$;
revoke all on function public.get_pending_sticker_moderation() from public, anon;
grant execute on function public.get_pending_sticker_moderation() to authenticated;

create or replace function public.review_sticker_submission(
  target_pack_id uuid,
  decision text,
  review_note text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_status text;
  normalized_note text;
begin
  if auth.uid() is null or not exists (
    select 1 from private.sticker_moderators m where m.user_id = auth.uid()
  ) then
    raise exception using errcode = '42501', message = 'Not authorized to review sticker submissions.';
  end if;

  if decision not in ('approved', 'rejected') then
    raise exception using errcode = '22023', message = 'Decision must be approved or rejected.';
  end if;

  normalized_note := nullif(trim(review_note), '');
  if decision = 'rejected' and normalized_note is null then
    normalized_note := 'This sticker did not meet the community guidelines. You can revise it and submit it again.';
  end if;

  select p.status into current_status
  from public.sticker_packs p
  where p.id = target_pack_id
  for update;

  if not found or current_status <> 'pending' then
    raise exception using errcode = 'P0002', message = 'This submission is no longer pending review.';
  end if;

  if not exists (
    select 1 from public.stickers s
    where s.pack_id = target_pack_id and s.status = 'pending'
  ) then
    raise exception using errcode = 'P0002', message = 'No pending sticker is attached to this submission.';
  end if;

  update public.sticker_packs
  set status = decision,
      reviewed_at = now(),
      reviewed_by = auth.uid(),
      review_note = case when decision = 'rejected' then normalized_note else null end
  where id = target_pack_id;

  update public.stickers
  set status = decision,
      reviewed_at = now(),
      reviewed_by = auth.uid(),
      review_note = case when decision = 'rejected' then normalized_note else null end
  where pack_id = target_pack_id and status = 'pending';

  return true;
end;
$$;
revoke all on function public.review_sticker_submission(uuid, text, text) from public, anon;
grant execute on function public.review_sticker_submission(uuid, text, text) to authenticated;
