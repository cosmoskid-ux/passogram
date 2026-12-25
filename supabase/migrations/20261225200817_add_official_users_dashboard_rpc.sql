create or replace function public.passogram_official_users_dashboard()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_total integer; v_accounts jsonb;
begin
  if (select auth.uid()) is distinct from '02ed6195-94bc-4251-b87e-1fefa6639166'::uuid then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select count(*)::integer into v_total
  from auth.users as u
  where u.is_anonymous is false and nullif(btrim(u.email), '') is not null;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',u.id,'email',u.email,'created_at',u.created_at,
    'username',p.username,'full_name',p.full_name,'avatar_url',p.avatar_url
  ) order by u.created_at asc),'[]'::jsonb) into v_accounts
  from auth.users as u left join public.profiles as p on p.id=u.id
  where u.is_anonymous is false and nullif(btrim(u.email), '') is not null;
  return jsonb_build_object('total',v_total,'accounts',v_accounts);
end;
$function$;
revoke all on function public.passogram_official_users_dashboard() from public, anon;
grant execute on function public.passogram_official_users_dashboard() to authenticated;
