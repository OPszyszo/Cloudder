-- Cloudder 1.2. Existing content remains published. New tables are API-only.
alter table public.profiles add column deactivated_at timestamptz;
alter table public.posts
 add column publication_state text not null default 'published' check(publication_state in ('published','scheduled','pending','rejected','failed')),
 add column scheduled_at timestamptz, add column publish_attempts smallint not null default 0,
 add column publish_error text check(length(publish_error)<=300);
create index posts_due on public.posts(scheduled_at,id) where publication_state='scheduled';
create index posts_unpublished on public.posts(author,created_at desc,id) where publication_state<>'published';
alter table private.moderation add column blocked_terms text[] not null default '{}';
create table private.link_domains(
 domain text primary key check(domain=lower(domain) and length(domain)<=253 and domain ~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?[.]([a-z]{2,63}|xn--[a-z0-9-]{2,59})$' and domain !~ '[.][.]|(^|[.])-|-([.]|$)'),
 status text not null check(status in ('approved','blocked')), include_subdomains boolean not null default false,
 updated_by uuid references public.profiles on delete set null,updated_at timestamptz not null default now());
insert into private.link_domains(domain,status) select unnest(blocked_domains),'blocked' from private.moderation on conflict do nothing;
insert into private.link_domains(domain,status) values('cloudder.vercel.app','approved') on conflict do nothing;
create table private.post_reviews(
 post_id uuid primary key references public.posts on delete cascade,status text not null check(status in ('pending','approved','rejected')),
 reasons text[] not null,urls jsonb not null check(octet_length(urls::text)<=16000),reviewer uuid references public.profiles on delete set null,
 review_note text check(length(review_note)<=500),created_at timestamptz not null default now(),reviewed_at timestamptz);
create index reviews_queue on private.post_reviews(status,created_at desc,post_id);
create index reviews_reviewer on private.post_reviews(reviewer) where reviewer is not null;
create index domains_editor on private.link_domains(updated_by) where updated_by is not null;
create table private.feedback(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles on delete cascade,
 category text not null check(category in ('Suggestion','Bug Report','General')),title text not null check(length(trim(title)) between 3 and 120),
 details text not null check(length(trim(details)) between 10 and 4000),status text not null default 'Under Review' check(status in ('Under Review','Planned','Resolved','Rejected')),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create index feedback_owner_recent on private.feedback(user_id,created_at desc,id);
create index feedback_queue on private.feedback(status,created_at desc,id);
create table private.whats_new(
 id uuid primary key default gen_random_uuid(),version text not null check(version ~ '^v?[0-9]+[.][0-9]+([.][0-9]+)?$'),
 title text not null check(length(trim(title)) between 3 and 120),published_on date not null default current_date,
 changes jsonb not null check(jsonb_typeof(changes)='array' and jsonb_array_length(changes) between 1 and 30 and octet_length(changes::text)<=16000),updated_at timestamptz not null default now(),
 sort_version int[] generated always as (string_to_array(regexp_replace(version,'^v',''),'.')::int[]) stored);
create index whats_new_date on private.whats_new(published_on desc,sort_version desc,id);
create table private.discovery_cache(singleton boolean primary key default true check(singleton),refreshed_at timestamptz,trends jsonb not null default '[]');
insert into private.discovery_cache(singleton) values(true);
create table private.security_events(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles on delete cascade,
 kind text not null check(kind in ('new_login','login_burst')),dedupe_key text not null unique,
 device_name text not null check(length(device_name)<=64),platform text not null check(length(platform)<=16),created_at timestamptz not null default now(),
 email_status text not null default 'pending' check(email_status in ('pending','sending','sent','failed','not_configured')),email_attempts smallint not null default 0,email_claimed_at timestamptz);
create index security_owner_recent on private.security_events(user_id,created_at desc,id);
create index security_retention on private.security_events(created_at);
do $$ declare t text;begin
 foreach t in array array['link_domains','post_reviews','feedback','whats_new','discovery_cache','security_events'] loop
 execute format('alter table private.%I enable row level security',t);execute format('revoke all on private.%I from public,anon,authenticated',t);end loop;
end $$;

-- No redirects or shorteners are followed. Ambiguous authorities are rejected;
-- IDN hosts must use their ASCII punycode spelling, checked again on the server.
create function private.content_policy(content text) returns jsonb language plpgsql stable set search_path='' as $$
declare token text;host text;authority text;urls jsonb:='[]';reasons text[]:='{}';decision text:='published';term text;begin
 if content ~* '(javascript|data|vbscript|file|blob)\s*:|https?:(?!//)|\\' then raise exception 'Use complete HTTPS links without unsafe schemes or backslashes.';end if;
 for token in select m[1] from regexp_matches(content,'((?:[a-z][a-z0-9+.-]*://|www[.])[^[:space:]<>"'']+|(?:[[:alnum:]][[:alnum:]-]*[.])+[[:alnum:]-]{2,63}(?:[:/][^[:space:]<>"'']*)?)','gi') m loop
 token:=regexp_replace(token,'[.,!;:?)\]}]+$','','g');
 if jsonb_array_length(urls)>=8 then raise exception 'Use up to eight links per post.';end if;
 if length(token)>2048 then raise exception 'Use links of up to 2048 characters.';end if;
 if token ~* '^[a-z][a-z0-9+.-]*://' and token !~* '^https?://' then raise exception 'Only HTTP and HTTPS links are supported.';end if;
 authority:=split_part(split_part(split_part(regexp_replace(token,'^https?://','','i'),'/',1),'?',1),'#',1);
 if authority ~ '[@%\\]' or authority ~ '[^a-zA-Z0-9.:-]' then raise exception 'Use an ASCII or punycode domain without sign-in details.';end if;
 if authority ~ ':' and authority !~ ':[0-9]{1,5}$' then raise exception 'Invalid link port.';end if;
 if authority ~ ':' and split_part(authority,':',2)::int not between 1 and 65535 then raise exception 'Invalid link port.';end if;
 host:=lower(regexp_replace(split_part(authority,':',1),'[.]$',''));
 if length(host)>253 or host !~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?[.]([a-z]{2,63}|xn--[a-z0-9-]{2,59})$' or host ~ '[.][.]|(^|[.])-|-([.]|$)' or exists(select from unnest(string_to_array(host,'.')) label where length(label)>63) then raise exception 'Invalid link domain. Use a complete DNS name.';end if;
 urls:=urls||jsonb_build_array(jsonb_build_object('url',token,'domain',host));
 if exists(select from private.link_domains d where d.status='blocked' and (host=d.domain or (d.include_subdomains and right(host,length(d.domain)+1)='.'||d.domain))) then raise exception 'This link domain is blocked: %',host;end if;
 if not exists(select from private.link_domains d where d.status='approved' and (host=d.domain or (d.include_subdomains and right(host,length(d.domain)+1)='.'||d.domain))) then reasons:=array_append(reasons,'Unapproved domain: '||host);decision:='pending';end if;
 end loop;
 for term in select unnest(blocked_terms) from private.moderation loop
 if term<>'' and position(lower(term) in lower(content))>0 then reasons:=array_append(reasons,'Configured word filter');decision:='pending';exit;end if;end loop;
 if content ~ '([[:alnum:]])\1{12,}' then reasons:=array_append(reasons,'Repeated characters');decision:='pending';end if;
 return jsonb_build_object('state',decision,'urls',urls,'reasons',to_jsonb(reasons));end $$;
create function private.screen_post() returns trigger language plpgsql set search_path='' as $$
declare policy jsonb;begin
 if tg_op='INSERT' or new.body is distinct from old.body then
 policy:=private.content_policy(new.body);
 if current_setting('cloudder.scheduling',true)='on' then new.publication_state:='scheduled';
 elsif new.publication_state<>'scheduled' then new.publication_state:=policy->>'state';end if;end if;return new;end $$;
create trigger screen_post before insert or update of body on public.posts for each row execute function private.screen_post();
create function private.track_post_review() returns trigger language plpgsql set search_path='' as $$
declare policy jsonb;begin
 if new.publication_state='pending' and (tg_op='INSERT' or old.publication_state<>'pending' or new.body is distinct from old.body) then
 policy:=private.content_policy(new.body);
 insert into private.post_reviews(post_id,status,reasons,urls) values(new.id,'pending',array(select jsonb_array_elements_text(policy->'reasons')),policy->'urls')
 on conflict(post_id) do update set status='pending',reasons=excluded.reasons,urls=excluded.urls,reviewer=null,review_note=null,reviewed_at=null,created_at=now();
 elsif new.publication_state='published' and exists(select from private.post_reviews where post_id=new.id and status='pending') then
 update private.post_reviews set status='approved',reviewed_at=now() where post_id=new.id;end if;return new;end $$;
create trigger track_review after insert or update on public.posts for each row execute function private.track_post_review();

do $$ declare definition text;begin
 definition:=pg_get_functiondef('private.allowed()'::regprocedure);execute replace(definition,'private.allowed(','private.allowed_11(');
 definition:=pg_get_functiondef('private.visible(uuid)'::regprocedure);execute replace(definition,'private.visible(','private.visible_11(');
 definition:=pg_get_functiondef('private.read_data(text,jsonb)'::regprocedure);execute replace(definition,'private.read_data(','private.read_data_11(');
 definition:=pg_get_functiondef('private.perform_action(text,jsonb)'::regprocedure);execute replace(definition,'private.perform_action(','private.perform_action_11(');
end $$;
create or replace function private.allowed() returns boolean language sql stable security definer set search_path='' as $$
select private.allowed_11() and exists(select from public.profiles where id=auth.uid() and deactivated_at is null) $$;
create or replace function private.visible(u uuid) returns boolean language sql stable security definer set search_path='' as $$
select private.visible_11(u) and exists(select from public.profiles where id=u and deactivated_at is null) $$;
create or replace function private.can_read(u uuid) returns boolean language sql stable security definer set search_path='' as $$
select private.visible(u) and (u=auth.uid() or exists(select from public.profiles where id=u and not is_private) or exists(select from public.follows where following=u and follower=auth.uid())) $$;
create or replace function private.post_visible(p uuid) returns boolean language sql stable security definer set search_path='' as $$
select exists(select from public.posts where id=p and publication_state='published' and private.can_read(author)) $$;
alter policy read_posts on public.posts using ((select private.allowed()) and private.post_visible(id));
do $$ declare fn text;definition text;begin
 foreach fn in array array['private.read_data_v1(text,jsonb)','private.read_data_social(text,jsonb)'] loop
 definition:=pg_get_functiondef(fn::regprocedure);
 definition:=replace(replace(definition,'private.can_read(a.id)','private.post_visible(p.id)'),'private.can_read(p.author)','private.post_visible(p.id)');execute definition;end loop;
 definition:=pg_get_functiondef('private.perform_action_v1(text,jsonb)'::regprocedure);
 definition:=replace(definition,'exists(select 1 from unnest(cfg.blocked_domains) d where d<>'''' and position(lower(d) in lower(content))>0)','false');execute definition;
 definition:=pg_get_functiondef('private.mentions(text,uuid,uuid)'::regprocedure);
 definition:=replace(definition,'where p.id=pid and (','where p.id=pid and p.publication_state=''published'' and a.deactivated_at is null and (');execute definition;
end $$;
create or replace function private.media_visible(key text) returns boolean language sql stable security definer set search_path='' as $$
select exists(select from public.badges where icon=key) or exists(select from public.profiles where avatar=key and (private.visible(id) or private.has_role('admin')))
or exists(select from public.post_images i join public.posts p on p.id=i.post_id where path=key and (p.author=auth.uid() or private.post_visible(post_id) or private.has_role('admin') or (private.has_role('moderator') and exists(select from private.post_reviews where post_id=p.id)))) $$;

create function private.publish_due_post(pid uuid) returns text language plpgsql set search_path='' as $$
declare p public.posts;policy jsonb;begin
 select * into p from public.posts where id=pid and publication_state in ('scheduled','failed') for update;
 if not found then raise exception 'Scheduled post unavailable.';end if;
 policy:=private.content_policy(p.body);
 update public.posts set publication_state=policy->>'state',scheduled_at=null,created_at=now(),publish_error=null,publish_attempts=publish_attempts+1 where id=pid;
 if policy->>'state'='published' then
  insert into public.notifications(recipient,actor,category,details,post_id)
  select dest.id,p.author,'mentions','mentioned you in a post.',pid from public.profiles dest
  join public.notification_preferences prefs on prefs.user_id=dest.id and prefs.enabled and prefs.mentions
  where dest.username in (select lower(m[1]) from regexp_matches(p.body,'(?:^|[^[:alnum:]_])@([A-Za-z0-9_]{3,24})\M','g') m)
  and dest.id<>p.author and dest.deactivated_at is null and not private.ban_active(dest.banned,dest.ban_until)
  and not exists(select from public.blocks where (blocker=dest.id and blocked=p.author) or (blocker=p.author and blocked=dest.id))
  and exists(select from public.profiles a where a.id=p.author and (not a.is_private or exists(select from public.follows where follower=dest.id and following=a.id))) limit 10;
 end if;return policy->>'state';end $$;
create function private.maintain_12() returns void language plpgsql security definer set search_path='' as $$
declare scheduled_row record;begin
 for scheduled_row in select x.id from public.posts x join public.profiles a on a.id=x.author where x.publication_state='scheduled' and x.scheduled_at<=now()
 and a.deactivated_at is null and not a.deleting and not private.ban_active(a.banned,a.ban_until)
 order by x.scheduled_at,x.id limit 20 for update of x skip locked loop
 begin perform private.publish_due_post(scheduled_row.id);exception when others then
 update public.posts set publish_attempts=publish_attempts+1,publication_state=case when publish_attempts>=2 then 'failed' else 'scheduled' end,
 scheduled_at=now()+interval '5 minutes',publish_error=left(sqlerrm,300) where id=scheduled_row.id;
 end;end loop;
 -- One cache refresh per 15 minutes; each public author contributes once per tag.
 update private.discovery_cache set refreshed_at=now(),trends=coalesce((select jsonb_agg(to_jsonb(r) order by r.authors desc,r.tag) from (
 select tag,count(distinct p.author) authors from public.posts p join public.profiles a on a.id=p.author cross join lateral unnest(p.tags) tag
 where p.publication_state='published' and p.created_at>now()-interval '7 days' and not a.is_private and not a.deleting and a.deactivated_at is null and not private.ban_active(a.banned,a.ban_until)
 group by tag order by authors desc,tag limit 12)r),'[]') where singleton and (refreshed_at is null or refreshed_at<now()-interval '15 minutes');
 delete from private.security_events where created_at<now()-interval '30 days';
end $$;

create or replace function private.read_data(section text,filters jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid();result jsonb;cursor_time timestamptz:=(filters->>'before_time')::timestamptz;cursor_id uuid:=(filters->>'before_id')::uuid;
cursor_version int[]:=array(select jsonb_array_elements_text(coalesce(filters->'before_version','[]'))::int);begin
 if section='session' and exists(select from auth.sessions where id=(auth.jwt()->>'session_id')::uuid and user_id=me) and exists(select from public.profiles where id=me and deactivated_at is not null and not deleting and not private.ban_active(banned,ban_until)) then return jsonb_build_object('id',me,'deactivated',true);end if;
 if not private.allowed() then return private.read_data_11(section,filters);end if;
 if section='profile' and exists(select from public.profiles where username=lower(filters->>'username') and deactivated_at is not null) then return null;end if;
 if section in ('scheduled_posts','my_pending_posts') then
 select jsonb_agg(private.post_data(p)||jsonb_build_object('publication_state',p.publication_state,'scheduled_at',p.scheduled_at,'publish_error',p.publish_error,'review_note',r.review_note) order by p.created_at desc,p.id) into result
 from (select * from public.posts where author=me and (case when section='scheduled_posts' then publication_state in ('scheduled','failed') else publication_state in ('pending','rejected') end)
 and (cursor_time is null or (created_at,id)<(cursor_time,cursor_id)) order by created_at desc,id desc limit 13)p left join private.post_reviews r on r.post_id=p.id;
 return coalesce(result,'[]');
 elsif section='trending' then
 -- Cached candidates are checked against current privacy/blocks on every read.
 select jsonb_agg(jsonb_build_object('tag',v->>'tag','authors',v->'authors')) into result
 from private.discovery_cache c cross join lateral jsonb_array_elements(c.trends) v where exists(select from public.posts p join public.profiles a on a.id=p.author where p.tags @> array[v->>'tag'] and p.publication_state='published' and p.created_at>now()-interval '7 days' and not a.is_private and private.can_read(p.author));return coalesce(result,'[]');
 elsif section='suggested' then
 select jsonb_agg(private.person(c.id)||jsonb_build_object('mutual_count',c.mutuals) order by c.mutuals desc,c.id) into result from (
 select p.id,(select count(*) from public.follows f join public.follows my on my.following=f.follower and my.follower=me join public.profiles common on common.id=f.follower and not common.is_private where f.following=p.id and private.visible(common.id)) mutuals
 from (select * from public.profiles order by created_at desc,id limit 200)p where p.id<>me and not p.is_private and private.visible(p.id)
 and not exists(select from public.follows where follower=me and following=p.id) and not exists(select from private.suggestion_dismissals where user_id=me and target=p.id)
 and not exists(select from public.follow_requests where requester=me and recipient=p.id) order by mutuals desc,p.created_at desc,p.id limit 4)c;return coalesce(result,'[]');
 elsif section in ('whats_new','admin_whats_new') then
 select jsonb_agg(to_jsonb(t) order by t.published_on desc,t.sort_version desc,t.id desc) into result from (select * from private.whats_new
 where (section='admin_whats_new' and private.has_role('admin') or section='whats_new' and published_on<=current_date)
 and (cursor_time is null or (published_on,sort_version,id)<(cursor_time::date,cursor_version,cursor_id)) order by published_on desc,sort_version desc,id desc limit 13)t;return coalesce(result,'[]');
 elsif section='my_feedback' then
 select jsonb_agg(to_jsonb(t) order by t.created_at desc,t.id desc) into result from (select id,title,category,status,created_at from private.feedback where user_id=me
 and (cursor_time is null or (created_at,id)<(cursor_time,cursor_id)) order by created_at desc,id desc limit 13)t;return coalesce(result,'[]');
 elsif section in ('admin_automod','admin_domains','admin_queue','admin_feedback','admin_security') then
 if not private.has_role('admin') and not (section='admin_queue' and private.has_role('moderator')) then raise exception 'Administrator permission required.';end if;
 if section='admin_automod' then return (select jsonb_build_object('blocked_terms',blocked_terms,'posts_hour',posts_hour,'comments_hour',comments_hour) from private.moderation);
 elsif section='admin_domains' then
 select jsonb_agg(to_jsonb(t) order by t.domain) into result from (select * from private.link_domains where (coalesce(filters->>'after_domain','')='' or domain>filters->>'after_domain') order by domain limit 13)t;
 elsif section='admin_queue' then
 select jsonb_agg(to_jsonb(r)||jsonb_build_object('id',r.post_id,'post',private.post_data(p)) order by r.created_at desc,r.post_id desc) into result
 from (select * from private.post_reviews where status=coalesce(nullif(filters->>'status',''),'pending') and (cursor_time is null or (created_at,post_id)<(cursor_time,cursor_id)) order by created_at desc,post_id desc limit 13)r join public.posts p on p.id=r.post_id;
 elsif section='admin_feedback' then
 select jsonb_agg(to_jsonb(t)||jsonb_build_object('user',private.person(t.user_id)) order by t.created_at desc,t.id desc) into result from (select * from private.feedback where
 (coalesce(filters->>'status','')='' or status=filters->>'status') and (coalesce(filters->>'category','')='' or category=filters->>'category')
 and (cursor_time is null or (created_at,id)<(cursor_time,cursor_id)) order by created_at desc,id desc limit 13)t;
 else
 select jsonb_agg(to_jsonb(t)||jsonb_build_object('user',private.person(t.user_id)) order by t.created_at desc,t.id desc) into result from (select id,user_id,kind,platform,device_name,created_at,email_status from private.security_events
 where (cursor_time is null or (created_at,id)<(cursor_time,cursor_id)) order by created_at desc,id desc limit 13)t;end if;return coalesce(result,'[]');
 end if;return private.read_data_11(section,filters);end $$;

create or replace function private.perform_action(kind text,payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();sid uuid:=(auth.jwt()->>'session_id')::uuid;target uuid:=(payload->>'id')::uuid;result jsonb;old_post public.posts;
due timestamptz;policy jsonb;is_new boolean;event_id uuid;amount int;change jsonb;domain_name text;begin
 if kind='reactivate' then
 if payload->>'confirmation' is distinct from 'REACTIVATE' or not private.allowed_11() then raise exception 'Sign in to reactivate your account.';end if;
 update public.profiles set deactivated_at=null,updated_at=now() where id=me and deactivated_at is not null;return jsonb_build_object('ok',true);end if;
 if not private.allowed() then raise exception 'Access denied. Please check your session.';end if;
 if kind='session_touch' then
 -- First-use registration is serialized across tabs; identity comes from JWT.
 perform 1 from public.profiles where id=me for update;
 perform 1 from auth.sessions where id=sid and user_id=me for update;
 is_new:=not exists(select from public.user_sessions where session_id=sid);
 result:=private.perform_action_11(kind,payload);
 if is_new then
 insert into private.security_events(user_id,kind,dedupe_key,device_name,platform)
 select me,'new_login',sid::text,device_name,platform from public.user_sessions where session_id=sid on conflict do nothing returning id into event_id;
 if event_id is not null then
 insert into public.notifications(recipient,category,details) values(me,'account','New sign-in to Cloudder on '||left(payload->>'platform',16)||'. If this was not you, review Settings → Security.');
 select count(*) into amount from private.security_events se where se.user_id=me and se.kind='new_login' and se.created_at>now()-interval '10 minutes';
 if amount>=5 then
 insert into private.security_events(user_id,kind,dedupe_key,device_name,platform)
 select me,'login_burst',me::text||':'||floor(extract(epoch from now())/3600)::text,device_name,platform from public.user_sessions where session_id=sid on conflict do nothing returning id into event_id;
 if event_id is not null then insert into public.notifications(recipient,category,details) values(me,'account','Security alert: several new sign-ins in a short time. Review your active sessions and change your password if these were not yours.');end if;end if;end if;end if;
 return result||jsonb_build_object('login_alert',is_new,'dispatch_push',exists(select from private.push_queue where initiator=me and claimed_at is null));end if;
 perform 1 from public.profiles where id=me for update;
 if kind='deactivate' then
 if payload->>'confirmation' is distinct from 'DEACTIVATE' then raise exception 'Type DEACTIVATE to confirm.';end if;
 if private.has_role('admin') and not exists(select from public.user_roles r join public.profiles p on p.id=r.user_id where r.role='admin' and r.user_id<>me and p.deactivated_at is null and not p.deleting) then raise exception 'Assign another active administrator before deactivating.';end if;
 update public.profiles set deactivated_at=now(),updated_at=now() where id=me;delete from auth.sessions where user_id=me and id<>sid;delete from public.push_subscriptions where user_id=me;return jsonb_build_object('ok',true);
 elsif kind in ('post','edit','schedule_post','edit_scheduled') then
 policy:=private.content_policy(coalesce(payload->>'body',''));
 if kind in ('schedule_post','edit_scheduled') then
 due:=(payload->>'scheduled_at')::timestamptz;
 if due is null or not isfinite(due) or due<now()+interval '1 minute' or due>now()+interval '1 year' then raise exception 'Schedule between one minute and one year from now.';end if;
 if kind='schedule_post' and (select count(*) from public.posts where author=me and publication_state in ('scheduled','failed'))>=5 then raise exception 'You can schedule up to five posts.';end if;
 if kind='edit_scheduled' then
 select * into old_post from public.posts where id=target and author=me and publication_state in ('scheduled','failed') for update;
 if not found then raise exception 'Scheduled post unavailable.';end if;end if;
 -- The shared creation path still validates categories, images and rate limits.
 perform set_config('cloudder.scheduling','on',true);
 result:=private.perform_action_11(case when kind='schedule_post' then 'post' else 'edit' end,payload);
 perform set_config('cloudder.scheduling','off',true);
 if result ? 'error' then return result;end if;target:=(result->>'id')::uuid;
 update public.posts set publication_state='scheduled',scheduled_at=due,publish_attempts=0,publish_error=null where id=target and author=me;
 delete from private.post_reviews where post_id=target;
 return result||jsonb_build_object('publication_state','scheduled');end if;
 if kind='edit' and exists(select from public.posts where id=target and author=me and publication_state in ('scheduled','failed')) then raise exception 'Edit this post from Scheduled posts.';end if;
 result:=private.perform_action_11(kind,payload);if result ? 'error' then return result;end if;
 return result||jsonb_build_object('publication_state',(select publication_state from public.posts where id=(result->>'id')::uuid));
 elsif kind='publish_scheduled' then
 select * into old_post from public.posts where id=target and author=me and publication_state in ('scheduled','failed') for update;
 if not found then raise exception 'Scheduled post unavailable.';end if;
 result:=jsonb_build_object('id',target,'publication_state',private.publish_due_post(target));
 return result||jsonb_build_object('dispatch_push',exists(select from private.push_queue where initiator=me and claimed_at is null));
 elsif kind in ('reaction','comment') then
 if not private.post_visible(target) then raise exception 'Post unavailable.';end if;
 if kind='comment' then
 begin policy:=private.content_policy(coalesce(payload->>'body',''));exception when raise_exception then return jsonb_build_object('error',sqlerrm);end;
 if policy->>'state'='pending' then return jsonb_build_object('error','Comments can only contain approved links and must pass the word filter.');end if;end if;
 return private.perform_action_11(kind,payload);
 elsif kind='profile' then
 policy:=private.content_policy(concat_ws(' ',payload->>'display_name',payload->>'bio'));
 if policy->>'state'='pending' then raise exception 'Profiles can only contain approved links and must pass the word filter.';end if;
 return private.perform_action_11(kind,payload);
 elsif kind='feedback' then
 if (select count(*) from private.feedback where user_id=me and created_at>now()-interval '1 day')>=5 then raise exception 'Send up to five feedback messages per day.';end if;
 if exists(select from private.feedback where user_id=me and created_at>now()-interval '1 day' and lower(trim(title))=lower(trim(payload->>'title')) and lower(trim(details))=lower(trim(payload->>'details'))) then raise exception 'You already sent this feedback. Thank you!';end if;
 insert into private.feedback(user_id,category,title,details) values(me,payload->>'category',trim(payload->>'title'),trim(payload->>'details')) returning id into target;return jsonb_build_object('id',target);
 elsif kind='review_post' and (private.has_role('admin') or private.has_role('moderator')) then
 select * into old_post from public.posts where id=target for update;
 if not found or old_post.publication_state<>'pending' then raise exception 'This post is no longer awaiting review.';end if;
 if payload->>'status' is null or payload->>'status' not in ('approved','rejected') then raise exception 'Choose Approve or Reject.';end if;
 if payload->>'status'='approved' then perform private.content_policy(old_post.body);end if;
 if length(trim(coalesce(payload->>'note',''))) not between 1 and 500 then raise exception 'Enter a review reason of 1 to 500 characters.';end if;
 update private.post_reviews set status=payload->>'status',reviewer=me,review_note=trim(payload->>'note'),reviewed_at=now() where post_id=target and status='pending';
 if not found then raise exception 'This review is already complete.';end if;
 update public.posts set publication_state=case when payload->>'status'='approved' then 'published' else 'rejected' end,created_at=case when payload->>'status'='approved' then now() else created_at end where id=target;
 insert into public.notifications(recipient,category,details) values(old_post.author,'account','Your post was '||(payload->>'status')||'. '||trim(payload->>'note'));
 return jsonb_build_object('ok',true,'dispatch_push',exists(select from private.push_queue where initiator=me and claimed_at is null));
 elsif kind='settings' then
 if not private.has_role('admin') then raise exception 'Administrator permission required.';end if;
 delete from private.link_domains where status='blocked' and domain in (select unnest(blocked_domains) from private.moderation)
 and domain not in (select lower(trim(value)) from jsonb_array_elements_text(payload->'blocked_domains'));
 result:=private.perform_action_11(kind,payload);
 insert into private.link_domains(domain,status,updated_by) select value,'blocked',me from unnest((select blocked_domains from private.moderation))value
 on conflict(domain) do update set status='blocked',updated_by=me,updated_at=now();return result;
 elsif kind in ('domain_save','domain_delete','automod_settings','feedback_update','feedback_delete','whats_new_save','whats_new_delete') then
 if not private.has_role('admin') then raise exception 'Administrator permission required.';end if;
 if kind in ('domain_save','domain_delete') then
 domain_name:=lower(trim(payload->>'domain'));
 if kind='domain_delete' then delete from private.link_domains where domain=domain_name;else
 insert into private.link_domains(domain,status,include_subdomains,updated_by) values(domain_name,payload->>'status',coalesce((payload->>'include_subdomains')::boolean,false),me)
 on conflict(domain) do update set status=excluded.status,include_subdomains=excluded.include_subdomains,updated_by=me,updated_at=now();end if;
 update private.moderation set blocked_domains=array(select domain from private.link_domains where status='blocked' order by domain) where singleton;
 elsif kind='automod_settings' then
 if jsonb_typeof(payload->'blocked_terms') is distinct from 'array' or jsonb_array_length(payload->'blocked_terms')>100 or exists(select from jsonb_array_elements_text(payload->'blocked_terms') term where length(trim(term)) not between 1 and 80) then raise exception 'Use up to 100 words or phrases, 1–80 characters each.';end if;
 update private.moderation set blocked_terms=array(select distinct lower(trim(term)) from jsonb_array_elements_text(payload->'blocked_terms') term) where singleton;
 elsif kind='feedback_update' then update private.feedback set status=payload->>'status',updated_at=now() where id=target;
 elsif kind='feedback_delete' then delete from private.feedback where id=target;
 elsif kind='whats_new_delete' then delete from private.whats_new where id=target;
 else
 if jsonb_typeof(payload->'changes') is distinct from 'array' or jsonb_array_length(payload->'changes') not between 1 and 30 then raise exception 'Add 1–30 change entries.';end if;
 for change in select jsonb_array_elements(payload->'changes') loop
 if change->>'category' is null or change->>'category' not in ('New','Improved','Fixed') or length(trim(coalesce(change->>'text',''))) not between 3 and 500 or (coalesce(change->>'link','')<>'' and (change->>'link' !~ '^/[a-zA-Z0-9_@/?=&%#.-]*$' or change->>'link' ~ '^//')) then raise exception 'Use New, Improved or Fixed, clear text and an optional internal page link.';end if;end loop;
 insert into private.whats_new(id,version,title,published_on,changes) values(coalesce(target,gen_random_uuid()),payload->>'version',trim(payload->>'title'),(payload->>'published_on')::date,payload->'changes')
 on conflict(id) do update set version=excluded.version,title=excluded.title,published_on=excluded.published_on,changes=excluded.changes,updated_at=now();end if;
 return jsonb_build_object('ok',true);end if;
 return private.perform_action_11(kind,payload);end $$;

create function public.claim_login_email(owner_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;begin
with jobs as (update private.security_events e set email_status='sending',email_claimed_at=now(),email_attempts=email_attempts+1 where id in (
 select id from private.security_events where user_id=owner_id and created_at>now()-interval '1 day' and email_attempts<3
 and (email_status in ('pending','failed') or email_status='sending' and email_claimed_at<now()-interval '5 minutes') order by created_at limit 5 for update skip locked) returning id,kind,device_name,platform,created_at)
select jsonb_agg(to_jsonb(jobs)) into result from jobs;return coalesce(result,'[]');end $$;
create function public.finish_login_email(event_id uuid,outcome text) returns void language plpgsql security definer set search_path='' as $$
begin update private.security_events set email_status=outcome where id=event_id and email_status='sending' and outcome in ('sent','failed','not_configured');end $$;
revoke execute on function public.claim_login_email(uuid),public.finish_login_email(uuid,text) from public,anon,authenticated;
grant execute on function public.claim_login_email(uuid),public.finish_login_email(uuid,text) to service_role;
do $$ declare f record;begin
for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname in
('allowed_11','visible_11','read_data_11','perform_action_11','content_policy','screen_post','track_post_review','publish_due_post','maintain_12') loop
execute format('revoke execute on function %s from public,anon,authenticated',f.signature);end loop;end $$;
grant execute on function private.allowed(),private.visible(uuid),private.can_read(uuid),private.post_visible(uuid),private.media_visible(text),private.read_data(text,jsonb),private.perform_action(text,jsonb) to authenticated;

-- A request can dispatch only the notifications it actually created. The
-- sender is derived from the JWT by the trigger, never accepted from clients.
alter table private.push_queue add column initiator uuid references public.profiles on delete set null;
create index push_initiator on private.push_queue(initiator) where initiator is not null;
create or replace function private.queue_push() returns trigger language plpgsql set search_path='' as $$
begin
if exists(select from public.notification_preferences p where user_id=new.recipient and enabled and (browser_push or android_push)
 and exists(select from public.push_subscriptions s where s.user_id=new.recipient and ((s.platform='browser' and p.browser_push) or (s.platform='android' and p.android_push)))) then
insert into private.push_queue(notification_id,initiator) values(new.id,auth.uid()) on conflict do nothing;end if;return new;end $$;
do $$ declare definition text;begin
definition:=pg_get_functiondef('public.claim_push_jobs(uuid)'::regprocedure);
definition:=replace(definition,'(n.actor=sender or (n.actor is null and exists','(n.actor=sender or q2.initiator=sender or (n.actor is null and exists');execute definition;end $$;

insert into private.whats_new(version,title,published_on,changes) values
('1.2','More ways to share. More control over your account.',current_date,'[
{"category":"New","text":"Share profiles with a downloadable QR code.","link":"/settings/account"},
{"category":"New","text":"Schedule up to five posts and manage pending posts.","link":"/scheduled"},
{"category":"New","text":"Trending hashtags and suggestions based on public connections.","link":"/discover"},
{"category":"New","text":"Temporary account deactivation with secure reactivation.","link":"/settings/account"},
{"category":"New","text":"Welcome tour, feedback and account security alerts.","link":"/feedback"},
{"category":"Improved","text":"Links from unapproved domains wait for moderator review before publication.","link":"/pending"}]'),
('1.1.4','A better desktop and discovery experience.','2026-12-31','[
{"category":"Improved","text":"Cloudder for Windows stays in the system tray when its window closes.","link":"/download"},
{"category":"Improved","text":"Followed hashtags and suggested accounts sit alongside your feed on wide screens.","link":"/home"},
{"category":"Fixed","text":"Verified badges stay next to the account name.","link":"/home"}]');
select private.maintain_12();
-- Remove cached aggregates immediately on privacy/removal changes. Refill is
-- handled by the existing worker, never by a page view.
create function private.invalidate_trends() returns trigger language plpgsql security definer set search_path='' as $$
begin update private.discovery_cache set trends='[]',refreshed_at=null where singleton;return null;end $$;
create trigger trends_privacy after update of is_private,deactivated_at,banned,deleting on public.profiles for each statement execute function private.invalidate_trends();
create trigger trends_profile_removed after delete on public.profiles for each statement execute function private.invalidate_trends();
create trigger trends_post_removed after delete or update of body on public.posts for each statement execute function private.invalidate_trends();
revoke execute on function private.invalidate_trends() from public,anon,authenticated;
-- One bounded SQL worker, with no external service or browser polling.
-- PGlite has no pg_cron; the hosted platform does.
do $$ begin
if exists(select from pg_available_extensions where name='pg_cron') then
create extension if not exists pg_cron;
perform cron.schedule('cloudder-maintain-12','* * * * *','select private.maintain_12()');end if;end $$;
