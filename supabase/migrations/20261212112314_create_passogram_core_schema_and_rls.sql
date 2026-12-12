-- Preview-only schema baseline reconstructed from Production catalog metadata.
-- Schema, constraints, indexes, policies and bucket configuration only; no user records or auth data.
create table public.comment_likes (
  id uuid default gen_random_uuid() not null,
  comment_id uuid not null,
  user_id uuid not null,
  created_at timestamp with time zone default now() not null
);

create table public.comments (
  id uuid default gen_random_uuid() not null,
  post_id text not null,
  user_id uuid not null,
  parent_id uuid,
  content text not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table public.follows (
  follower_id uuid not null,
  following_id uuid not null,
  created_at timestamp with time zone default now() not null
);

create table public.post_likes (
  id uuid default gen_random_uuid() not null,
  post_id text not null,
  user_id uuid not null,
  created_at timestamp with time zone default now() not null
);

create table public.post_spotlights (
  id uuid default gen_random_uuid() not null,
  post_id text not null,
  user_id uuid not null,
  created_at timestamp with time zone default now() not null,
  expires_at timestamp with time zone default (now() + '24:00:00'::interval) not null
);

create table public.reel_likes (
  reel_id text not null,
  user_id uuid not null,
  created_at timestamp with time zone default now() not null
);

create table public.reel_reposts (
  reel_id text not null,
  user_id uuid not null,
  created_at timestamp with time zone default now() not null
);

create table public.reel_saves (
  reel_id text not null,
  user_id uuid not null,
  created_at timestamp with time zone default now() not null
);

create table public.reel_spotlights (
  id uuid default gen_random_uuid() not null,
  reel_id text not null,
  user_id uuid not null,
  created_at timestamp with time zone default now() not null,
  expires_at timestamp with time zone default (now() + '24:00:00'::interval) not null
);

create table public.spotlight_comment_likes (
  comment_id uuid not null,
  user_id uuid not null,
  created_at timestamp with time zone default now() not null
);

create table public.spotlight_comments (
  id uuid default gen_random_uuid() not null,
  spotlight_id uuid not null,
  user_id uuid not null,
  content text not null,
  parent_id uuid,
  created_at timestamp with time zone default now() not null
);

create table public.spotlight_likes (
  spotlight_id uuid not null,
  user_id uuid not null,
  created_at timestamp with time zone default now() not null
);

create table public.spotlight_processing_jobs (
  id uuid default gen_random_uuid() not null,
  spotlight_id uuid not null,
  owner_id uuid not null,
  source_path text not null,
  status text default 'queued'::text not null,
  progress integer default 0 not null,
  attempts integer default 0 not null,
  error_message text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table public.spotlights (
  id uuid default gen_random_uuid() not null,
  owner_id uuid not null,
  media_path text not null,
  media_type text not null,
  caption text default ''::text not null,
  trim_start numeric,
  trim_end numeric,
  video_muted boolean default false not null,
  filter_style text,
  transform_style text,
  text_layers jsonb default '[]'::jsonb not null,
  stickers jsonb default '[]'::jsonb not null,
  drawing_data_url text,
  created_at timestamp with time zone default now() not null,
  expires_at timestamp with time zone default (now() + '24:00:00'::interval) not null,
  processing_status text default 'ready'::text not null,
  playback_variants jsonb default '{}'::jsonb not null,
  processing_error text,
  processing_requested boolean default false not null
);

create table public.thought_likes (
  id uuid default gen_random_uuid() not null,
  thought_id uuid not null,
  user_id uuid not null,
  created_at timestamp with time zone default now() not null
);

create table public.thought_member_profiles (
  user_id uuid not null,
  username text not null,
  avatar_url text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table public.thought_replies (
  id uuid default gen_random_uuid() not null,
  thought_id uuid not null,
  user_id uuid not null,
  content character varying(300) not null,
  created_at timestamp with time zone default now() not null
);

create table public.thought_views (
  id uuid default gen_random_uuid() not null,
  thought_id uuid not null,
  user_id uuid not null,
  viewed_at timestamp with time zone default now() not null
);

create table public.thoughts (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  content character varying(150) not null,
  song_title text,
  song_artist text,
  lyrics text,
  created_at timestamp with time zone default now() not null,
  expires_at timestamp with time zone default (now() + '24:00:00'::interval) not null,
  text_color text default '#f7fbfd'::text not null,
  text_size text default '1.35rem'::text not null,
  text_align text default 'center'::text not null,
  thought_background text default '#171e3a'::text not null,
  font_style text default 'normal'::text not null,
  song_start_seconds numeric(10,2),
  song_end_seconds numeric(10,2)
);

alter table public.comment_likes add constraint comment_likes_one_per_user UNIQUE (comment_id, user_id);
alter table public.comment_likes add constraint comment_likes_pkey PRIMARY KEY (id);
alter table public.comments add constraint comments_id_post_id_unique UNIQUE (id, post_id);
alter table public.comments add constraint comments_pkey PRIMARY KEY (id);
alter table public.follows add constraint follows_pkey PRIMARY KEY (follower_id, following_id);
alter table public.post_likes add constraint post_likes_one_per_user UNIQUE (post_id, user_id);
alter table public.post_likes add constraint post_likes_pkey PRIMARY KEY (id);
alter table public.post_spotlights add constraint post_spotlights_pkey PRIMARY KEY (id);
alter table public.reel_likes add constraint reel_likes_pkey PRIMARY KEY (reel_id, user_id);
alter table public.reel_reposts add constraint reel_reposts_pkey PRIMARY KEY (reel_id, user_id);
alter table public.reel_saves add constraint reel_saves_pkey PRIMARY KEY (reel_id, user_id);
alter table public.reel_spotlights add constraint reel_spotlights_pkey PRIMARY KEY (id);
alter table public.spotlight_comment_likes add constraint spotlight_comment_likes_pkey PRIMARY KEY (comment_id, user_id);
alter table public.spotlight_comments add constraint spotlight_comments_pkey PRIMARY KEY (id);
alter table public.spotlight_likes add constraint spotlight_likes_pkey PRIMARY KEY (spotlight_id, user_id);
alter table public.spotlight_processing_jobs add constraint spotlight_processing_jobs_pkey PRIMARY KEY (id);
alter table public.spotlight_processing_jobs add constraint spotlight_processing_jobs_spotlight_id_key UNIQUE (spotlight_id);
alter table public.spotlights add constraint spotlights_pkey PRIMARY KEY (id);
alter table public.thought_likes add constraint thought_likes_pkey PRIMARY KEY (id);
alter table public.thought_likes add constraint thought_likes_thought_id_user_id_key UNIQUE (thought_id, user_id);
alter table public.thought_member_profiles add constraint thought_member_profiles_pkey PRIMARY KEY (user_id);
alter table public.thought_member_profiles add constraint thought_member_profiles_username_key UNIQUE (username);
alter table public.thought_replies add constraint thought_replies_pkey PRIMARY KEY (id);
alter table public.thought_views add constraint thought_views_pkey PRIMARY KEY (id);
alter table public.thought_views add constraint thought_views_thought_id_user_id_key UNIQUE (thought_id, user_id);
alter table public.thoughts add constraint thoughts_pkey PRIMARY KEY (id);

alter table public.comments add constraint comments_content_check CHECK (((char_length(TRIM(BOTH FROM content)) >= 1) AND (char_length(TRIM(BOTH FROM content)) <= 2000)));
alter table public.follows add constraint follows_no_self_follow CHECK ((follower_id <> following_id));
alter table public.post_spotlights add constraint post_spotlights_post_id_check CHECK (((char_length(TRIM(BOTH FROM post_id)) >= 1) AND (char_length(TRIM(BOTH FROM post_id)) <= 160)));
alter table public.reel_likes add constraint reel_likes_reel_id_check CHECK (((char_length(TRIM(BOTH FROM reel_id)) >= 1) AND (char_length(TRIM(BOTH FROM reel_id)) <= 160)));
alter table public.reel_reposts add constraint reel_reposts_reel_id_check CHECK (((char_length(TRIM(BOTH FROM reel_id)) >= 1) AND (char_length(TRIM(BOTH FROM reel_id)) <= 160)));
alter table public.reel_saves add constraint reel_saves_reel_id_check CHECK (((char_length(TRIM(BOTH FROM reel_id)) >= 1) AND (char_length(TRIM(BOTH FROM reel_id)) <= 160)));
alter table public.reel_spotlights add constraint reel_spotlights_reel_id_check CHECK (((char_length(TRIM(BOTH FROM reel_id)) >= 1) AND (char_length(TRIM(BOTH FROM reel_id)) <= 160)));
alter table public.spotlight_comments add constraint spotlight_comments_content_check CHECK (((char_length(TRIM(BOTH FROM content)) >= 1) AND (char_length(TRIM(BOTH FROM content)) <= 2000)));
alter table public.spotlight_processing_jobs add constraint spotlight_processing_jobs_progress_check CHECK (((progress >= 0) AND (progress <= 100)));
alter table public.spotlight_processing_jobs add constraint spotlight_processing_jobs_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'processing'::text, 'completed'::text, 'failed'::text])));
alter table public.spotlights add constraint spotlights_expiry_window CHECK (((expires_at > created_at) AND (expires_at <= ((created_at + '24:00:00'::interval) + '00:01:00'::interval))));
alter table public.spotlights add constraint spotlights_processing_status_check CHECK ((processing_status = ANY (ARRAY['processing'::text, 'ready'::text, 'failed'::text])));
alter table public.thought_replies add constraint thought_replies_content_check CHECK ((char_length(TRIM(BOTH FROM content)) > 0));

