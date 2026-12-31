-- Social 1.1: bounded reads, private preferences, and genuine Auth session removal.
alter table public.profiles add column deleting boolean not null default false;
alter table public.profiles add column delete_requested_by uuid;
create table public.pinned_posts (
 user_id uuid primary key references public.profiles on delete cascade,
 post_id uuid unique not null references public.posts on delete cascade
);
create table public.followed_hashtags (
 user_id uuid references public.profiles on delete cascade,
 tag text check(tag ~ '^[a-z0-9_]{1,64}$'), created_at timestamptz not null default now(),
 primary key(user_id,tag)
);
create index hashtag_followers on public.followed_hashtags(tag);
create table private.suggestion_dismissals (
 user_id uuid references public.profiles on delete cascade,
 target uuid references public.profiles on delete cascade, primary key(user_id,target)
);
create table public.hidden_words (
 user_id uuid references public.profiles on delete cascade,
 phrase text check(phrase=lower(trim(phrase)) and length(phrase) between 1 and 80),
 expires_at timestamptz, primary key(user_id,phrase)
);
create table public.content_preferences (
 user_id uuid primary key references public.profiles on delete cascade,
 mode text not null default 'replace' check(mode in ('hide','replace')),
 posts boolean not null default true, comments boolean not null default true,
 notifications boolean not null default false
);
create table public.user_sessions (
 session_id uuid primary key references auth.sessions(id) on delete cascade,
 user_id uuid not null references public.profiles on delete cascade,
 device_name text not null check(length(device_name) between 1 and 64),
 platform text not null check(platform in ('Windows','Android','macOS','iOS','Linux','Other')),
 app_type text not null check(length(app_type) between 1 and 32),
 last_seen timestamptz not null default now(), created_at timestamptz not null default now()
);
create index sessions_owner on public.user_sessions(user_id);
alter table public.notification_preferences
 add column enabled boolean not null default true,
 add column in_app boolean not null default true,
 add column browser_push boolean not null default false,
 add column windows_push boolean not null default false,
 add column android_push boolean not null default false,
 add column requests boolean not null default true;
create table public.push_subscriptions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.profiles on delete cascade,
 session_id uuid not null references auth.sessions(id) on delete cascade,
 platform text not null check(platform in ('browser','windows','android')),
 subscription jsonb not null check(octet_length(subscription::text)<=8192),
 updated_at timestamptz not null default now(), unique(session_id,platform)
);
create index push_owner on public.push_subscriptions(user_id);
create table private.push_queue (
 notification_id uuid primary key references public.notifications on delete cascade,
 created_at timestamptz not null default now(), claimed_at timestamptz
);
-- No direct client access, including to session identifiers and push endpoints.
do $$ declare item text; begin
 foreach item in array array['pinned_posts','followed_hashtags','hidden_words','content_preferences','user_sessions','push_subscriptions'] loop
  execute format('alter table public.%I enable row level security',item);
  execute format('revoke all on public.%I from public,anon,authenticated',item);
 end loop;
end $$;
alter table private.suggestion_dismissals enable row level security;
alter table private.push_queue enable row level security;

-- Preserve the established command and read implementations behind the new checks.
do $$ declare definition text; begin
 definition:=pg_get_functiondef('private.read_data(text,jsonb)'::regprocedure);
 execute replace(definition,'private.read_data(','private.read_data_v1(');
 definition:=pg_get_functiondef('private.perform_action(text,jsonb)'::regprocedure);
 execute replace(replace(definition,'private.perform_action(','private.perform_action_v1('),'perform_action.kind','perform_action_v1.kind');
end $$;

create or replace function private.allowed() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and not deleting and not private.ban_active(banned,ban_until))
 and exists(select 1 from auth.sessions s where s.id=(auth.jwt()->>'session_id')::uuid and s.user_id=auth.uid()
   and (to_jsonb(s)->>'not_after' is null or (to_jsonb(s)->>'not_after')::timestamptz>now()))
 and (private.has_role('admin') or not (private.status_info()->>'active')::boolean)
$$;
create or replace function private.visible(u uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=u and not deleting and not private.ban_active(banned,ban_until))
 and not exists(select 1 from public.blocks where (blocker=auth.uid() and blocked=u) or (blocker=u and blocked=auth.uid()))
$$;
create function private.pin_owner() returns trigger language plpgsql set search_path='' as $$
begin
 if not exists(select from public.posts where id=new.post_id and author=new.user_id) then raise exception 'Only your own posts can be pinned.';end if;
 return new;
