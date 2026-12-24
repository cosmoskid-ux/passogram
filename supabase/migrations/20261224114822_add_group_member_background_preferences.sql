create table public.passogram_group_member_preferences (
  group_id uuid not null references public.passogram_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  background_preset text,
  background_path text,
  updated_at timestamptz not null default now(),
  primary key (group_id, user_id),
  constraint passogram_group_member_preferences_background_choice check (
    (background_preset is not null and background_path is null)
    or (background_preset is null and background_path is not null)
  ),
  constraint passogram_group_member_preferences_allowed_preset check (
    background_preset is null or background_preset in (
      'lavender-haze','quiet-ocean','soft-dusk','sage-garden','warm-sand','night-sky'
    )
  )
);

alter table public.passogram_group_member_preferences enable row level security;
grant select, insert, update, delete on public.passogram_group_member_preferences to authenticated;

create policy "Members can view their own group background preference"
on public.passogram_group_member_preferences
for select to authenticated
using (
  user_id = (select auth.uid())
  and (select private.is_passogram_group_member(group_id, (select auth.uid())))
);

create policy "Members can create their own group background preference"
on public.passogram_group_member_preferences
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and (select private.is_passogram_group_member(group_id, (select auth.uid())))
);

create policy "Members can update their own group background preference"
on public.passogram_group_member_preferences
for update to authenticated
using (
  user_id = (select auth.uid())
  and (select private.is_passogram_group_member(group_id, (select auth.uid())))
)
with check (
  user_id = (select auth.uid())
  and (select private.is_passogram_group_member(group_id, (select auth.uid())))
);

create policy "Members can delete their own group background preference"
on public.passogram_group_member_preferences
for delete to authenticated
using (
  user_id = (select auth.uid())
  and (select private.is_passogram_group_member(group_id, (select auth.uid())))
);