alter table public.comment_likes add constraint comment_likes_comment_id_fkey FOREIGN KEY (comment_id) REFERENCES comments(id) ON DELETE CASCADE;
alter table public.comment_likes add constraint comment_likes_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.comments add constraint comments_parent_same_post_fk FOREIGN KEY (parent_id, post_id) REFERENCES comments(id, post_id) ON DELETE CASCADE;
alter table public.comments add constraint comments_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.follows add constraint follows_follower_id_fkey FOREIGN KEY (follower_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.follows add constraint follows_following_id_fkey FOREIGN KEY (following_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.post_likes add constraint post_likes_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.post_spotlights add constraint post_spotlights_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.reel_likes add constraint reel_likes_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.reel_reposts add constraint reel_reposts_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.reel_saves add constraint reel_saves_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.reel_spotlights add constraint reel_spotlights_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.spotlight_comment_likes add constraint spotlight_comment_likes_comment_id_fkey FOREIGN KEY (comment_id) REFERENCES spotlight_comments(id) ON DELETE CASCADE;
alter table public.spotlight_comment_likes add constraint spotlight_comment_likes_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.spotlight_comments add constraint spotlight_comments_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES spotlight_comments(id) ON DELETE CASCADE;
alter table public.spotlight_comments add constraint spotlight_comments_spotlight_id_fkey FOREIGN KEY (spotlight_id) REFERENCES spotlights(id) ON DELETE CASCADE;
alter table public.spotlight_comments add constraint spotlight_comments_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.spotlight_likes add constraint spotlight_likes_spotlight_id_fkey FOREIGN KEY (spotlight_id) REFERENCES spotlights(id) ON DELETE CASCADE;
alter table public.spotlight_likes add constraint spotlight_likes_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.spotlight_processing_jobs add constraint spotlight_processing_jobs_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.spotlight_processing_jobs add constraint spotlight_processing_jobs_spotlight_id_fkey FOREIGN KEY (spotlight_id) REFERENCES spotlights(id) ON DELETE CASCADE;
alter table public.spotlights add constraint spotlights_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.thought_likes add constraint thought_likes_profile_fkey FOREIGN KEY (user_id) REFERENCES thought_member_profiles(user_id) ON DELETE CASCADE;
alter table public.thought_likes add constraint thought_likes_thought_id_fkey FOREIGN KEY (thought_id) REFERENCES thoughts(id) ON DELETE CASCADE;
alter table public.thought_likes add constraint thought_likes_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.thought_member_profiles add constraint thought_member_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.thought_replies add constraint thought_replies_thought_id_fkey FOREIGN KEY (thought_id) REFERENCES thoughts(id) ON DELETE CASCADE;
alter table public.thought_replies add constraint thought_replies_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.thought_views add constraint thought_views_profile_fkey FOREIGN KEY (user_id) REFERENCES thought_member_profiles(user_id) ON DELETE CASCADE;
alter table public.thought_views add constraint thought_views_thought_id_fkey FOREIGN KEY (thought_id) REFERENCES thoughts(id) ON DELETE CASCADE;
alter table public.thought_views add constraint thought_views_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.thoughts add constraint thoughts_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX comment_likes_comment_id_idx ON public.comment_likes USING btree (comment_id);
CREATE INDEX comments_post_created_idx ON public.comments USING btree (post_id, created_at);
CREATE INDEX comments_parent_id_idx ON public.comments USING btree (parent_id);
CREATE INDEX follows_following_id_idx ON public.follows USING btree (following_id);
CREATE INDEX post_likes_post_id_idx ON public.post_likes USING btree (post_id);
CREATE INDEX spotlight_comment_likes_user_idx ON public.spotlight_comment_likes USING btree (user_id);
CREATE INDEX spotlight_comments_feed_idx ON public.spotlight_comments USING btree (spotlight_id, created_at DESC);
CREATE INDEX spotlight_comments_user_idx ON public.spotlight_comments USING btree (user_id);
CREATE INDEX spotlight_likes_user_idx ON public.spotlight_likes USING btree (user_id);
CREATE INDEX spotlight_processing_jobs_status_created_idx ON public.spotlight_processing_jobs USING btree (status, created_at);
CREATE INDEX spotlights_active_owner_idx ON public.spotlights USING btree (owner_id, expires_at DESC);
CREATE INDEX spotlights_active_expiry_idx ON public.spotlights USING btree (expires_at);
CREATE INDEX thoughts_created_idx ON public.thoughts USING btree (created_at DESC);

alter table public.comment_likes enable row level security;
alter table public.comments enable row level security;
alter table public.follows enable row level security;
alter table public.post_likes enable row level security;
alter table public.post_spotlights enable row level security;
alter table public.reel_likes enable row level security;
alter table public.reel_reposts enable row level security;
alter table public.reel_saves enable row level security;
alter table public.reel_spotlights enable row level security;
alter table public.spotlight_comment_likes enable row level security;
alter table public.spotlight_comments enable row level security;
alter table public.spotlight_likes enable row level security;
alter table public.spotlight_processing_jobs enable row level security;
alter table public.spotlights enable row level security;
alter table public.thought_likes enable row level security;
alter table public.thought_member_profiles enable row level security;
alter table public.thought_replies enable row level security;
alter table public.thought_views enable row level security;
alter table public.thoughts enable row level security;

grant usage on schema public to anon, authenticated;
grant select,insert,update,delete on all tables in schema public to anon,authenticated;
revoke all on public.spotlight_processing_jobs from anon,authenticated;
grant select on public.spotlight_processing_jobs to authenticated;
grant all on all tables in schema public to service_role;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types) values ('spotlight-media','spotlight-media',false,104857600,array['image/png','image/webp','image/avif','image/jpeg','video/quicktime','video/webm','video/mp2t','application/vnd.apple.mpegurl','video/mp4']) on conflict (id) do update set public=false,file_size_limit=104857600,allowed_mime_types=excluded.allowed_mime_types;

create policy "Comment likes are publicly readable" on public.comment_likes as permissive for select to anon, authenticated using (true);
create policy "Users can like comments as themselves" on public.comment_likes as permissive for insert to authenticated with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can remove their own comment likes" on public.comment_likes as permissive for delete to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Comments are publicly readable" on public.comments as permissive for select to anon, authenticated using (true);
create policy "Users can create comments as themselves" on public.comments as permissive for insert to authenticated with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can delete their own comments" on public.comments as permissive for delete to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can edit their own comments" on public.comments as permissive for update to authenticated using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Follow relationships are publicly readable" on public.follows as permissive for select to anon, authenticated using (true);
create policy "Users can follow as themselves" on public.follows as permissive for insert to authenticated with check ((( SELECT auth.uid() AS uid) = follower_id));
create policy "Users can unfollow as themselves" on public.follows as permissive for delete to authenticated using ((( SELECT auth.uid() AS uid) = follower_id));
create policy "Post likes are publicly readable" on public.post_likes as permissive for select to anon, authenticated using (true);
create policy "Users can like posts as themselves" on public.post_likes as permissive for insert to authenticated with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can remove their own post likes" on public.post_likes as permissive for delete to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Anyone can view active post Spotlights" on public.post_spotlights as permissive for select to anon using ((expires_at > now()));
create policy "Users can publish own post Spotlights" on public.post_spotlights as permissive for insert to authenticated with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can remove own post Spotlights" on public.post_spotlights as permissive for delete to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can view active and own post Spotlights" on public.post_spotlights as permissive for select to authenticated using (((expires_at > now()) OR (( SELECT auth.uid() AS uid) = user_id)));
create policy "Reel likes are publicly readable" on public.reel_likes as permissive for select to anon, authenticated using (true);
create policy "Users can like reels as themselves" on public.reel_likes as permissive for insert to authenticated with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can remove their own reel likes" on public.reel_likes as permissive for delete to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Reel reposts are publicly readable" on public.reel_reposts as permissive for select to anon, authenticated using (true);
create policy "Users can create their own Reel reposts" on public.reel_reposts as permissive for insert to authenticated with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can remove their own Reel reposts" on public.reel_reposts as permissive for delete to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can read their own Reel saves" on public.reel_saves as permissive for select to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can remove their own Reel saves" on public.reel_saves as permissive for delete to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can save Reels as themselves" on public.reel_saves as permissive for insert to authenticated with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Anyone can view active Reel Spotlights" on public.reel_spotlights as permissive for select to anon using ((expires_at > now()));
create policy "Users can publish their own Reel Spotlights" on public.reel_spotlights as permissive for insert to authenticated with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can remove their own Reel Spotlights" on public.reel_spotlights as permissive for delete to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can view active and own Reel Spotlights" on public.reel_spotlights as permissive for select to authenticated using (((expires_at > now()) OR (( SELECT auth.uid() AS uid) = user_id)));
create policy "Spotlight comment likes are readable" on public.spotlight_comment_likes as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM (spotlight_comments c
     JOIN spotlights s ON ((s.id = c.spotlight_id)))
  WHERE ((c.id = spotlight_comment_likes.comment_id) AND (s.expires_at > now())))));
