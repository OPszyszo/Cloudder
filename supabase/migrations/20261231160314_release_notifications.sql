-- One shared GitHub cache; per-recipient release IDs prevent duplicate notices.
create table private.github_release (
 singleton boolean primary key default true check(singleton),
 checked_at timestamptz, release jsonb check(octet_length(release::text)<4096)
);
insert into private.github_release(singleton) values(true);
alter table private.github_release enable row level security;
revoke all on private.github_release from public,anon,authenticated;
alter table public.notifications add column release_id bigint, add column release_url text;
create unique index notification_release on public.notifications(recipient,release_id) where release_id is not null;

create function public.claim_release_check() returns boolean language plpgsql security definer set search_path='' as $$
begin
 update private.github_release set checked_at=now() where singleton and (checked_at is null or checked_at<now()-interval '15 minutes');
 return found;
end $$;
create function public.cache_github_release(item jsonb) returns void language plpgsql security definer set search_path='' as $$
begin
 if item is not null and (item->>'version' !~ '^[0-9]{1,6}[.][0-9]{1,6}[.][0-9]{1,6}$'
  or item->>'url' !~ '^https://github[.]com/OPszyszo/Cloudder/releases/tag/[^[:space:]]+$'
  or (item->>'id')::bigint<=0 or length(item->>'name')>160) then raise exception 'Invalid release.';end if;
 update private.github_release set release=item where singleton;
end $$;
create function public.notify_github_release(recipient_id uuid, installed_version text, app_platform text) returns jsonb language plpgsql security definer set search_path='' as $$
declare item jsonb; notice uuid;begin
 if app_platform not in ('windows','android') or installed_version !~ '^[0-9]{1,6}[.][0-9]{1,6}[.][0-9]{1,6}$' then raise exception 'Invalid app version.';end if;
 select release into item from private.github_release where singleton;
 if item is null or string_to_array(item->>'version','.')::int[]<=string_to_array(installed_version,'.')::int[] then return null;end if;
 if not exists(select from public.profiles p join public.notification_preferences n on n.user_id=p.id where p.id=recipient_id and not p.deleting and not private.ban_active(p.banned,p.ban_until) and n.enabled and n.account) then return null;end if;
 insert into public.notifications(recipient,category,details,release_id,release_url)
 values(recipient_id,'account','Cloudder '||(item->>'version')||' is available. Open the GitHub release to download the update.',(item->>'id')::bigint,item->>'url')
 on conflict(recipient,release_id) where release_id is not null do nothing returning id into notice;
 return jsonb_build_object('id',notice,'version',item->>'version','url',item->>'url');
end $$;
revoke execute on function public.claim_release_check(),public.cache_github_release(jsonb),public.notify_github_release(uuid,text,text) from public,anon,authenticated;
grant execute on function public.claim_release_check(),public.cache_github_release(jsonb),public.notify_github_release(uuid,text,text) to service_role;

-- A valid, recently issued JWT may outlive the deleted Auth row. Only its own
-- account state is exposed; all other reads retain the live-session guard.
do $$ declare definition text;begin
 definition:=pg_get_functiondef('private.read_data(text,jsonb)'::regprocedure);
 execute replace(definition,'private.read_data(','private.read_data_social(');
end $$;
create or replace function private.read_data(section text,filters jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if section='session' and auth.uid() is not null and (not exists(select from auth.users where id=auth.uid()) or exists(select from public.profiles where id=auth.uid() and deleting)) then
  return jsonb_build_object('id',auth.uid(),'deleted',true);
 end if;
 return private.read_data_social(section,filters);
end $$;
revoke execute on function private.read_data_social(text,jsonb) from public,anon,authenticated;
