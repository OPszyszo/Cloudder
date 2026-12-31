alter table private.activity add column id bigint generated always as identity primary key;
grant usage on schema private to service_role;
grant select,insert,delete on private.media to service_role;
grant select on public.badges,public.post_images,public.profiles to service_role;
create function public.record_media(owner_id uuid,path text,purpose text) returns void language sql security invoker set search_path='' as $$
 insert into private.media(owner_id,path,purpose) values($1,$2,$3)
$$;
create function public.pending_removal(account_id uuid, remove_account boolean) returns setof text language sql stable security invoker set search_path='' as $$
 select m.path from private.media m where m.owner_id=account_id and not exists(select from public.badges where icon=m.path) and
 (remove_account or (m.created_at<now()-interval '1 hour' and not exists(select from public.post_images where path=m.path) and not exists(select from public.profiles where avatar=m.path))) limit 100
$$;
create function public.discard_media(paths text[]) returns void language sql security invoker set search_path='' as $$delete from private.media where path=any(paths)$$;
revoke execute on function public.record_media(uuid,text,text), public.pending_removal(uuid,boolean),public.discard_media(text[]) from public,anon,authenticated;
grant execute on function public.record_media(uuid,text,text), public.pending_removal(uuid,boolean),public.discard_media(text[]) to service_role;
-- Deny direct access to internal records. The read API builds only permitted representations.
do $$ declare t text;begin
 foreach t in array array['private.media','private.activity','private.registrations','private.moderation','public.profiles','public.follows','public.user_badges','public.notifications','public.roles','public.user_roles','public.maintenance_settings','public.reports'] loop
 execute format('create policy api_only on %s for all to anon, authenticated using (false) with check (false)',t);end loop;end $$;
create index profile_media on public.profiles(avatar) where avatar is not null;
