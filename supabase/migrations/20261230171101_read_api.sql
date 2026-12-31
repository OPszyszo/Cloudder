-- Keep unfiltered records and helper functions out of the REST schema.
create function private.person(u uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',p.id,'username',username,'display_name',display_name,'avatar',avatar,'is_private',is_private,
 'badges',coalesce((select jsonb_agg(to_jsonb(b) order by b.name) from public.user_badges ub join public.badges b on b.name=ub.badge where ub.user_id=u),'[]'),
 'following',exists(select 1 from public.follows where follower=auth.uid() and following=u),
 'requested',exists(select 1 from public.follow_requests where requester=auth.uid() and recipient=u)) from public.profiles p where p.id=u
$$;
create function private.post_data(p public.posts) returns jsonb language sql stable set search_path='' as $$
 select to_jsonb(p)||jsonb_build_object('user',private.person(p.author),
 'images',coalesce((select jsonb_agg(path order by position) from public.post_images i where i.post_id=p.id),'[]'),
 'counts',coalesce((select jsonb_object_agg(kind,n) from (select kind,count(*) n from public.reactions where post_id=p.id and kind<>'dislike' and private.visible(user_id) group by kind) c),'{}'),
 'reaction',(select kind from public.reactions where post_id=p.id and user_id=auth.uid()),
 'comments',(select count(*) from public.comments where post_id=p.id and private.visible(author)),
 'can_comment',p.comments_mode='everyone' or p.author=auth.uid() or (p.comments_mode='followers' and exists(select 1 from public.follows where follower=auth.uid() and following=p.author)))
$$;
create function private.read_data(section text,filters jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid(); uid uuid; pid uuid:=(filters->>'post')::uuid; first_row int;
 q text:=left(trim(coalesce(filters->>'q','')),120); result jsonb; adm boolean:=private.has_role('admin'); mod boolean:=private.has_role('moderator');
begin
 if not private.allowed() then raise exception 'Your session has expired, access is restricted or maintenance is in progress.'; end if;
 first_row:=coalesce((filters->>'page')::int,0);first_row:=greatest(0,least(first_row,100000))*12;
 if section='me' then
 return private.person(me)||jsonb_build_object('admin',adm,'moderator',mod,'max_mb',(select max_mb from private.moderation),
 'unread',exists(select 1 from public.notifications where recipient=me and not seen and (actor is null or private.visible(actor)) and (post_id is null or private.post_visible(post_id))) or exists(select 1 from public.follow_requests where recipient=me));
 elsif section='profile' then
 select id into uid from public.profiles where username=lower(filters->>'username') and private.visible(id);
 if uid is null then return null;end if;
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
 select jsonb_agg(t) into result from (select p.id,p.username from public.blocks b join public.profiles p on p.id=b.blocked where blocker=me order by b.created_at desc limit 13 offset first_row)t;
 elsif section='admin_reports' and (adm or mod) then
 select jsonb_agg(to_jsonb(r)||jsonb_build_object('target',case r.target_type
 when 'comment' then (select to_jsonb(c)||jsonb_build_object('user',private.person(author)) from public.comments c where id=r.target_id)
 when 'post' then (select private.post_data(p) from public.posts p where id=r.target_id)
 else (select private.person(id)||jsonb_build_object('bio',bio,'banned',banned) from public.profiles where id=r.target_id) end)) into result from
 (select * from public.reports where status=coalesce(filters->>'status','open') order by created_at desc,id limit 13 offset first_row) r;
 elsif not adm then raise exception 'Administrator permission required.';
 elsif section='admin_dashboard' then return jsonb_build_object('Users',(select count(*) from public.profiles),'Posts',(select count(*) from public.posts),'Comments',(select count(*) from public.comments),'Open reports',(select count(*) from public.reports where status='open'),'Banned users',(select count(*) from public.profiles where banned),'Flagged attempts in 24h',(select count(*) from private.activity where suspicious and created_at>now()-interval '1 day'));
 elsif section='admin_maintenance' then return (select to_jsonb(m) || private.status_info()||jsonb_build_object('announcement',m.announcement) from public.maintenance_settings m);
 elsif section='admin_settings' then return (select to_jsonb(m)-'singleton' from private.moderation m);
 elsif section='admin_badges' then return (select jsonb_agg(to_jsonb(b)||jsonb_build_object('recipients',(select count(*) from public.user_badges where badge=b.name)) order by b.name) from public.badges b);
 elsif section='admin_users' then
 select jsonb_agg(private.person(a.id)||jsonb_build_object('banned',a.banned,'roles',coalesce((select jsonb_agg(role) from public.user_roles where user_id=a.id),'[]'),'flags',(select count(*) from private.activity where user_id=a.id and suspicious and created_at>now()-interval '1 day'))) into result from
 (select * from public.profiles p where (position(lower(ltrim(q,'@')) in lower(username||' '||display_name))>0 or p.id::text=q) and
 (coalesce(filters->>'badge','')='' or exists(select 1 from public.user_badges where user_id=p.id and badge=filters->>'badge')) order by created_at desc,id limit 13 offset first_row)a;
 elsif section='admin_posts' then select jsonb_agg(private.post_data(a.p)) into result from (select p from public.posts p join public.profiles u on u.id=p.author where position(lower(q) in lower(p.body||' @'||u.username))>0 or p.id::text=q order by p.created_at desc,p.id limit 13 offset first_row)a;
 elsif section='admin_comments' then select jsonb_agg(to_jsonb(c)||jsonb_build_object('user',private.person(c.author))) into result from (select c.* from public.comments c join public.profiles u on u.id=c.author where position(lower(q) in lower(c.body||' @'||u.username))>0 or c.id::text=q order by c.created_at desc,c.id limit 13 offset first_row)c;
 else raise exception 'Unknown section.';end if;
 return coalesce(result,'[]'::jsonb);
end $$;
create function public.read_data(section text,filters jsonb default '{}') returns jsonb language sql stable security invoker set search_path='' as $$select private.read_data(section, filters)$$;
revoke execute on function private.person(uuid),private.post_data(public.posts),private.read_data(text,jsonb),public.read_data(text,jsonb) from public,anon,authenticated;
grant execute on function private.read_data(text,jsonb),public.read_data(text,jsonb) to authenticated;
