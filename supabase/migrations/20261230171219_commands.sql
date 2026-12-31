create function private.notify(dest uuid, source_id uuid, topic text, msg text, pid uuid default null, cid uuid default null) returns void language plpgsql set search_path='' as $$
begin
 if dest is null or source_id=dest or exists(select from public.blocks where (blocker=dest and blocked=source_id) or (blocker=source_id and blocked=dest)) then return;end if;
 if (select (to_jsonb(n)->>topic)::boolean from public.notification_preferences n where user_id=dest) then
 insert into public.notifications(recipient,actor,category,details,post_id,comment_id) values(dest,source_id,topic,msg,pid,cid);end if;
end $$;
create function private.mentions(content text,pid uuid,cid uuid default null) returns void language plpgsql set search_path='' as $$
declare dest uuid;begin
 for dest in select distinct id from public.profiles where username in (select lower(m[1]) from regexp_matches(content,'(?:^|[^[:alnum:]_])@([A-Za-z0-9_]{3,24})\M','g') m) and not banned limit 10 loop
 if not exists(select from public.notifications where recipient=dest and actor=auth.uid() and category='mentions' and post_id=pid and comment_id is not distinct from cid) and
 exists(select from public.posts p join public.profiles a on p.author=a.id where p.id=pid and (not a.is_private or a.id=dest or exists(select from public.follows where follower=dest and following=a.id))) then
 perform private.notify(dest,auth.uid(),'mentions',case when cid is null then 'mentioned you in a post.' else 'mentioned you in a comment.' end,pid,cid);end if;
 end loop;
end $$;
create function private.valid_media(key text, use_for text) returns boolean language sql stable set search_path='' as $$
 select exists(select from private.media m join storage.objects o on o.bucket_id='cloudder' and o.name=m.path where m.path=key and m.owner_id=auth.uid() and purpose=use_for)
$$;
create function private.perform_action(kind text,payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); target uuid:=(payload->>'id')::uuid; content text:=trim(coalesce(payload->>'body','')); item public.posts; cid uuid;
 cfg private.moderation; adm boolean:=private.has_role('admin'); mod boolean:=private.has_role('moderator');
 flag boolean:=(payload->>'enabled')::boolean; label text:=payload->>'name'; key text:=payload->>'path';
 paths text[]:=array(select jsonb_array_elements_text(coalesce(payload->'images','[]'))); limit_count int;
 topic text; tag_list text[]; subject text:=payload->>'type'; owner_uid uuid; warning text; pref jsonb;
