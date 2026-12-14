-- Sticker Studio destinations, repeat-use milestones, and category spotlight tracking.
create table if not exists public.sticker_usage_events (
  id uuid primary key default gen_random_uuid(),
  sticker_id uuid not null references public.stickers(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  used_at timestamptz not null default now()
);
create index if not exists sticker_usage_events_sticker_user_idx on public.sticker_usage_events(sticker_id,user_id);
create index if not exists sticker_usage_events_user_idx on public.sticker_usage_events(user_id);
alter table public.sticker_usage_events enable row level security;
drop policy if exists "Members record their own sticker uses" on public.sticker_usage_events;
create policy "Members record their own sticker uses" on public.sticker_usage_events
for insert to authenticated with check (auth.uid() = user_id);
alter table public.sticker_packs add column if not exists destinations text[] not null default array['Community']::text[];

create or replace function public.get_my_sticker_analytics()
returns table (
  sticker_id uuid, sticker_name text, storage_path text, destinations text[],
  total_uses bigint, distinct_users bigint, repeat_users bigint,
  has_star_watermark boolean, has_verified_star boolean
)
language sql security definer set search_path = public
as $$
  select s.id, s.name, s.storage_path, p.destinations,
    count(e.id)::bigint,
    count(distinct e.user_id)::bigint,
    count(distinct e.user_id) filter (
      where (select count(*) from public.sticker_usage_events e2
        where e2.sticker_id=s.id and e2.user_id=e.user_id) >= 2
    )::bigint,
    count(distinct e.user_id) >= 1000,
    count(distinct e.user_id) filter (
      where (select count(*) from public.sticker_usage_events e2
        where e2.sticker_id=s.id and e2.user_id=e.user_id) >= 2
    ) >= 1000
  from public.stickers s
  join public.sticker_packs p on p.id=s.pack_id
  left join public.sticker_usage_events e on e.sticker_id=s.id
  where s.creator_id=auth.uid() and s.is_donation=true and s.status='approved'
  group by s.id,s.name,s.storage_path,p.destinations
  order by count(e.id) desc;
$$;
revoke all on function public.get_my_sticker_analytics() from public;
grant execute on function public.get_my_sticker_analytics() to authenticated;

create or replace function public.get_category_sticker_rewards(category_name text)
returns table (sticker_id uuid, distinct_users bigint, repeat_users bigint)
language sql security definer set search_path = public
as $$
  select s.id,
    count(distinct e.user_id)::bigint,
    count(distinct e.user_id) filter (
      where (select count(*) from public.sticker_usage_events e2
        where e2.sticker_id=s.id and e2.user_id=e.user_id) >= 2
    )::bigint
  from public.stickers s
  join public.sticker_packs p on p.id=s.pack_id
  left join public.sticker_usage_events e on e.sticker_id=s.id
  where s.is_donation=true and s.status='approved'
    and (category_name='Community' or p.destinations @> array[category_name]::text[])
  group by s.id
  order by (count(distinct e.user_id) >= 10000) desc, count(distinct e.user_id) desc;
$$;
revoke all on function public.get_category_sticker_rewards(text) from public;
grant execute on function public.get_category_sticker_rewards(text) to authenticated;
