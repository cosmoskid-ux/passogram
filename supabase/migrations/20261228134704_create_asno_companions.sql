create table if not exists public.asno_companions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  adoption_status text not null check (adoption_status in ('adopted', 'declined')),
  color text not null default 'royal-purple'
    check (color in ('royal-purple', 'ocean-blue', 'emerald', 'golden', 'rose', 'silver')),
  outfit text not null default 'none'
    check (outfit in ('none', 'space-explorer', 'royal', 'casual', 'futuristic')),
  hibernating boolean not null default false,
  food_level smallint not null default 100 check (food_level between 0 and 100),
  water_level smallint not null default 100 check (water_level between 0 and 100),
  care_points bigint not null default 0 check (care_points >= 0),
  form_stage text not null default 'baby'
    check (form_stage in ('baby', 'young', 'advanced', 'rare', 'legendary')),
  last_fed_at timestamptz,
  last_watered_at timestamptz,
  adopted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.asno_companions enable row level security;
grant select, insert, update on public.asno_companions to authenticated;

drop policy if exists "Users can read their own ASNO" on public.asno_companions;
create policy "Users can read their own ASNO"
  on public.asno_companions for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their own ASNO choice" on public.asno_companions;
create policy "Users can create their own ASNO choice"
  on public.asno_companions for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own ASNO" on public.asno_companions;
create policy "Users can update their own ASNO"
  on public.asno_companions for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create index if not exists asno_companions_adopted_idx
  on public.asno_companions (adoption_status, updated_at desc);

comment on table public.asno_companions is
  'Passogram ASNO companion adoption choice, appearance and care state. Each row belongs to one authenticated user.';