begin
 if not private.allowed() then raise exception 'Access denied. Please check your session.';end if;
 -- Serialize account actions so concurrent requests cannot defeat per-user limits.
 perform 1 from public.profiles where id=me for update;
 select * into cfg from private.moderation;
 if kind in ('follow','unfollow','approve','decline','block','unblock','reaction','post','edit','comment','report','upload','profile') then
 limit_count:=case kind when 'post' then cfg.posts_hour when 'comment' then cfg.comments_hour when 'report' then 15 when 'follow' then 40 when 'upload' then 60 else 180 end;
 if (select count(*) from private.activity a where user_id=me and a.kind=perform_action.kind and created_at>now()-interval '1 hour')>=limit_count
 or (select count(*) from private.activity where user_id=me and created_at>now()-interval '1 minute')>=40 then warning:='Too many attempts. Please try again later.';end if;
 if kind='profile' then content:=concat_ws(' ',payload->>'display_name',payload->>'bio');end if;
 if kind in ('post','edit','comment','profile') then
 if content ~* '(javascript|data|vbscript|file):|([[:alnum:]])\2{12,}|(https?://[^[:space:]]+[[:space:]]*){5}' or exists(select 1 from unnest(cfg.blocked_domains) d where d<>'' and position(lower(d) in lower(content))>0) or (select count(*) from regexp_matches(content,'https?://','gi'))>6 then warning:='This text contains a blocked link or looks like spam.';end if;
 if kind in ('post','edit') and content<>'' and exists(select from public.posts where author=me and (perform_action.kind='post' or id<>target) and created_at>now()-interval '1 day' and lower(regexp_replace(body,'\s+','','g'))=lower(regexp_replace(content,'\s+','','g'))) or
 kind='comment' and exists(select from public.comments where author=me and created_at>now()-interval '1 hour' and lower(regexp_replace(body,'\s+','','g'))=lower(regexp_replace(content,'\s+','','g'))) then warning:='You already shared this recently.';end if;
 end if;
 if warning is null or (select count(*) from private.activity where user_id=me and suspicious and created_at>now()-interval '1 minute')<8 then insert into private.activity(user_id,kind,suspicious) values(me,kind,warning is not null);end if;
 if random()<0.02 then delete from private.activity where created_at<now()-interval '48 hours';end if;
 if warning is not null then return jsonb_build_object('error',warning);end if;
 end if;
 if kind='upload' then
 if subject not in ('post','avatar','badge') or (subject='badge' and not adm) then raise exception 'Invalid upload.';end if;
 return jsonb_build_object('max_mb',cfg.max_mb);
 elsif kind='profile' then
 if key is not null and not private.valid_media(key,'avatar') then raise exception 'Invalid profile image.';end if;
 update public.profiles set username=lower(trim(payload->>'username')),display_name=trim(payload->>'display_name'),bio=trim(coalesce(payload->>'bio','')),avatar=key,updated_at=now() where id=me;
 elsif kind='privacy' then
 update public.profiles set is_private=flag,updated_at=now() where id=me;
 if not flag then
 insert into public.follows(follower,following) select requester,me from public.follow_requests where recipient=me on conflict do nothing;
 delete from public.follow_requests where recipient=me;end if;
 elsif kind='preferences' then
 pref:=payload->'preferences';update public.notification_preferences set likes=(pref->>'likes')::boolean,reactions=(pref->>'reactions')::boolean,comments=(pref->>'comments')::boolean,followers=(pref->>'followers')::boolean,mentions=(pref->>'mentions')::boolean,account=(pref->>'account')::boolean where user_id=me;
 elsif kind='seen' then update public.notifications set seen=true where recipient=me and not seen;
 elsif kind='unblock' then delete from public.blocks where blocker=me and blocked=target;
 elsif kind in ('follow','unfollow','approve','decline','block') then
 perform 1 from public.profiles where id=target for update;
 if not private.visible(target) or target=me then raise exception 'Profile unavailable.';end if;
 if kind='follow' then
 if not exists(select from public.follows where follower=me and following=target) then
 if (select is_private from public.profiles where id=target) then
 insert into public.follow_requests(requester,recipient) values(me,target) on conflict do nothing;
 if found then perform private.notify(target,me,'followers','requested to follow you.');end if;
 else insert into public.follows(follower,following) values(me,target) on conflict do nothing;
 if found then perform private.notify(target,me,'followers','started following you.');end if;end if;end if;
 elsif kind='unfollow' then delete from public.follows where follower=me and following=target;delete from public.follow_requests where requester=me and recipient=target;
 elsif kind in ('approve','decline') then
 delete from public.follow_requests where requester=target and recipient=me;
 if found and kind='approve' then insert into public.follows(follower,following) values(target,me) on conflict do nothing;perform private.notify(target,me,'followers','accepted your follow request.');end if;
 else insert into public.blocks(blocker,blocked) values(me,target) on conflict do nothing;
 delete from public.follows where (follower=target and following=me) or (following=target and follower=me);
 delete from public.follow_requests where (recipient=me and requester=target) or (recipient=target and requester=me);end if;
 elsif kind in ('post','edit') then
 if content='' and cardinality(paths)=0 or cardinality(paths)>4 or cardinality(paths)<>(select count(distinct x) from unnest(paths) x) then raise exception 'Write something or add up to four different images.';end if;
 if exists(select from unnest(paths) x where not private.valid_media(x,'post')) then raise exception 'Invalid image.';end if;
 tag_list:=array(select distinct lower(m[1]) from regexp_matches(content,'#([[:alnum:]_]{1,64})','g') m);
 if cardinality(tag_list)>20 then raise exception 'Use up to 20 hashtags.';end if;
 if kind='post' then
 insert into public.posts(author,body,category,comments_mode,tags) values(me,content,payload->>'category',payload->>'comments_mode',tag_list) returning id into target;
 else update public.posts set body=content,category=payload->>'category',comments_mode=payload->>'comments_mode',tags=tag_list,edited_at=now() where id=target and author=me;
 if not found then raise exception 'Post unavailable.';end if;
 delete from public.post_images where post_id=target;end if;
 insert into public.post_images(post_id,path,position) select target,x,n from unnest(paths) with ordinality as v(x,n);
 perform private.mentions(content,target);return jsonb_build_object('id',target);
 elsif kind='delete_post' then delete from public.posts where id=target and (author=me or adm);if not found then raise exception 'Post unavailable.';end if;
 elsif kind in ('reaction','comment') then
 select * into item from public.posts where id=target and private.can_read(author) for share;
 if not found then raise exception 'Post unavailable.';end if;
 if kind='comment' then
 if item.author<>me and (item.comments_mode='off' or (item.comments_mode='followers' and not exists(select from public.follows where follower=me and following=item.author))) then raise exception 'Comments are restricted.';end if;
 insert into public.comments(post_id,author,body) values(target,me,content) returning id into cid;
 perform private.notify(item.author,me,'comments','commented on your post.',target,cid);perform private.mentions(content,target,cid);
 else
 if label is null then delete from public.reactions where post_id=target and user_id=me;
 else insert into public.reactions(post_id,user_id,kind) values(target,me,label) on conflict(post_id,user_id) do update set kind=excluded.kind;
 if label<>'dislike' and not exists(select from public.notifications where actor=me and post_id=target and category in ('likes','reactions') and created_at>now()-interval '1 day') then
 perform private.notify(item.author,me,case when label='like' then 'likes' else 'reactions' end,case when label='like' then 'liked your post.' else 'reacted to your post.' end,target);end if;end if;end if;
 elsif kind='delete_comment' then
 delete from public.comments c where c.id=target and (c.author=me or adm or exists(select from public.posts p where p.id=c.post_id and p.author=me));if not found then raise exception 'Comment unavailable.';end if;
 elsif kind='report' then
 if subject in ('user','profile') and private.visible(target) then owner_uid:=target;
 elsif subject='post' then select author into owner_uid from public.posts where id=target and private.can_read(author);
 elsif subject='comment' then select author into owner_uid from public.comments where id=target and private.visible(author) and private.post_visible(post_id);end if;
 if owner_uid is null or owner_uid=me then raise exception 'Cannot report this item.';end if;
 insert into public.reports(reporter,target_type,target_id,reason,details) values(me,subject,target,payload->>'reason',coalesce(payload->>'details','')) on conflict do nothing;
 elsif kind='review' and (adm or mod) then
 update public.reports set status=payload->>'status',reviewed_by=me,reviewed_at=now() where id=target and payload->>'status' in ('resolved','dismissed') and status='open';if not found then raise exception 'This report is no longer open.';end if;
 elsif not adm then raise exception 'Administrator permission required.';
 elsif kind='ban' then
 if target=me or exists(select from public.user_roles where user_id=target and role='admin') then raise exception 'An administrator cannot be banned.';end if;
 update public.profiles set banned=flag where id=target;
 perform private.notify(target,null,'account',case when flag then 'Your account was suspended.' else 'Your suspension has been lifted.' end);
 elsif kind='role' then
 if target=me or exists(select from public.profiles where id=target and banned) then raise exception 'Cannot change this role.';end if;
 if flag then insert into public.user_roles(user_id,role) values(target,label) on conflict do nothing;else delete from public.user_roles where user_id=target and role=label;end if;
 perform private.notify(target,null,'account','Your '||label||' role was '||case when flag then 'granted.' else 'revoked.' end);
 elsif kind='award' then
 if not exists(select from public.badges where name=label and managed) then raise exception 'This badge is assigned automatically.';end if;
 if flag then insert into public.user_badges(user_id,badge) values(target,label) on conflict do nothing;else delete from public.user_badges where user_id=target and badge=label;end if;
 perform private.notify(target,null,'account','Your '||label||' badge was '||case when flag then 'awarded.' else 'revoked.' end);
 elsif kind='badge' then
 if key is not null and not private.valid_media(key,'badge') and not exists(select from public.badges where name=label and icon=key) then raise exception 'Invalid badge image.';end if;
 update public.badges set description=trim(payload->>'description'),icon=key,updated_at=now() where name=label;
 elsif kind='maintenance' then
 update public.maintenance_settings set enabled=flag,starts_at=nullif(payload->>'starts_at','')::timestamptz,ends_at=nullif(payload->>'ends_at','')::timestamptz,announcement=trim(coalesce(payload->>'announcement','')),updated_at=now();
 elsif kind='settings' then
 update private.moderation set posts_hour=(payload->>'posts_hour')::int,comments_hour=(payload->>'comments_hour')::int,max_mb=(payload->>'max_mb')::int,blocked_domains=array(select lower(trim(d)) from jsonb_array_elements_text(payload->'blocked_domains') d where trim(d)<>'');
 else raise exception 'Unknown action.';end if;
 return jsonb_build_object('ok',true);
end $$;
create function public.perform_action(kind text,payload jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$select private.perform_action(kind,payload)$$;
revoke execute on function private.notify(uuid,uuid,text,text,uuid,uuid), private.mentions(text,uuid,uuid),private.valid_media(text,text), private.perform_action(text,jsonb),public.perform_action(text,jsonb) from public,anon,authenticated;
grant execute on function private.perform_action(text,jsonb),public.perform_action(text,jsonb) to authenticated;
