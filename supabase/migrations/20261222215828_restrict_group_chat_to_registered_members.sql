
create or replace function private.is_passogram_group_member(target_group uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null
    and (select auth.jwt()->>'is_anonymous') is distinct from 'true'
    and exists (select 1 from public.passogram_group_members m where m.group_id=target_group and m.user_id=(select auth.uid()));
$$;

create or replace function private.is_passogram_group_admin(target_group uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null
    and (select auth.jwt()->>'is_anonymous') is distinct from 'true'
    and (
      exists (select 1 from public.passogram_groups g where g.id=target_group and g.created_by=(select auth.uid()))
      or exists (select 1 from public.passogram_group_members m where m.group_id=target_group and m.user_id=(select auth.uid()) and m.role='Admin')
    );
$$;

drop policy "Group members can view their groups" on public.passogram_groups;
create policy "Registered group members can view their groups" on public.passogram_groups for select to authenticated using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and private.is_passogram_group_member(id));
drop policy "Group members can view member identities" on public.passogram_group_members;
create policy "Registered group members can view member identities" on public.passogram_group_members for select to authenticated using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and private.is_passogram_group_member(group_id));
drop policy "Group members can read messages" on public.passogram_group_messages;
create policy "Registered group members can read messages" on public.passogram_group_messages for select to authenticated using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and private.is_passogram_group_member(group_id));

drop policy "Users can read their saved stickers" on public.passogram_user_saved_stickers;
create policy "Registered users can read their saved stickers" on public.passogram_user_saved_stickers for select to authenticated using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and user_id=(select auth.uid()));
drop policy "Users can save their own stickers" on public.passogram_user_saved_stickers;
create policy "Registered users can save their own stickers" on public.passogram_user_saved_stickers for insert to authenticated with check ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and user_id=(select auth.uid()));
drop policy "Users can delete their own saved stickers" on public.passogram_user_saved_stickers;
create policy "Registered users can delete their own saved stickers" on public.passogram_user_saved_stickers for delete to authenticated using ((select auth.jwt()->>'is_anonymous') is distinct from 'true' and user_id=(select auth.uid()));

drop policy "Group members can view group media" on storage.objects;
create policy "Registered group members can view group media" on storage.objects for select to authenticated using (bucket_id='passogram-group-media' and (select auth.jwt()->>'is_anonymous') is distinct from 'true' and split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and private.is_passogram_group_member(split_part(name,'/',1)::uuid));
drop policy "Group members can upload their own group media" on storage.objects;
create policy "Registered group members can upload their own group media" on storage.objects for insert to authenticated with check (bucket_id='passogram-group-media' and (select auth.jwt()->>'is_anonymous') is distinct from 'true' and split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and split_part(name,'/',2)=(select auth.uid())::text and private.is_passogram_group_member(split_part(name,'/',1)::uuid));
drop policy "Users can delete their own group media" on storage.objects;
create policy "Registered users can delete their own group media" on storage.objects for delete to authenticated using (bucket_id='passogram-group-media' and (select auth.jwt()->>'is_anonymous') is distinct from 'true' and split_part(name,'/',2)=(select auth.uid())::text and split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and private.is_passogram_group_member(split_part(name,'/',1)::uuid));

drop policy "Users can view their saved sticker media" on storage.objects;
create policy "Registered users can view their saved sticker media" on storage.objects for select to authenticated using (bucket_id='passogram-user-stickers' and (select auth.jwt()->>'is_anonymous') is distinct from 'true' and split_part(name,'/',1)=(select auth.uid())::text);
drop policy "Users can upload their saved sticker media" on storage.objects;
create policy "Registered users can upload their saved sticker media" on storage.objects for insert to authenticated with check (bucket_id='passogram-user-stickers' and (select auth.jwt()->>'is_anonymous') is distinct from 'true' and split_part(name,'/',1)=(select auth.uid())::text);
drop policy "Users can delete their saved sticker media" on storage.objects;
create policy "Registered users can delete their saved sticker media" on storage.objects for delete to authenticated using (bucket_id='passogram-user-stickers' and (select auth.jwt()->>'is_anonymous') is distinct from 'true' and split_part(name,'/',1)=(select auth.uid())::text);
