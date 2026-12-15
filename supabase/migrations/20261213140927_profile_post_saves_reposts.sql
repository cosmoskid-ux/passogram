create table if not exists public.post_saves (
  post_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint post_saves_pkey primary key (post_id, user_id),
  constraint post_saves_post_id_check check (char_length(trim(post_id)) between 1 and 160)
);

create table if not exists public.post_reposts (
  post_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint post_reposts_pkey primary key (post_id, user_id),
  constraint post_reposts_post_id_check check (char_length(trim(post_id)) between 1 and 160)
);

alter table public.post_saves enable row level security;
alter table public.post_reposts enable row level security;

grant select, insert, delete on public.post_saves to authenticated;
grant select, insert, delete on public.post_reposts to authenticated;

create policy "Users can view their own saved posts"
on public.post_saves for select to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can save posts as themselves"
on public.post_saves for insert to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can remove their own saved posts"
on public.post_saves for delete to authenticated
using ((select auth.uid()) = user_id);

create policy "Post reposts are publicly readable"
on public.post_reposts for select to authenticated, anon
using (true);

create policy "Users can repost posts as themselves"
on public.post_reposts for insert to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can remove their own post reposts"
on public.post_reposts for delete to authenticated
using ((select auth.uid()) = user_id);