end $$;
create trigger validate_pin before insert or update on public.pinned_posts for each row execute function private.pin_owner();
create function private.prevent_deleting_role() returns trigger language plpgsql set search_path='' as $$
begin
 perform 1 from public.profiles where id=new.user_id and not deleting for update;
 if not found then raise exception 'This account is being deleted.';end if;
 return new;
end $$;
create trigger protect_deleting_account before insert or update on public.user_roles for each row execute function private.prevent_deleting_role();

create or replace function private.read_data(section text,filters jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 me uuid:=auth.uid(); uid uuid; result jsonb; raw jsonb; row_data jsonb;
 offset_rows int:=greatest(0,least(coalesce((filters->>'page')::int,0),100000))*12;
 tag_name text:=lower(ltrim(trim(coalesce(filters->>'tag','')),'#'));
begin
 if section='session' then
  if not exists(select from auth.sessions where id=(auth.jwt()->>'session_id')::uuid and user_id=me) then raise exception 'Session ended. Please sign in again.';end if;
  select private.person(me)||jsonb_build_object('ban_until',ban_until,'ban_reason',ban_reason) into raw
   from public.profiles where id=me and private.ban_active(banned,ban_until);
  if found then return raw;end if;
  raw:=private.read_data_v1(section,filters);
  return raw||jsonb_build_object('notifications',(select to_jsonb(p)-'user_id' from public.notification_preferences p where user_id=me),
   'unread',coalesce((raw->>'unread')::boolean,false) and exists(select from public.notification_preferences where user_id=me and enabled and in_app));
 end if;
 if not private.allowed() then raise exception 'Access denied. Please check your session.';end if;
 if section='notifications' and not exists(select from public.notification_preferences where user_id=me and enabled and in_app) then
  return '[]';
 end if;
 if section in ('followers_list','following_list') then
  select id into uid from public.profiles where username=lower(filters->>'username') and private.visible(id);
  if uid is null or not private.can_read(uid) then return '[]';end if;
  select jsonb_agg(jsonb_build_object('id',p.id,'username',p.username,'display_name',p.display_name) order by p.id) into result
  from (select case when section='followers_list' then f.follower else f.following end id
   from public.follows f where (case when section='followers_list' then f.following=uid else f.follower=uid end)
   and private.visible(case when section='followers_list' then f.follower else f.following end)
   and ((filters->>'cursor') is null or (case when section='followers_list' then f.follower else f.following end)>(filters->>'cursor')::uuid)
   order by case when section='followers_list' then f.follower else f.following end limit 13
  ) f join public.profiles p on p.id=f.id;
  return coalesce(result,'[]');
 elsif section='pinned_post' then
  return (select private.post_data(p)||jsonb_build_object('pinned',true) from public.pinned_posts pin join public.posts p on p.id=pin.post_id
   join public.profiles a on a.id=pin.user_id where a.username=filters->>'username' and private.can_read(a.id));
 elsif section='profile_posts' then
  select jsonb_agg(private.post_data(t.p)||jsonb_build_object('pinned',false)) into result from (
   select p from public.posts p join public.profiles a on a.id=p.author where a.username=filters->>'username' and private.can_read(a.id)
   and not exists(select from public.pinned_posts where post_id=p.id) order by p.created_at desc,p.id limit 13 offset offset_rows)t;
  return coalesce(result,'[]');
 elsif section='hashtag' then
  if tag_name !~ '^[a-z0-9_]{1,64}$' then raise exception 'Invalid hashtag.';end if;
  return jsonb_build_object('tag',tag_name,'following',exists(select from public.followed_hashtags where user_id=me and tag=tag_name),
   'followers',(select count(*) from public.followed_hashtags where tag=tag_name and private.visible(user_id)));
 elsif section='followed_hashtags' then
  select jsonb_agg(t) into result from (select tag from public.followed_hashtags where user_id=me order by tag limit 13 offset offset_rows)t;
  return coalesce(result,'[]');
 elsif section='hashtag_feed' then
  select jsonb_agg(private.post_data(t.p)) into result from (
   select p from public.posts p where private.can_read(p.author) and exists(select from public.followed_hashtags h where h.user_id=me and p.tags @> array[h.tag])
   order by p.created_at desc,p.id limit 13 offset offset_rows)t;
  return coalesce(result,'[]');
 elsif section='suggested' then
  -- Index lookups and a bounded candidate window, rather than global ranking.
  select jsonb_agg(private.person(t.id)) into result from (
   select id from public.profiles p where p.id<>me and private.visible(p.id)
   and not exists(select from public.follows where follower=me and following=p.id)
   and not exists(select from public.follow_requests where requester=me and recipient=p.id)
   and not exists(select from private.suggestion_dismissals where user_id=me and target=p.id)
   order by p.created_at desc,p.id limit 4)t;
  return coalesce(result,'[]');
 elsif section='hidden_words' then
  return jsonb_build_object('words',coalesce((select jsonb_agg(jsonb_build_object('phrase',phrase,'expires_at',expires_at) order by phrase) from public.hidden_words where user_id=me and (expires_at is null or expires_at>now())),'[]'),
   'preferences',coalesce((select to_jsonb(c)-'user_id' from public.content_preferences c where user_id=me),jsonb_build_object('mode','replace','posts',true,'comments',true,'notifications',false)));
 elsif section='sessions' then
  select jsonb_agg(t order by t.current desc,t.last_seen desc) into result from (
   select s.id,coalesce(m.device_name,'Other device') device_name,coalesce(m.platform,'Other') platform,
    coalesce(m.app_type,'Cloudder') app_type,m.last_seen,s.id=(auth.jwt()->>'session_id')::uuid as current
   from auth.sessions s left join public.user_sessions m on m.session_id=s.id where s.user_id=me
   and (to_jsonb(s)->>'not_after' is null or (to_jsonb(s)->>'not_after')::timestamptz>now())
   order by s.id=(auth.jwt()->>'session_id')::uuid desc,m.last_seen desc limit 50)t;
  return coalesce(result,'[]');
 end if;
 raw:=private.read_data_v1(section,filters);
 if section in ('me','session') then
  raw:=raw||jsonb_build_object('notifications',(select to_jsonb(p)-'user_id' from public.notification_preferences p where user_id=me));
 end if;
 if section='profile_posts' then
  select coalesce(jsonb_agg(value),'[]') into raw from jsonb_array_elements(raw)
  where not exists(select from public.pinned_posts where post_id=(value->>'id')::uuid);
 end if;
 if section in ('post','following','discover','profile_posts','search') then
  if section='post' then
   if raw is not null then raw:=raw||jsonb_build_object('pinned',exists(select from public.pinned_posts where post_id=(raw->>'id')::uuid));end if;
  else
   select coalesce(jsonb_agg(value||jsonb_build_object('pinned',exists(select from public.pinned_posts where post_id=(value->>'id')::uuid))),'[]') into raw from jsonb_array_elements(raw);
  end if;
 end if;
 return raw;
end $$;

create or replace function private.perform_action(kind text,payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid(); sid uuid:=(auth.jwt()->>'session_id')::uuid; target uuid:=(payload->>'id')::uuid;
 tag_name text:=lower(ltrim(trim(coalesce(payload->>'tag','')),'#'));
 phrase_value text:=lower(trim(coalesce(payload->>'phrase',''))); result jsonb; pref jsonb:=payload->'preferences';
begin
 if not private.allowed() then raise exception 'Access denied. Please check your session.';end if;
 if kind='session_touch' then
  insert into public.user_sessions(session_id,user_id,device_name,platform,app_type)
   values(sid,me,left(coalesce(nullif(payload->>'device_name',''),'Other device'),64),coalesce(payload->>'platform','Other'),left(coalesce(payload->>'app_type','Cloudder'),32))
   on conflict(session_id) do update set last_seen=now(),device_name=excluded.device_name,platform=excluded.platform,app_type=excluded.app_type
   where public.user_sessions.user_id=me and public.user_sessions.last_seen<=now()-interval '3 minutes';
  delete from public.user_sessions u where u.user_id=me and (u.last_seen<now()-interval '90 days' or exists(select from auth.sessions s where s.id=u.session_id and (to_jsonb(s)->>'not_after')::timestamptz<=now()));
  return jsonb_build_object('ok',true);
 end if;
 perform 1 from public.profiles where id=me for update;
 if kind in ('pin','unpin') then
  if not exists(select from public.posts where id=target and author=me) then raise exception 'Only your own posts can be pinned.';end if;
  if kind='pin' then insert into public.pinned_posts values(me,target) on conflict(user_id) do update set post_id=excluded.post_id;
  else delete from public.pinned_posts where user_id=me and post_id=target;end if;
 elsif kind in ('follow_hashtag','unfollow_hashtag') then
  if tag_name !~ '^[a-z0-9_]{1,64}$' then raise exception 'Use letters, numbers or underscores in a hashtag.';end if;
  if kind='follow_hashtag' then
   if (select count(*) from public.followed_hashtags where user_id=me)>=100 then raise exception 'You can follow up to 100 hashtags.';end if;
   insert into public.followed_hashtags(user_id,tag) values(me,tag_name) on conflict do nothing;
  else delete from public.followed_hashtags where user_id=me and tag=tag_name;end if;
 elsif kind='dismiss_suggestion' then
  if target=me or not private.visible(target) then raise exception 'Profile unavailable.';end if;
  if (select count(*) from private.suggestion_dismissals where user_id=me)>=200 then raise exception 'Suggestion limit reached.';end if;
  insert into private.suggestion_dismissals values(me,target) on conflict do nothing;
 elsif kind='hidden_word_add' then
  delete from public.hidden_words where user_id=me and expires_at<=now();
  if (select count(*) from public.hidden_words where user_id=me)>=100 then raise exception 'Add up to 100 hidden words.';end if;
  insert into public.hidden_words values(me,phrase_value,case when payload->>'duration'='day' then now()+interval '1 day' end) on conflict(user_id,phrase) do update set expires_at=excluded.expires_at;
 elsif kind='hidden_word_remove' then delete from public.hidden_words where user_id=me and phrase=phrase_value;
 elsif kind='content_preferences' then
  insert into public.content_preferences(user_id,mode,posts,comments,notifications) values(me,payload->>'mode',(payload->>'posts')::boolean,(payload->>'comments')::boolean,coalesce((payload->>'notifications')::boolean,false))
  on conflict(user_id) do update set mode=excluded.mode,posts=excluded.posts,comments=excluded.comments,notifications=excluded.notifications;
 elsif kind in ('revoke_session','revoke_other_sessions') then
  if kind='revoke_session' and not exists(select from auth.sessions where id=target and user_id=me) then raise exception 'Session unavailable.';end if;
  -- Deleting an actual Auth session revokes its refresh tokens. All Cloudder APIs
  -- and storage also check this row, closing the outstanding JWT window.
  delete from auth.sessions where user_id=me and (case when kind='revoke_other_sessions' then id<>sid else id=target end);
 elsif kind='prepare_delete_account' then
  if not private.has_role('admin') or target=me then raise exception 'Administrator permission required.';end if;
  perform 1 from public.profiles where id=target for update;
  if not found then raise exception 'Account unavailable.';end if;
  if exists(select from public.user_roles where user_id=target and role='admin') then raise exception 'Remove the administrator role before deleting this account.';end if;
  update public.profiles set deleting=true,delete_requested_by=me where id=target;
  delete from auth.sessions where user_id=target;
 elsif kind='preferences' then
  result:=private.perform_action_v1(kind,payload);
  update public.notification_preferences set enabled=coalesce((pref->>'enabled')::boolean,true),in_app=coalesce((pref->>'in_app')::boolean,true),
   browser_push=coalesce((pref->>'browser_push')::boolean,false),windows_push=coalesce((pref->>'windows_push')::boolean,false),
   android_push=coalesce((pref->>'android_push')::boolean,false),requests=coalesce((pref->>'requests')::boolean,true) where user_id=me;
  return result;
 elsif kind='push_subscribe' then
  if payload->>'platform' not in ('browser','windows','android') then raise exception 'Invalid platform.';end if;
  if payload->>'platform'='android' then
   if coalesce(length(payload->'subscription'->>'token'),0) not between 20 and 4096 then raise exception 'Invalid push token.';end if;
  else
   if coalesce(payload->'subscription'->>'endpoint','') !~ '^https://(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|web[.]push[.]apple[.]com|[a-z0-9.-]+[.]notify[.]windows[.]com)/' then raise exception 'Unsupported push service.';end if;
   if coalesce(length(payload->'subscription'->'keys'->>'p256dh'),0) not between 20 and 200 or coalesce(length(payload->'subscription'->'keys'->>'auth'),0) not between 10 and 100 then raise exception 'Invalid subscription.';end if;
  end if;
  -- An endpoint belongs to the account currently opting in on that device.
  delete from public.push_subscriptions where subscription->>'endpoint'=payload->'subscription'->>'endpoint' or subscription->>'token'=payload->'subscription'->>'token';
  insert into public.push_subscriptions(user_id,session_id,platform,subscription) values(me,sid,payload->>'platform',payload->'subscription')
   on conflict(session_id,platform) do update set subscription=excluded.subscription,user_id=me,updated_at=now();
 elsif kind='push_unsubscribe' then delete from public.push_subscriptions where user_id=me and session_id=sid and platform=payload->>'platform';
 else
  result:=private.perform_action_v1(kind,payload);
  if exists(select from private.push_queue q join public.notifications n on n.id=q.notification_id where q.claimed_at is null and (n.actor=me or (n.actor is null and private.has_role('admin')))) then
   result:=result||jsonb_build_object('dispatch_push',true);
  end if;
  return result;
 end if;
 return jsonb_build_object('ok',true);
end $$;

create function public.deletion_authorized(caller uuid,target uuid) returns boolean language sql security definer set search_path='' as $$
 select exists(select from public.profiles p where p.id=target and p.deleting and p.delete_requested_by=caller)
 and exists(select from public.user_roles where user_id=caller and role='admin')
 and not exists(select from public.user_roles where user_id=target and role='admin')
$$;
create function private.queue_push() returns trigger language plpgsql set search_path='' as $$
begin
 if exists(select from public.notification_preferences p where user_id=new.recipient and enabled and (browser_push or android_push)
   and exists(select from public.push_subscriptions s where s.user_id=new.recipient and ((s.platform='browser' and p.browser_push) or (s.platform='android' and p.android_push))))
 then insert into private.push_queue(notification_id) values(new.id) on conflict do nothing;end if;
 return new;
end $$;
create trigger enqueue_push after insert on public.notifications for each row execute function private.queue_push();
create function public.claim_push_jobs(sender uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;begin
 delete from private.push_queue where created_at<now()-interval '1 day';
 with claimed as (
  update private.push_queue q set claimed_at=now() where q.notification_id in (
   select q2.notification_id from private.push_queue q2 join public.notifications n on n.id=q2.notification_id
   where (n.actor=sender or (n.actor is null and exists(select from public.user_roles where user_id=sender and role='admin')))
   and q2.claimed_at is null order by q2.created_at limit 30 for update of q2 skip locked
  ) returning q.notification_id
 ) select jsonb_agg(jsonb_build_object('id',n.id,'subscription_id',s.id,'platform',s.platform,'subscription',s.subscription,'session_id',s.session_id)) into result
 from claimed c join public.notifications n on n.id=c.notification_id join public.notification_preferences p on p.user_id=n.recipient
 join public.push_subscriptions s on s.user_id=n.recipient
 where p.enabled and (case s.platform when 'android' then p.android_push when 'windows' then p.windows_push else p.browser_push end)
 and (case when n.category='followers' and n.details ilike '%request%' then p.requests else coalesce((to_jsonb(p)->>n.category)::boolean,false) end)
 and exists(select from public.profiles a where a.id=n.recipient and not a.deleting and not private.ban_active(a.banned,a.ban_until));
 return coalesce(result,'[]');
end $$;
create function public.finish_push_job(subscription_id uuid,expired boolean default false) returns void language plpgsql security definer set search_path='' as $$
begin if expired then delete from public.push_subscriptions where id=subscription_id;end if;end $$;

-- Follow requests get their own delivery preference, without changing event storage.
create or replace function private.notify(dest uuid,source_id uuid,topic text,msg text,pid uuid default null,cid uuid default null) returns void language plpgsql set search_path='' as $$
begin
 if dest is null or source_id=dest or exists(select from public.blocks where (blocker=dest and blocked=source_id) or (blocker=source_id and blocked=dest)) then return;end if;
 if exists(select from public.notification_preferences n where user_id=dest and enabled
   and (case when topic='followers' and msg ilike '%request%' then requests else coalesce((to_jsonb(n)->>topic)::boolean,false) end)) then
  insert into public.notifications(recipient,actor,category,details,post_id,comment_id) values(dest,source_id,topic,msg,pid,cid);
 end if;
end $$;

revoke execute on function private.read_data_v1(text,jsonb),private.perform_action_v1(text,jsonb),private.pin_owner(),private.prevent_deleting_role(),private.queue_push() from public,anon,authenticated;
revoke execute on function public.deletion_authorized(uuid,uuid),public.claim_push_jobs(uuid),public.finish_push_job(uuid,boolean) from public,anon,authenticated;
grant execute on function public.deletion_authorized(uuid,uuid),public.claim_push_jobs(uuid),public.finish_push_job(uuid,boolean) to service_role;
grant execute on function private.read_data(text,jsonb),private.perform_action(text,jsonb) to authenticated;

-- A compact realtime event for native Windows, with the same visibility checks.
grant select on public.notifications to authenticated;
create policy own_notifications on public.notifications for select to authenticated using (
 (select private.allowed()) and recipient=(select auth.uid())
 and (actor is null or private.visible(actor)) and (post_id is null or private.post_visible(post_id))
);
do $$ begin
 if exists(select from pg_publication where pubname='supabase_realtime') and not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='notifications') then
  alter publication supabase_realtime add table public.notifications;
 end if;
end $$;