create policy "Users like comments on active spotlights" on public.spotlight_comment_likes as permissive for insert to authenticated with check (((user_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM (spotlight_comments c
     JOIN spotlights s ON ((s.id = c.spotlight_id)))
  WHERE ((c.id = spotlight_comment_likes.comment_id) AND (s.expires_at > now()))))));
create policy "Users remove their own spotlight comment likes" on public.spotlight_comment_likes as permissive for delete to authenticated using ((user_id = auth.uid()));
create policy "Active spotlight comments are readable" on public.spotlight_comments as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM spotlights s
  WHERE ((s.id = spotlight_comments.spotlight_id) AND (s.expires_at > now())))));
create policy "Users comment on active spotlights" on public.spotlight_comments as permissive for insert to authenticated with check (((user_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM spotlights s
  WHERE ((s.id = spotlight_comments.spotlight_id) AND (s.expires_at > now()))))));
create policy "Users delete their own spotlight comments" on public.spotlight_comments as permissive for delete to authenticated using ((user_id = auth.uid()));
create policy "Active spotlight likes are readable" on public.spotlight_likes as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM spotlights s
  WHERE ((s.id = spotlight_likes.spotlight_id) AND (s.expires_at > now())))));
create policy "Users like active spotlights" on public.spotlight_likes as permissive for insert to authenticated with check (((user_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM spotlights s
  WHERE ((s.id = spotlight_likes.spotlight_id) AND (s.expires_at > now()))))));
