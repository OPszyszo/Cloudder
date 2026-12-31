-- Keep handles reserved while a ban is active. All access checks use database time,
-- so access is restored at the end even if no administrator is online.
alter table public.profiles
  add column ban_until timestamptz,
  add column ban_reason text check (char_length(ban_reason) between 1 and 500);

create table private.moderation_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  issued_by uuid references public.profiles on delete set null,
  action text not null check (action in ('warn','ban','unban')),
  reason text check (action='unban' or (reason is not null and char_length(reason) between 1 and 500)),
  created_at timestamptz not null default now(),
  ends_at timestamptz check (ends_at is null or ends_at > created_at)
);
create index events_user_date on private.moderation_events(user_id,created_at desc,id);
create index events_issuer on private.moderation_events(issued_by);
alter table private.moderation_events enable row level security;
revoke all on private.moderation_events from public,anon,authenticated;
create policy api_only on private.moderation_events for all to anon,authenticated using(false) with check(false);

create function private.ban_active(flag boolean, ends_at timestamptz) returns boolean
language sql stable set search_path='' as $$
  select flag and (ends_at is null or ends_at > now())
$$;

insert into public.badges(name,description,managed) values
  ('Birthday','Celebrating each year on Cloudder, up to five years.',false);

-- Resolve full UTC anniversaries, including the February 28 anniversary of leap days.
create function private.birthday_level(joined timestamptz, as_of timestamptz) returns int
language sql immutable strict set search_path='' as $$
  select max(y) from generate_series(1,5) y
  where (joined at time zone 'UTC') + make_interval(years=>y) <= (as_of at time zone 'UTC')
$$;
create view private.effective_badges with (security_invoker=true) as
  select user_id,badge,null::integer as level from public.user_badges where badge<>'Birthday'
  union all
  select id,'Birthday',private.birthday_level(created_at,now()) from public.profiles
  where private.birthday_level(created_at,now()) is not null;
revoke all on private.effective_badges from public,anon,authenticated;
revoke execute on function private.ban_active(boolean,timestamptz),private.birthday_level(timestamptz,timestamptz) from public,anon,authenticated;

create or replace function private.person(u uuid) returns jsonb language sql stable set search_path='' as $$
 select case when private.ban_active(p.banned,p.ban_until) then
    jsonb_build_object('id',p.id,'username','user#'||p.id,'display_name','user#'||p.id,
      'banned',true,'can_read',false,'avatar',null,'badges','[]'::jsonb)
 else jsonb_build_object('id',p.id,'username',username,'display_name',display_name,'avatar',avatar,'is_private',is_private,
 'badges',coalesce((select jsonb_agg(to_jsonb(b)||jsonb_strip_nulls(jsonb_build_object('level',ub.level))
                         order by (b.name='Verified') desc,b.name)
   from private.effective_badges ub join public.badges b on b.name=ub.badge where ub.user_id=u),'[]'),
 'following',exists(select 1 from public.follows where follower=auth.uid() and following=u),
 'requested',exists(select 1 from public.follow_requests where requester=auth.uid() and recipient=u)) end
 from public.profiles p where p.id=u
$$;

create or replace function private.allowed() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and not private.ban_active(banned,ban_until))
 and exists(select 1 from auth.sessions where id=(auth.jwt()->>'session_id')::uuid and user_id=auth.uid())
 and (private.has_role('admin') or not (private.status_info()->>'active')::boolean)
$$;
create or replace function private.visible(u uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=u and not private.ban_active(banned,ban_until)) and not exists(select 1 from public.blocks where (blocker=auth.uid() and blocked=u) or (blocker=u and blocked=auth.uid()))
$$;

create or replace function private.mentions(content text,pid uuid,cid uuid default null) returns void language plpgsql set search_path='' as $$
declare dest uuid;begin
 for dest in select distinct id from public.profiles where username in (select lower(m[1]) from regexp_matches(content,'(?:^|[^[:alnum:]_])@([A-Za-z0-9_]{3,24})\M','g') m) and not private.ban_active(banned,ban_until) limit 10 loop
 if not exists(select from public.notifications where recipient=dest and actor=auth.uid() and category='mentions' and post_id=pid and comment_id is not distinct from cid) and
 exists(select from public.posts p join public.profiles a on p.author=a.id where p.id=pid and (not a.is_private or a.id=dest or exists(select from public.follows where follower=dest and following=a.id))) then
 perform private.notify(dest,auth.uid(),'mentions',case when cid is null then 'mentioned you in a post.' else 'mentioned you in a comment.' end,pid,cid);end if;
 end loop;
