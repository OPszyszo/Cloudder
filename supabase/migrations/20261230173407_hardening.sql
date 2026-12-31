-- Check visibility on every download, even after a privacy change. Listing and
-- issuing shareable Storage URLs are intentionally disallowed for app clients.
alter policy cloudder_download on storage.objects using (
  bucket_id='cloudder' and (select storage.allow_only_operation('storage.object.get_authenticated'))
  and (select private.allowed()) and private.media_visible(name)
);

-- Compare normalized image files for recent repeat uploads to posts, per author.
alter table private.media add column checksum text;
create index media_recent on private.media(owner_id,checksum,created_at) where purpose='post';
drop function public.record_media(uuid,text,text);
create function public.record_media(owner_id uuid,path text,purpose text,checksum text) returns void language plpgsql security invoker set search_path='' as $$
begin
 if $3='post' then
   perform pg_advisory_xact_lock(hashtextextended($1::text||$4,0));
   if exists (select 1 from private.media m join public.post_images i on i.path=m.path where m.owner_id=$1 and m.checksum=$4 and m.purpose='post' and m.created_at > now()-interval '24 hours') then
     raise exception 'Duplicate image.';
   end if;
 end if;
 insert into private.media(owner_id,path,purpose,checksum) values($1,$2,$3,$4);
end $$;
revoke execute on function public.record_media(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.record_media(uuid,text,text,text) to service_role;
-- Restrict rate of repeated notifications from following, unfollowing and mentioning.
create function private.deduplicate_notice() returns trigger language plpgsql set search_path='' as $$
begin
 if new.category='followers' and exists(select from public.notifications n where n.recipient=new.recipient and n.actor=new.actor and n.details=new.details and n.created_at>now()-interval '1 day') then return null; end if;
 return new;
end $$;
revoke execute on function private.deduplicate_notice() from public,anon,authenticated;
create trigger reduce_duplicates before insert on public.notifications for each row execute function private.deduplicate_notice();