create policy "Users remove their spotlight likes" on public.spotlight_likes as permissive for delete to authenticated using ((user_id = auth.uid()));
create policy "Users can view their own Spotlight processing status" on public.spotlight_processing_jobs as permissive for select to authenticated using ((( SELECT auth.uid() AS uid) = owner_id));
create policy "Active spotlights are readable" on public.spotlights as permissive for select to authenticated using ((expires_at > now()));
create policy "Users create their own spotlights" on public.spotlights as permissive for insert to authenticated with check ((owner_id = auth.uid()));
create policy "Users delete their own spotlights" on public.spotlights as permissive for delete to authenticated using ((owner_id = auth.uid()));
create policy "Users update their own spotlights" on public.spotlights as permissive for update to authenticated using ((owner_id = auth.uid())) with check ((owner_id = auth.uid()));
create policy "Thought likes visible to owner and liker" on public.thought_likes as permissive for select to authenticated using (((user_id = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM thoughts t
  WHERE ((t.id = thought_likes.thought_id) AND (t.user_id = ( SELECT auth.uid() AS uid)))))));
create policy "Users can like thoughts as themselves" on public.thought_likes as permissive for insert to authenticated with check ((user_id = ( SELECT auth.uid() AS uid)));
create policy "Users can remove their own thought likes" on public.thought_likes as permissive for delete to authenticated using ((user_id = ( SELECT auth.uid() AS uid)));
create policy "Thought member profiles are publicly viewable" on public.thought_member_profiles as permissive for select to authenticated using (true);
create policy "Users can create their own thought profile" on public.thought_member_profiles as permissive for insert to authenticated with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Users can update their own thought profile" on public.thought_member_profiles as permissive for update to authenticated using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Thought replies visible to owner and author" on public.thought_replies as permissive for select to authenticated using (((user_id = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM thoughts t
  WHERE ((t.id = thought_replies.thought_id) AND (t.user_id = ( SELECT auth.uid() AS uid)))))));