end $$;

create or replace function private.read_data(section text,filters jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid(); uid uuid; pid uuid:=(filters->>'post')::uuid; first_row int;
 q text:=left(trim(coalesce(filters->>'q','')),120); result jsonb; adm boolean:=private.has_role('admin'); mod boolean:=private.has_role('moderator');
begin
 -- The app may show a suspension notice to the account holder only. The ordinary
 -- 'me' endpoint used by the Edge Function still rejects all restricted accounts.
 if section='session' and exists(select from auth.sessions where id=(auth.jwt()->>'session_id')::uuid and user_id=me)
    and not (private.status_info()->>'active')::boolean then
   select private.person(me)||jsonb_build_object('ban_until',ban_until,'ban_reason',ban_reason)
   into result from public.profiles where id=me and private.ban_active(banned,ban_until);
   if found then return result;end if;
 end if;
 if not private.allowed() then raise exception 'Your session has expired, access is restricted or maintenance is in progress.'; end if;
 first_row:=coalesce((filters->>'page')::int,0);first_row:=greatest(0,least(first_row,100000))*12;
 if section in ('session','me') then
 return private.person(me)||jsonb_build_object('admin',adm,'moderator',mod,'max_mb',(select max_mb from private.moderation),
 'unread',exists(select 1 from public.notifications where recipient=me and not seen and (actor is null or private.visible(actor)) and (post_id is null or private.post_visible(post_id))) or exists(select 1 from public.follow_requests where recipient=me and private.visible(requester)));
 elsif section='profile' then
 if lower(filters->>'username') ~ '^user#[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
   select id into uid from public.profiles where id=substr(filters->>'username',6)::uuid and private.ban_active(banned,ban_until);
 else
   select id into uid from public.profiles where username=lower(filters->>'username');
 end if;
 if uid is null or exists(select from public.blocks where (blocker=uid and blocked=me) or (blocker=me and blocked=uid)) then return null;end if;
 if exists(select from public.profiles where id=uid and private.ban_active(banned,ban_until)) then return private.person(uid);end if;
 return (select private.person(uid)||jsonb_build_object('can_read',private.can_read(uid),'bio',case when private.can_read(uid) then bio else '' end,'created_at',created_at,
 'followers_count',(select count(*) from public.follows where following=uid and private.visible(follower)),
 'following_count',(select count(*) from public.follows where follower=uid and private.visible(following))) from public.profiles where id=uid);
 elsif section='preferences' then return (select to_jsonb(p)-'user_id' from public.notification_preferences p where user_id=me);
 elsif section='post' then return (select private.post_data(p) from public.posts p where id=pid and private.can_read(p.author));
 elsif section in ('following','discover','profile_posts','search') then
 select jsonb_agg(private.post_data(t.p)) into result from (
  select p from public.posts p join public.profiles a on a.id=p.author
  where private.can_read(a.id) and (case section
   when 'following' then exists(select 1 from public.follows f where f.follower=me and f.following=p.author)
   when 'discover' then not a.is_private when 'profile_posts' then a.username=filters->>'username' else true end)
  and (coalesce(filters->>'category','')='' or p.category=filters->>'category')
  and (coalesce(filters->>'format','')='' or ((filters->>'format'='images')=exists(select 1 from public.post_images where post_id=p.id)))
  and (q='' or case when left(q,1)='#' then p.tags @> array[lower(substr(q,2))] else position(lower(q) in lower(p.body))>0 end)
  order by case when filters->>'order'='popular' then
   (select count(*) from public.reactions where post_id=p.id and kind<>'dislike' and private.visible(user_id))+
   (select count(*) from public.comments where post_id=p.id and private.visible(author)) end desc,p.created_at desc,p.id
  limit 13 offset first_row) t;
 elsif section='comments' then
 select jsonb_agg(to_jsonb(c)||jsonb_build_object('user',private.person(c.author))) into result from
 (select * from public.comments where post_id=pid and private.post_visible(pid) and private.visible(author) order by created_at desc,id limit 13 offset first_row)c;
 elsif section='people' then
 select jsonb_agg(private.person(u.id)) into result from (select id from public.profiles where private.visible(id) and
 (not coalesce((filters->>'discover')::boolean,false) or (not is_private and id<>me)) and
 position(lower(ltrim(q,'@')) in lower(username||' '||display_name))>0 order by created_at desc,id limit 13 offset first_row)u;
 elsif section='hashtags' then
 select jsonb_agg(t) into result from (select tag,count(*) as posts from public.posts p join public.profiles a on p.author=a.id cross join lateral unnest(p.tags) tag
 where private.can_read(a.id) and (not coalesce((filters->>'discover')::boolean,false) or not a.is_private)
 and position(lower(ltrim(q,'#')) in tag)>0 group by tag order by count(*) desc,tag limit 13 offset first_row)t;
 elsif section='notifications' then
 select jsonb_agg(to_jsonb(n)||jsonb_build_object('user',private.person(n.actor))) into result from
 (select * from public.notifications where recipient=me and (actor is null or private.visible(actor)) and (post_id is null or private.post_visible(post_id)) order by created_at desc,id limit 13 offset first_row)n;
 elsif section='requests' then
 select jsonb_agg(private.person(requester)) into result from (select requester from public.follow_requests where recipient=me and private.visible(requester) order by created_at,requester limit 13 offset first_row)t;
 elsif section='blocked' then
 select jsonb_agg(t) into result from (select p.id,case when private.ban_active(p.banned,p.ban_until) then 'user#'||p.id else p.username end as username from public.blocks b join public.profiles p on p.id=b.blocked where blocker=me order by b.created_at desc limit 13 offset first_row)t;
 elsif section='admin_reports' and (adm or mod) then
 select jsonb_agg(to_jsonb(r)||jsonb_build_object('target',case r.target_type
 when 'comment' then (select to_jsonb(c)||jsonb_build_object('user',private.person(author)) from public.comments c where id=r.target_id)
 when 'post' then (select private.post_data(p) from public.posts p where id=r.target_id)
 else (select private.person(id)||jsonb_build_object('bio',case when not private.ban_active(banned,ban_until) then bio end,'banned',private.ban_active(banned,ban_until)) from public.profiles where id=r.target_id) end)) into result from
 (select * from public.reports where status=coalesce(filters->>'status','open') order by created_at desc,id limit 13 offset first_row) r;
 elsif not adm then raise exception 'Administrator permission required.';
 elsif section='admin_dashboard' then return jsonb_build_object('Users',(select count(*) from public.profiles),'Posts',(select count(*) from public.posts),'Comments',(select count(*) from public.comments),'Open reports',(select count(*) from public.reports where status='open'),'Banned users',(select count(*) from public.profiles where private.ban_active(banned,ban_until)),'Flagged attempts in 24h',(select count(*) from private.activity where suspicious and created_at>now()-interval '1 day'));
 elsif section='admin_maintenance' then return (select to_jsonb(m) || private.status_info()||jsonb_build_object('announcement',m.announcement) from public.maintenance_settings m);
 elsif section='admin_settings' then return (select to_jsonb(m)-'singleton' from private.moderation m);
 elsif section='admin_badges' then return (select jsonb_agg(to_jsonb(b)||jsonb_build_object('recipients',(select count(*) from private.effective_badges where badge=b.name)) order by b.name) from public.badges b);
 elsif section='admin_history' then
 select jsonb_agg(t) into result from (
   select id,action,reason,created_at,ends_at from private.moderation_events
   where user_id=(filters->>'user')::uuid order by created_at desc,id limit 13 offset first_row
 ) t;
 elsif section='admin_users' then
 select jsonb_agg(private.person(a.id)||jsonb_build_object('banned',private.ban_active(a.banned,a.ban_until),
   'ban_until',case when private.ban_active(a.banned,a.ban_until) then a.ban_until end,
   'warnings',(select count(*) from private.moderation_events e where e.user_id=a.id and e.action='warn'),
   'roles',coalesce((select jsonb_agg(role) from public.user_roles where user_id=a.id),'[]'),'flags',(select count(*) from private.activity where user_id=a.id and suspicious and created_at>now()-interval '1 day'))) into result from
 (select * from public.profiles p where (position(lower(ltrim(q,'@')) in lower(username||' '||display_name))>0 or p.id::text=q or lower(ltrim(q,'@'))='user#'||p.id) and
 (coalesce(filters->>'badge','')='' or exists(select 1 from private.effective_badges where user_id=p.id and badge=filters->>'badge')) order by created_at desc,id limit 13 offset first_row)a;
 elsif section='admin_posts' then select jsonb_agg(private.post_data(a.p)) into result from (select p from public.posts p join public.profiles u on u.id=p.author where position(lower(q) in lower(p.body||' @'||u.username))>0 or p.id::text=q order by p.created_at desc,p.id limit 13 offset first_row)a;
 elsif section='admin_comments' then select jsonb_agg(to_jsonb(c)||jsonb_build_object('user',private.person(c.author))) into result from (select c.* from public.comments c join public.profiles u on u.id=c.author where position(lower(q) in lower(c.body||' @'||u.username))>0 or c.id::text=q order by c.created_at desc,c.id limit 13 offset first_row)c;
 else raise exception 'Unknown section.';end if;
 return coalesce(result,'[]'::jsonb);
end $$;
create or replace function private.perform_action(kind text,payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); target uuid:=(payload->>'id')::uuid; content text:=trim(coalesce(payload->>'body','')); item public.posts; cid uuid;
 cfg private.moderation; adm boolean:=private.has_role('admin'); mod boolean:=private.has_role('moderator');
 flag boolean:=(payload->>'enabled')::boolean; label text:=payload->>'name'; key text:=payload->>'path';
 paths text[]:=array(select jsonb_array_elements_text(coalesce(payload->'images','[]'))); limit_count int;
 topic text; tag_list text[]; subject text:=payload->>'type'; owner_uid uuid; warning text; pref jsonb;
 suspended boolean; explanation text; expires timestamptz; notice text;
begin
 if not private.allowed() then raise exception 'Access denied. Please check your session.';end if;
 -- Serialize account actions so concurrent requests cannot defeat per-user limits.
 perform 1 from public.profiles where id=me and not private.ban_active(banned,ban_until) for update;
 if not found then raise exception 'Access denied.';end if;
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
 elsif kind in ('ban','warn') then
   select private.ban_active(p.banned,p.ban_until) into suspended from public.profiles p where p.id=target for update;
   if not found or target=me or exists(select from public.user_roles where user_id=target and role='admin') then
     raise exception 'This account cannot be moderated.';
   end if;
   if kind='ban' and (flag is null or suspended=flag) then raise exception 'Account status changed. Refresh and try again.';end if;
   if kind='warn' or flag then
     explanation:=regexp_replace(coalesce(payload->>'reason',''),'^\s+|\s+$','','g');
     if char_length(explanation) not between 1 and 500 then raise exception 'Enter a reason of 1 to 500 characters.';end if;
   end if;
   if kind='warn' then
     if suspended then raise exception 'Lift this ban before sending a warning.';end if;
     notice:='Account warning. '||explanation;
   elsif flag then
     if payload->>'duration' in ('1','24','168','720') then
       expires:=now()+make_interval(hours=>(payload->>'duration')::int);
     elsif payload->>'duration'='custom' then
       expires:=(payload->>'until')::timestamptz;
       if expires is null or not isfinite(expires) or expires<=now() then raise exception 'Choose an end time in the future.';end if;
     elsif (payload->>'duration') is distinct from 'permanent' then
       raise exception 'Choose a ban duration.';
     end if;
     update public.profiles set banned=true,ban_until=expires,ban_reason=explanation,updated_at=now() where id=target;
     notice:='Account suspended '||case when expires is null then 'indefinitely' else 'until '||to_char(expires at time zone 'UTC','DD Mon YYYY HH24:MI')||' UTC' end||'. '||explanation;
   else
     update public.profiles set banned=false,ban_until=null,ban_reason=null,updated_at=now() where id=target;
     notice:='Your suspension has been lifted.';
   end if;
   insert into private.moderation_events(user_id,issued_by,action,reason,ends_at)
      values(target,me,case when kind='ban' and not flag then 'unban' else kind end,explanation,expires);
   -- Mandatory account safety notices remain available after the ban ends.
   insert into public.notifications(recipient,category,details) values(target,'account',notice);
 elsif kind='role' then
 perform 1 from public.profiles where id=target for update;
 if target=me or exists(select from public.profiles where id=target and private.ban_active(banned,ban_until)) then raise exception 'Cannot change this role.';end if;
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
 update public.maintenance_settings set enabled=flag,starts_at=nullif(payload->>'starts_at','')::timestamptz,ends_at=nullif(payload->>'ends_at','')::timestamptz,announcement=trim(coalesce(payload->>'announcement','')),updated_at=now() where singleton=true;
 elsif kind='settings' then
 update private.moderation set posts_hour=(payload->>'posts_hour')::int,comments_hour=(payload->>'comments_hour')::int,max_mb=(payload->>'max_mb')::int,blocked_domains=array(select lower(trim(d)) from jsonb_array_elements_text(payload->'blocked_domains') d where trim(d)<>'') where singleton=true;
 else raise exception 'Unknown action.';end if;
 return jsonb_build_object('ok',true);
end $$;
