-- Cloudder v1.1.5. Additive changes; existing content and update logs are untouched.
alter table public.profiles drop constraint profiles_bio_check;
alter table public.profiles add constraint profiles_bio_check check(char_length(bio)<=500);
alter table public.profiles
 add column profile_status text not null default '' check(char_length(profile_status)<=25),
 add column youtube_url text not null default '',
 add column twitch_url text not null default '';

-- Parse the authority as a complete component. No credentials, escaped hosts,
-- backslashes, whitespace, nonstandard ports, or lookalike/subdomain matches.
create function private.valid_social_url(value text,platform text) returns boolean language plpgsql immutable set search_path='' as $$
declare parts text[];host text;begin
 if value='' then return true;end if;
 if value is null or length(value)>2048 or value ~ '[[:space:]\\[:cntrl:]<>"{}|^`]' or value ~ '%(?![0-9a-fA-F]{2})' then return false;end if;
 parts:=regexp_match(value,'^https?://([^/?#]+)([/?#].*)?$','i');
 if parts is null then return false;end if;
 host:=lower(parts[1]);
 return case platform when 'youtube' then host=any(array['youtube.com','www.youtube.com','m.youtube.com','youtu.be'])
 when 'twitch' then host=any(array['twitch.tv','www.twitch.tv']) else false end;
end $$;
alter table public.profiles add constraint youtube_url_valid check(private.valid_social_url(youtube_url,'youtube')),
 add constraint twitch_url_valid check(private.valid_social_url(twitch_url,'twitch'));

alter table public.comments add column parent_comment_id uuid references public.comments(id) on delete cascade;
create index comments_parent on public.comments(parent_comment_id,created_at,id) where parent_comment_id is not null;
create function private.check_reply_parent() returns trigger language plpgsql set search_path='' as $$
declare parent public.comments;begin
 if tg_op='UPDATE' and (new.post_id,new.author,new.parent_comment_id) is distinct from (old.post_id,old.author,old.parent_comment_id) then
  raise exception 'A comment cannot be moved.';end if;
 if new.parent_comment_id is not null then
  select * into parent from public.comments where id=new.parent_comment_id for key share;
  if not found or parent.parent_comment_id is not null or parent.post_id<>new.post_id or new.id=parent.id then
   raise exception 'Replies must belong to a top-level comment on the same post.';end if;
 end if;return new;
end $$;
create trigger check_reply_parent before insert or update on public.comments for each row execute function private.check_reply_parent();
create function private.comment_visible(cid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.comments c where c.id=cid and private.post_visible(c.post_id) and private.visible(c.author)
 and (c.parent_comment_id is null or exists(select from public.comments p where p.id=c.parent_comment_id and private.visible(p.author))))
$$;
alter policy read_comments on public.comments using ((select private.allowed()) and private.comment_visible(id));

