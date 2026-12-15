-- Moments collections and per-item engagement for Passogram Preview.
create table if not exists public.moment_collections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 40),
  cover_media_item_id uuid references public.media_items(id) on delete set null,
  privacy text not null default 'Everyone' check (privacy in ('Everyone','Followers','Only me')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.media_items
  add column if not exists moment_collection_id uuid references public.moment_collections(id) on delete set null,
  add column if not exists moment_position integer not null default 0;
create index if not exists moment_collections_owner_order_idx on public.moment_collections(owner_id, sort_order, created_at desc);
create index if not exists media_items_moment_collection_order_idx on public.media_items(moment_collection_id, moment_position, created_at);
alter table public.moment_collections enable row level security;
create policy "Owners manage their Moment collections" on public.moment_collections for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Visible Moment collections can be read" on public.moment_collections for select to authenticated
  using (owner_id = (select auth.uid()) or privacy = 'Everyone' or (privacy = 'Followers' and exists (
    select 1 from public.follows f where f.follower_id = (select auth.uid()) and f.following_id = moment_collections.owner_id
  )));
create table if not exists public.moment_item_likes (
  media_item_id uuid not null references public.media_items(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (media_item_id, user_id)
);
alter table public.moment_item_likes enable row level security;
create policy "Visible Moment likes can be read" on public.moment_item_likes for select to authenticated using (exists (
  select 1 from public.media_items m where m.id = media_item_id and (m.owner_id = (select auth.uid()) or m.audience = 'Everyone'
    or (m.audience = 'Followers' and exists (select 1 from public.follows f where f.follower_id = (select auth.uid()) and f.following_id = m.owner_id)))
));
create policy "Members like visible Moment items" on public.moment_item_likes for insert to authenticated with check (
  user_id = (select auth.uid()) and exists (select 1 from public.media_items m where m.id = media_item_id
    and (m.owner_id = (select auth.uid()) or m.audience = 'Everyone'
      or (m.audience = 'Followers' and exists (select 1 from public.follows f where f.follower_id = (select auth.uid()) and f.following_id = m.owner_id))))
);
create policy "Members remove their Moment likes" on public.moment_item_likes for delete to authenticated using (user_id = (select auth.uid()));
create table if not exists public.moment_item_comments (
  id uuid primary key default gen_random_uuid(),
  media_item_id uuid not null references public.media_items(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  parent_id uuid,
  content text not null check (char_length(btrim(content)) between 1 and 2000),
  created_at timestamptz not null default now(),
  constraint moment_item_comments_parent_same_item_fk foreign key (parent_id, media_item_id)
    references public.moment_item_comments(id, media_item_id) on delete cascade,
  constraint moment_item_comments_id_item_unique unique (id, media_item_id)
);
create index if not exists moment_item_comments_feed_idx on public.moment_item_comments(media_item_id, created_at desc);
alter table public.moment_item_comments enable row level security;
create policy "Visible Moment comments can be read" on public.moment_item_comments for select to authenticated using (exists (
  select 1 from public.media_items m where m.id = media_item_id and (m.owner_id = (select auth.uid()) or m.audience = 'Everyone'
    or (m.audience = 'Followers' and exists (select 1 from public.follows f where f.follower_id = (select auth.uid()) and f.following_id = m.owner_id)))
));
create policy "Members comment on visible Moment items" on public.moment_item_comments for insert to authenticated with check (
  user_id = (select auth.uid()) and exists (select 1 from public.media_items m where m.id = media_item_id
    and (m.owner_id = (select auth.uid()) or m.audience = 'Everyone'
      or (m.audience = 'Followers' and exists (select 1 from public.follows f where f.follower_id = (select auth.uid()) and f.following_id = m.owner_id))))
);
create policy "Authors or item owners delete Moment comments" on public.moment_item_comments for delete to authenticated using (
  user_id = (select auth.uid()) or exists (select 1 from public.media_items m where m.id = media_item_id and m.owner_id = (select auth.uid()))
);
grant select, insert, delete on public.moment_item_likes to authenticated;
grant select, insert, delete on public.moment_item_comments to authenticated;
grant select, insert, update, delete on public.moment_collections to authenticated;
alter publication supabase_realtime add table public.moment_item_likes;
alter publication supabase_realtime add table public.moment_item_comments;
