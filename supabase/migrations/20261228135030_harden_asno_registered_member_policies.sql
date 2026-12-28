drop policy if exists "Users can read their own ASNO" on public.asno_companions;
create policy "Users can read their own ASNO"
  on public.asno_companions for select to authenticated
  using (
    (select auth.uid()) = user_id
    and coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
  );

drop policy if exists "Users can create their own ASNO choice" on public.asno_companions;
create policy "Users can create their own ASNO choice"
  on public.asno_companions for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
  );

drop policy if exists "Users can update their own ASNO" on public.asno_companions;
create policy "Users can update their own ASNO"
  on public.asno_companions for update to authenticated
  using (
    (select auth.uid()) = user_id
    and coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
  )
  with check (
    (select auth.uid()) = user_id
    and coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
  );