create table public.post_collaborators(
 post_id uuid not null references public.posts(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','accepted','declined','removed')),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 primary key(post_id,user_id));
create index collaborators_user on public.post_collaborators(user_id,status,post_id);
alter table public.post_collaborators enable row level security;
revoke all on public.post_collaborators from public,anon,authenticated;
grant select on public.post_collaborators to authenticated;
create policy read_collaborators on public.post_collaborators for select to authenticated using (
 (select private.allowed()) and private.post_visible(post_id) and private.visible(user_id)
 and (status='accepted' or user_id=(select auth.uid()) or exists(select from public.posts p where p.id=post_id and p.author=(select auth.uid()))));

create function private.user_can_read(viewer uuid,owner_id uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select from public.profiles p where p.id=owner_id and not p.deleting and p.deactivated_at is null and not private.ban_active(p.banned,p.ban_until)
 and not exists(select from public.blocks where (blocker=viewer and blocked=owner_id) or (blocker=owner_id and blocked=viewer))
 and (viewer=owner_id or not p.is_private or exists(select from public.follows where follower=viewer and following=owner_id)))
$$;
create function private.check_collaborator() returns trigger language plpgsql set search_path='' as $$
declare owner_id uuid;begin
 if tg_op='UPDATE' and (new.post_id,new.user_id) is distinct from (old.post_id,old.user_id) then raise exception 'An invitation cannot be moved.';end if;
 -- Serialize every seat allocation, even when two different accounts respond.
 select author into owner_id from public.posts where id=new.post_id for update;
 if not found or owner_id=new.user_id then raise exception 'Choose another collaborator.';end if;
 if new.status in ('pending','accepted') then
  if not private.user_can_read(new.user_id,owner_id) or not private.user_can_read(owner_id,new.user_id) then raise exception 'Both accounts must be able to view one another.';end if;
  if (select count(*) from public.post_collaborators where post_id=new.post_id and user_id<>new.user_id and status in ('pending','accepted'))>=3 then
   raise exception 'A post supports up to three collaborators, including pending invitations.';end if;
 end if;return new;
end $$;
create trigger check_collaborator before insert or update on public.post_collaborators for each row execute function private.check_collaborator();
create function private.remove_blocked_collaborations() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.post_collaborators c set status='removed',updated_at=now() from public.posts p where p.id=c.post_id and c.status in ('pending','accepted')
 and ((p.author=new.blocker and c.user_id=new.blocked) or (p.author=new.blocked and c.user_id=new.blocker));
 return new;
end $$;
create trigger remove_blocked_collaborations after insert on public.blocks for each row execute function private.remove_blocked_collaborations();

-- Extend the existing API layers, retaining moderation/session/maintenance rules.
do $$declare definition text;begin
 execute replace(pg_get_functiondef('private.read_data(text,jsonb)'::regprocedure),'FUNCTION private.read_data(', 'FUNCTION private.read_data_115_base(');
 execute replace(pg_get_functiondef('private.perform_action(text,jsonb)'::regprocedure),'FUNCTION private.perform_action(', 'FUNCTION private.perform_action_115_base(');
 execute replace(pg_get_functiondef('private.post_data(public.posts)'::regprocedure),'FUNCTION private.post_data(', 'FUNCTION private.post_data_115_base(');
 -- The original comment command still performs rate limits, duplicate checks,
 -- comment restrictions, AutoMod and mentions. Only its relationship/notice changes.
 definition:=pg_get_functiondef('private.perform_action_v1(text,jsonb)'::regprocedure);
 if position('insert into public.comments(post_id,author,body)' in definition)=0 then raise exception 'Unexpected comment command; review migration before applying.';end if;
 definition:=replace(definition,'insert into public.comments(post_id,author,body) values(target,me,content)',
  'insert into public.comments(post_id,author,body,parent_comment_id) values(target,me,content,nullif(payload->>''parent_comment_id'','''')::uuid)');
 definition:=replace(definition,'perform private.notify(item.author,me,''comments'',''commented on your post.'',target,cid);',
  'if nullif(payload->>''parent_comment_id'','''') is null then perform private.notify(item.author,me,''comments'',''commented on your post.'',target,cid); else perform private.notify((select author from public.comments where id=(payload->>''parent_comment_id'')::uuid),me,''comments'',''replied to your comment.'',target,cid); end if;');
 execute definition;
 definition:=pg_get_functiondef('private.mentions(text,uuid,uuid)'::regprocedure);
 if position('if not exists(select from public.notifications where recipient=dest' in definition)=0 then raise exception 'Unexpected mentions command; review migration before applying.';end if;
 definition:=replace(definition,'if not exists(select from public.notifications where recipient=dest',
  'if not exists(select from public.notifications n join public.comments r on r.id=n.comment_id where n.recipient=dest and n.comment_id=cid and n.category=''comments'' and r.parent_comment_id is not null) and not exists(select from public.notifications where recipient=dest');
 execute definition;
end $$;
create or replace function private.post_data(p public.posts) returns jsonb language sql stable set search_path='' as $$
 select private.post_data_115_base(p)||jsonb_build_object(
 'comments',(select count(*) from public.comments where post_id=p.id and private.comment_visible(id)),
 'collaborators',coalesce((select jsonb_agg(private.person(c.user_id) order by c.created_at,c.user_id) from public.post_collaborators c
 where c.post_id=p.id and c.status='accepted' and private.visible(c.user_id) and private.user_can_read(c.user_id,p.author)),'[]'))
$$;

create or replace function private.read_data(section text,filters jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid();pid uuid:=(filters->>'post')::uuid;uid uuid;result jsonb;
 offset_rows int:=greatest(0,least(coalesce((filters->>'page')::int,0),100000))*12;
 q text:=left(trim(coalesce(filters->>'q','')),120);date_from timestamptz;date_until timestamptz;begin
 if not private.allowed() then return private.read_data_115_base(section,filters);end if;
 if section='profile_posts' then
  select id into uid from public.profiles where username=lower(filters->>'username') and private.can_read(id);
  select jsonb_agg(private.post_data(t.p)||jsonb_build_object('pinned',false) order by (t.p).created_at desc,(t.p).id) into result from (
   select p from public.posts p where uid is not null and private.post_visible(p.id) and (p.author=uid or exists(
    select from public.post_collaborators c where c.post_id=p.id and c.user_id=uid and c.status='accepted' and private.user_can_read(uid,p.author)))
   and not exists(select from public.pinned_posts pin where pin.user_id=uid and pin.post_id=p.id)
   order by p.created_at desc,p.id limit 13 offset offset_rows)t;
  return coalesce(result,'[]');
 elsif section in ('comments','replies') then
  if section='replies' and not exists(select from public.comments c where c.id=(filters->>'parent')::uuid and c.post_id=pid and c.parent_comment_id is null and private.comment_visible(c.id)) then return '[]';end if;
  select jsonb_agg(to_jsonb(c)||jsonb_build_object('user',private.person(c.author),'reply_count',
   (select count(*) from public.comments r where r.parent_comment_id=c.id and private.comment_visible(r.id))) order by case when section='comments' then c.created_at end desc,c.created_at,c.id) into result from (
   select * from public.comments c where c.post_id=pid and private.comment_visible(c.id) and
   (case when section='comments' then c.parent_comment_id is null else c.parent_comment_id=(filters->>'parent')::uuid end)
   order by case when section='comments' then c.created_at end desc,c.created_at,c.id limit 13 offset offset_rows)c;
  return coalesce(result,'[]');
 elsif section='collaboration_candidates' then
  if q='' then return '[]';end if;
  if pid is not null and not exists(select from public.posts where id=pid and author=me and private.post_visible(id)) then return '[]';end if;
  select jsonb_agg(private.person(u.id) order by u.username) into result from (select id,username from public.profiles
   where id<>me and private.visible(id) and private.user_can_read(me,id) and private.user_can_read(id,me)
   and position(lower(ltrim(q,'@')) in lower(username||' '||display_name))>0
   and (pid is null or not exists(select from public.post_collaborators where post_id=pid and user_id=profiles.id and status in ('pending','accepted')))
   order by username limit 13 offset offset_rows)u;return coalesce(result,'[]');
 elsif section='collaboration_members' then
  if not exists(select from public.posts where id=pid and author=me and private.post_visible(id)) then return '[]';end if;
  select jsonb_agg(jsonb_build_object('user',private.person(c.user_id),'status',c.status) order by c.created_at,c.user_id) into result
   from public.post_collaborators c where c.post_id=pid and c.status in ('pending','accepted') and private.visible(c.user_id);return coalesce(result,'[]');
 elsif section='collaboration_invites' then
  select jsonb_agg(jsonb_build_object('post_id',p.id,'body',left(p.body,180),'user',private.person(p.author)) order by c.created_at,c.post_id) into result from (
   select * from public.post_collaborators c where c.user_id=me and c.status='pending' and private.post_visible(c.post_id)
   order by c.created_at,c.post_id limit 13 offset offset_rows)c join public.posts p on p.id=c.post_id;return coalesce(result,'[]');
 elsif section in ('search','discover') and (nullif(filters->>'date_from','') is not null or nullif(filters->>'date_until','') is not null) then
  if coalesce(filters->>'date_from','') !~ '^\d{4}-\d{2}-\d{2}T' or coalesce(filters->>'date_until','') !~ '^\d{4}-\d{2}-\d{2}T' then raise exception 'Choose a complete date or range.';end if;
  date_from:=(filters->>'date_from')::timestamptz;date_until:=(filters->>'date_until')::timestamptz;
  if not isfinite(date_from) or not isfinite(date_until) or date_until<=date_from then raise exception 'The end date must be on or after the start date.';end if;
  select jsonb_agg(private.post_data(t.p) order by t.score desc,(t.p).created_at desc,(t.p).id) into result from (
   select p,case when filters->>'order'='popular' then
    (select count(*) from public.reactions where post_id=p.id and kind<>'dislike' and private.visible(user_id))+
    (select count(*) from public.comments where post_id=p.id and private.comment_visible(id)) else 0 end score
   from public.posts p join public.profiles a on a.id=p.author where private.post_visible(p.id)
   and (section<>'discover' or not a.is_private) and p.created_at>=date_from and p.created_at<date_until
   and (coalesce(filters->>'category','')='' or p.category=filters->>'category')
   and (coalesce(filters->>'format','')='' or ((filters->>'format'='images')=exists(select from public.post_images where post_id=p.id)))
   and (q='' or case when left(q,1)='#' then p.tags @> array[lower(substr(q,2))] else position(lower(q) in lower(p.body))>0 end)
   order by score desc,p.created_at desc,p.id limit 13 offset offset_rows)t;return coalesce(result,'[]');
 end if;
 result:=private.read_data_115_base(section,filters);
 if section='profile' and result is not null and coalesce((result->>'can_read')::boolean,false) then
  select result||jsonb_build_object('profile_status',profile_status,'youtube_url',youtube_url,'twitch_url',twitch_url) into result
   from public.profiles where id=(result->>'id')::uuid;
 end if;return result;
end $$;

create or replace function private.perform_action(kind text,payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();target uuid:=(payload->>'id')::uuid;pid uuid;uid uuid:=(payload->>'user_id')::uuid;
 parent public.comments;item public.posts;invite public.post_collaborators;result jsonb;policy jsonb;
 content text:=trim(coalesce(payload->>'body',''));begin
 if kind='post' and jsonb_array_length(coalesce(payload->'collaborators','[]'))>0 then
  if jsonb_array_length(payload->'collaborators')>3 then raise exception 'Choose up to three collaborators.';end if;
  result:=private.perform_action_115_base(kind,payload);
  if result ? 'error' then return result;end if;
  for uid in select value::uuid from jsonb_array_elements_text(payload->'collaborators') loop
   perform private.perform_action('invite_collaborator',jsonb_build_object('id',result->>'id','user_id',uid));
  end loop;return result;
 end if;
 if kind not in ('profile','comment','edit_comment','invite_collaborator','accept_collaboration','decline_collaboration','remove_collaborator','leave_collaboration') then
  return private.perform_action_115_base(kind,payload);end if;
 if not private.allowed() then raise exception 'Access denied. Please check your session.';end if;
 perform 1 from public.profiles where id=me for update;
 if kind='profile' then
  if not private.valid_social_url(trim(coalesce(payload->>'youtube_url','')),'youtube') or not private.valid_social_url(trim(coalesce(payload->>'twitch_url','')),'twitch') then
   raise exception 'Use a valid YouTube or Twitch HTTP(S) URL from the supported platform.';end if;
  policy:=private.content_policy(coalesce(payload->>'profile_status',''));
  if policy->>'state'<>'published' then raise exception 'Your status must pass the existing word and link filters.';end if;
  result:=private.perform_action_115_base(kind,payload);
  if result ? 'error' then return result;end if;
  update public.profiles set profile_status=trim(coalesce(payload->>'profile_status','')),youtube_url=trim(coalesce(payload->>'youtube_url','')),twitch_url=trim(coalesce(payload->>'twitch_url','')) where id=me;
  return result;
 elsif kind='comment' then
  if nullif(payload->>'parent_comment_id','') is not null then
   select * into parent from public.comments where id=(payload->>'parent_comment_id')::uuid for key share;
   if not found or parent.post_id<>target or parent.parent_comment_id is not null or not private.comment_visible(parent.id) then raise exception 'Parent comment unavailable.';end if;
  end if;
  return private.perform_action_115_base(kind,payload);
 elsif kind='edit_comment' then
  select * into parent from public.comments where id=target and author=me and private.comment_visible(id) for update;
  if not found then raise exception 'Comment unavailable.';end if;
  select * into item from public.posts where id=parent.post_id for share;
  if item.author<>me and (item.comments_mode='off' or (item.comments_mode='followers' and not exists(select from public.follows where follower=me and following=item.author))) then raise exception 'Comments are restricted.';end if;
  if content=parent.body then return jsonb_build_object('ok',true);end if;
  policy:=private.content_policy(content);
  if policy->>'state'<>'published' then raise exception 'Comments can only contain approved links and must pass the word filter.';end if;
  if (select count(*) from private.activity a where user_id=me and a.kind in ('comment','edit_comment') and created_at>now()-interval '1 hour') >= (select comments_hour from private.moderation)
   or (select count(*) from private.activity where user_id=me and created_at>now()-interval '1 minute')>=40 then raise exception 'Too many attempts. Please try again later.';end if;
  if content ~* '(javascript|data|vbscript|file):|([[:alnum:]])\2{12,}|(https?://[^[:space:]]+[[:space:]]*){5}' or (select count(*) from regexp_matches(content,'https?://','gi'))>6 then raise exception 'This text contains a blocked link or looks like spam.';end if;
  if exists(select from public.comments where id<>target and author=me and created_at>now()-interval '1 hour' and lower(regexp_replace(body,'\s+','','g'))=lower(regexp_replace(content,'\s+','','g'))) then raise exception 'You already shared this recently.';end if;
  update public.comments set body=content where id=target and author=me;
  insert into private.activity(user_id,kind) values(me,'edit_comment');return jsonb_build_object('ok',true);
 end if;
 pid:=target;
 select * into item from public.posts where id=pid for update;
 if not found or not (private.post_visible(pid) or (kind in ('invite_collaborator','remove_collaborator') and item.author=me)
  or (kind='leave_collaboration' and exists(select from public.post_collaborators where post_id=pid and user_id=me))) then raise exception 'Post unavailable.';end if;
 if kind in ('invite_collaborator','remove_collaborator') and item.author<>me then raise exception 'Only the original author can manage collaborators.';end if;
 if kind='invite_collaborator' then
  if uid=me or uid is null or not private.visible(uid) then raise exception 'Choose another collaborator.';end if;
  if exists(select from public.post_collaborators where post_id=pid and user_id=uid and status in ('pending','accepted')) then return jsonb_build_object('ok',true);end if;
  if (select count(*) from private.activity a where user_id=me and a.kind='invite_collaborator' and created_at>now()-interval '1 hour')>=30 then raise exception 'Too many invitations. Try again later.';end if;
  insert into public.post_collaborators(post_id,user_id) values(pid,uid) on conflict(post_id,user_id) do update set status='pending',created_at=now(),updated_at=now();
  insert into private.activity(user_id,kind) values(me,'invite_collaborator');
  if item.publication_state='published' then perform private.notify(uid,me,'account','invited you to collaborate on a post.',pid);end if;
 elsif kind in ('accept_collaboration','decline_collaboration') then
  select * into invite from public.post_collaborators where post_id=pid and user_id=me for update;
  if not found then raise exception 'Invitation unavailable.';end if;
  if invite.status<>'pending' then return jsonb_build_object('ok',true);end if;
  update public.post_collaborators set status=case when kind='accept_collaboration' then 'accepted' else 'declined' end,updated_at=now() where post_id=pid and user_id=me;
  perform private.notify(item.author,me,'account',case when kind='accept_collaboration' then 'accepted your collaboration invitation.' else 'declined your collaboration invitation.' end,pid);
 else
  update public.post_collaborators set status='removed',updated_at=now() where post_id=pid and user_id=case when kind='leave_collaboration' then me else uid end and status in ('pending','accepted');
 end if;
 return jsonb_build_object('ok',true,'dispatch_push',exists(select from private.push_queue where initiator=me and claimed_at is null));
end $$;
create function private.notify_published_collaborations() returns trigger language plpgsql set search_path='' as $$
declare dest uuid;begin
 if new.publication_state='published' and old.publication_state<>'published' then
  for dest in select user_id from public.post_collaborators where post_id=new.id and status='pending' loop
   if not exists(select from public.notifications where recipient=dest and actor=new.author and post_id=new.id and details='invited you to collaborate on a post.') then
    perform private.notify(dest,new.author,'account','invited you to collaborate on a post.',new.id);end if;
  end loop;
 end if;return new;
end $$;
create trigger notify_published_collaborations after update of publication_state on public.posts for each row execute function private.notify_published_collaborations();
revoke all on function private.notify_published_collaborations() from public,anon,authenticated;

-- A stable client-generated upload ID makes retries after a lost response safe.
-- Only the server can inspect checksums and completed upload paths.
create function public.completed_upload(owner_id uuid,upload_path text,checksum text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from private.media m join storage.objects o on o.bucket_id='cloudder' and o.name=m.path
 where m.owner_id=$1 and m.path=$2 and m.checksum=$3)
$$;
revoke all on function public.completed_upload(uuid,text,text) from public,anon,authenticated;
grant execute on function public.completed_upload(uuid,text,text) to service_role;
revoke all on function private.valid_social_url(text,text),private.check_reply_parent(),private.user_can_read(uuid,uuid),private.check_collaborator(),
 private.remove_blocked_collaborations(),private.read_data_115_base(text,jsonb),private.perform_action_115_base(text,jsonb),private.post_data_115_base(public.posts) from public,anon,authenticated;
revoke all on function private.comment_visible(uuid) from public,anon,authenticated;
grant execute on function private.comment_visible(uuid) to authenticated;
