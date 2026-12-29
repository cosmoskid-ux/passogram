-- Reveal two ASNO companions only while both members have recently sent
-- messages to each other in the same authenticated Private Chat.
create or replace function public.get_private_chat_asno_meet_up(p_peer_user_id uuid)
returns table (
  user_id uuid,
  color text,
  outfit text,
  display_name text,
  form_stage text,
  eye_color text,
  accessory text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with participants as (
    select ac.user_id, ac.color, ac.outfit, ac.display_name, ac.form_stage,
           coalesce(ws.eye_color, 'violet') as eye_color,
           coalesce(ws.accessory, 'none') as accessory
    from public.asno_companions ac
    left join public.asno_world_state ws on ws.user_id = ac.user_id
    where ac.user_id in (auth.uid(), p_peer_user_id)
      and ac.adoption_status = 'adopted'
      and ac.hibernating = false
  )
  select p.user_id, p.color, p.outfit, p.display_name, p.form_stage, p.eye_color, p.accessory
  from participants p
  where auth.uid() is not null
    and p_peer_user_id is not null
    and p_peer_user_id <> auth.uid()
    and (select count(*) from participants) = 2
    and exists (
      select 1 from public.direct_messages dm
      where dm.sender_id = auth.uid()
        and dm.recipient_id = p_peer_user_id
        and dm.created_at >= now() - interval '90 seconds'
    )
    and exists (
      select 1 from public.direct_messages dm
      where dm.sender_id = p_peer_user_id
        and dm.recipient_id = auth.uid()
        and dm.created_at >= now() - interval '90 seconds'
    )
  order by (p.user_id = auth.uid()) desc;
$$;

revoke all on function public.get_private_chat_asno_meet_up(uuid) from public, anon;
grant execute on function public.get_private_chat_asno_meet_up(uuid) to authenticated;