create policy "Users can delete their own thought replies" on public.thought_replies as permissive for delete to authenticated using ((user_id = ( SELECT auth.uid() AS uid)));
create policy "Users can reply as themselves" on public.thought_replies as permissive for insert to authenticated with check ((user_id = ( SELECT auth.uid() AS uid)));
create policy "Thought views visible to owner and viewer" on public.thought_views as permissive for select to authenticated using (((user_id = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM thoughts t
  WHERE ((t.id = thought_views.thought_id) AND (t.user_id = ( SELECT auth.uid() AS uid)))))));
create policy "Users can record their own thought views" on public.thought_views as permissive for insert to authenticated with check ((user_id = ( SELECT auth.uid() AS uid)));
create policy "Thoughts are viewable by everyone" on public.thoughts as permissive for select to public using ((expires_at > now()));
create policy "Users can create their own thoughts" on public.thoughts as permissive for insert to public with check ((auth.uid() = user_id));
create policy "Users can delete their own thoughts" on public.thoughts as permissive for delete to public using ((auth.uid() = user_id));
create policy "Users can update their own thoughts" on public.thoughts as permissive for update to public using ((auth.uid() = user_id)) with check ((auth.uid() = user_id));

create policy "Authenticated users can read active Spotlight media" on storage.objects as permissive for select to authenticated using (((bucket_id = 'spotlight-media'::text) AND (EXISTS ( SELECT 1
   FROM spotlights s
  WHERE ((s.media_path = objects.name) AND (s.expires_at > now()))))));
create policy "Users delete their own spotlight media" on storage.objects as permissive for delete to authenticated using (((bucket_id = 'spotlight-media'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text)));
create policy "Users update their own spotlight media" on storage.objects as permissive for update to authenticated using (((bucket_id = 'spotlight-media'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text))) with check (((bucket_id = 'spotlight-media'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text)));
create policy "Users upload their own spotlight media" on storage.objects as permissive for insert to authenticated with check (((bucket_id = 'spotlight-media'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text)));