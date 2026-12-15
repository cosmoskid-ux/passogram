create or replace function public.enqueue_spotlight_video_processing()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if lower(coalesce(new.media_type, '')) like 'video/%' then
    update public.spotlights set processing_status = 'processing' where id = new.id;
    insert into public.spotlight_processing_jobs (spotlight_id, owner_id, source_path)
    values (new.id, new.owner_id, new.media_path)
    on conflict (spotlight_id) do nothing;
  else
    update public.spotlights set processing_status = 'ready' where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists enqueue_spotlight_video_processing on public.spotlights;
create trigger enqueue_spotlight_video_processing
  after insert on public.spotlights
  for each row execute function public.enqueue_spotlight_video_processing();
