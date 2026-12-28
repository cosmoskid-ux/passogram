alter table public.asno_companions
  add column if not exists display_name text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'asno_companions_display_name_length'
      and conrelid = 'public.asno_companions'::regclass
  ) then
    alter table public.asno_companions
      add constraint asno_companions_display_name_length
      check (display_name is null or char_length(btrim(display_name)) between 1 and 20);
  end if;
end
$$;
