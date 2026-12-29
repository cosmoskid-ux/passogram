-- Persistent ASNO living-world preferences, wellbeing and discoveries.
-- Evolution points remain protected by the existing server-side care RPC.
create table if not exists public.asno_world_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  cleanliness smallint not null default 100 check (cleanliness between 0 and 100),
  energy smallint not null default 100 check (energy between 0 and 100),
  happiness smallint not null default 100 check (happiness between 0 and 100),
  eye_color text not null default 'violet' check (eye_color in ('violet', 'blue', 'green', 'amber', 'rose', 'silver')),
  accessory text not null default 'none' check (accessory in ('none', 'star', 'bow', 'leaf', 'halo', 'scarf')),
  personality text not null default 'curious' check (personality in ('curious', 'gentle', 'playful', 'brave', 'calm')),
  active_environment text not null default 'garden' check (active_environment in ('garden', 'forest', 'lakeside', 'sky-sanctuary', 'crystal-valley')),
  unlocked_environments text[] not null default array['garden']::text[],
  discoveries jsonb not null default '[]'::jsonb check (jsonb_typeof(discoveries) = 'array'),
  milestones jsonb not null default '[]'::jsonb check (jsonb_typeof(milestones) = 'array'),
  exploration_mode text not null default 'direct' check (exploration_mode in ('direct', 'autonomous')),
  last_rest_started_at timestamptz,
  rest_completes_at timestamptz,
  hibernation_started_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.asno_world_state enable row level security;
revoke all on public.asno_world_state from anon;
grant select, insert, update on public.asno_world_state to authenticated;
drop policy if exists "Users can read their own ASNO world" on public.asno_world_state;
create policy "Users can read their own ASNO world" on public.asno_world_state for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can create their own ASNO world" on public.asno_world_state;
create policy "Users can create their own ASNO world" on public.asno_world_state for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users can update their own ASNO world" on public.asno_world_state;
create policy "Users can update their own ASNO world" on public.asno_world_state for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
comment on table public.asno_world_state is 'Per-account ASNO environment, appearance preferences, wellbeing, exploration discoveries and rest state. Care points remain protected in asno_companions.';
