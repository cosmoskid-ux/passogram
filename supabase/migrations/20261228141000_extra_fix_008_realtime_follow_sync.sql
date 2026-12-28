-- EXTRA FIX 008: publish follow relationship changes so profile badges and counts
-- stay synchronized across active Passogram sessions and devices.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'follows'
     ) then
    alter publication supabase_realtime add table public.follows;
  end if;
end $$;
