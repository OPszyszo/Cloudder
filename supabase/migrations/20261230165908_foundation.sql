-- API roles have no direct write privileges. Mutations run through checked commands.
create schema if not exists private;
revoke all on schema private from public,anon,authenticated;
grant usage on schema private to authenticated,anon;
create extension if not exists pg_trgm with schema extensions;
create table private.registrations(singleton boolean primary key default true check(singleton), total bigint not null default 0);
insert into private.registrations default values;
create table public.profiles(
 id uuid primary key references auth.users on delete cascade,
 username text unique not null check(username ~ '^[a-z0-9_]{3,24}$'),
 display_name text not null check(char_length(trim(display_name)) between 1 and 64),
 bio text not null default '' check(char_length(bio)<=300), avatar text,
 is_private boolean not null default false, banned boolean not null default false,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index profiles_search on public.profiles using gin ((username||' '||display_name) extensions.gin_trgm_ops);
create index profiles_date on public.profiles(created_at desc);
create table public.roles(name text primary key check(name in ('admin','moderator')));
insert into public.roles values ('admin'),('moderator');
create table public.user_roles(user_id uuid references public.profiles on delete cascade,role text references public.roles,created_at timestamptz not null default now(),primary key(user_id,role));
create index roles_lookup on public.user_roles(role);
create table public.badges(
 name text primary key, description text not null check(length(description) between 1 and 240), icon text,
 managed boolean not null, updated_at timestamptz not null default now());
insert into public.badges(name,description,managed) values
 ('Verified','Authenticity confirmed by a Cloudder administrator.',true),('Moderator','Helps review reports and keep Cloudder safe.',false),
 ('MEMBER','A registered member of Cloudder.',false),('OG','One of the first 20 people to join Cloudder.',false);
create table public.user_badges(user_id uuid references public.profiles on delete cascade,badge text references public.badges,created_at timestamptz not null default now(),primary key(user_id,badge));
create index badge_lookup on public.user_badges(badge);
create table public.maintenance_settings(
 singleton boolean primary key default true check(singleton), enabled boolean not null default false,
 starts_at timestamptz, ends_at timestamptz, announcement text not null default '' check(length(announcement)<=600),
 updated_at timestamptz not null default now(), check(ends_at is null or starts_at is null or ends_at>starts_at));
insert into public.maintenance_settings default values;
create table private.moderation(
 singleton boolean primary key default true check(singleton), posts_hour int not null default 12 check(posts_hour between 1 and 120),
 comments_hour int not null default 60 check(comments_hour between 1 and 500),
 blocked_domains text[] not null default array['bit.ly','tinyurl.com','is.gd','grabify.link','iplogger.org'],
 max_mb int not null default 10 check(max_mb between 1 and 10));
insert into private.moderation default values;
create table public.posts(
 id uuid primary key default gen_random_uuid(), author uuid not null references public.profiles on delete cascade,
 body text not null default '' check(length(body)<=5000), category text not null default 'General' check(category in ('General','Art','Photography','Nature','Technology','Culture','Sports','Travel','Food','Science')),
 comments_mode text not null default 'everyone' check(comments_mode in ('everyone','followers','off')),
 tags text[] not null default '{}',created_at timestamptz not null default now(), edited_at timestamptz);
create index posts_author on public.posts(author,created_at desc);
create index posts_date on public.posts(created_at desc,id);
create index posts_search on public.posts using gin(body extensions.gin_trgm_ops);
create index posts_tags on public.posts using gin(tags);
create table public.post_images(
 post_id uuid references public.posts on delete cascade, path text unique not null, position smallint check(position between 1 and 4),primary key(post_id,position));
create table public.comments(
 id uuid primary key default gen_random_uuid(),post_id uuid not null references public.posts on delete cascade,
 author uuid not null references public.profiles on delete cascade,body text not null check(length(trim(body)) between 1 and 1500),created_at timestamptz not null default now());
create index comments_post on public.comments(post_id,created_at,id);
create index comments_author on public.comments(author,created_at desc);
create table public.reactions(post_id uuid references public.posts on delete cascade,user_id uuid references public.profiles on delete cascade,
 kind text not null check(kind in ('like','love','insightful','dislike')),created_at timestamptz not null default now(),primary key(post_id,user_id));
create index reactions_user on public.reactions(user_id);
create table public.follows(follower uuid references public.profiles on delete cascade,following uuid references public.profiles on delete cascade,
 created_at timestamptz not null default now(), primary key(follower,following),check(follower<>following));
create index follows_incoming on public.follows(following,follower);
create table public.follow_requests(requester uuid references public.profiles on delete cascade,recipient uuid references public.profiles on delete cascade,
 created_at timestamptz not null default now(),primary key(requester,recipient),check(requester<>recipient));
create index requests_incoming on public.follow_requests(recipient,requester);
create table public.blocks(blocker uuid references public.profiles on delete cascade,blocked uuid references public.profiles on delete cascade,
 created_at timestamptz not null default now(),primary key(blocker,blocked),check(blocker<>blocked));
create index blocks_incoming on public.blocks(blocked,blocker);
create table public.notification_preferences(user_id uuid primary key references public.profiles on delete cascade,
 likes boolean not null default true,reactions boolean not null default true,comments boolean not null default true,
 followers boolean not null default true,mentions boolean not null default true,account boolean not null default true);
create table public.notifications(id uuid primary key default gen_random_uuid(),recipient uuid not null references public.profiles on delete cascade,
 actor uuid references public.profiles on delete cascade, category text not null check(category in ('likes','reactions','comments','followers','mentions','account')),
 details text not null,post_id uuid references public.posts on delete cascade,comment_id uuid references public.comments on delete cascade,
 seen boolean not null default false,created_at timestamptz not null default now());
create index notify_incoming on public.notifications(recipient,created_at desc);
create index notify_actor on public.notifications(actor);
create index notify_post on public.notifications(post_id);
create index notify_comment on public.notifications(comment_id);
create table public.reports(id uuid primary key default gen_random_uuid(),reporter uuid references public.profiles on delete set null,
 target_type text not null check(target_type in ('profile','user','post','comment')),target_id uuid not null,
 reason text not null check(reason in ('Spam','AI-generated content','Harassment','Hate speech','Inappropriate content','Impersonation','Misleading content','Other')),
 details text not null default '' check(length(details)<=1000),status text not null default 'open' check(status in ('open','resolved','dismissed')),
 reviewed_by uuid references public.profiles on delete set null, created_at timestamptz not null default now(), reviewed_at timestamptz);
create unique index reports_once on public.reports(reporter,target_type,target_id) where status='open';
create index reports_reporter on public.reports(reporter);
create index reports_reviewer on public.reports(reviewed_by);
create index reports_queue on public.reports(status,created_at);
create table private.activity(user_id uuid references public.profiles on delete cascade,kind text not null,created_at timestamptz not null default now(),suspicious boolean default false);
create index activity_user on private.activity(user_id,created_at desc);
create index activity_recent on private.activity(created_at);
create table private.media(path text primary key,owner_id uuid references public.profiles on delete set null,purpose text not null check(purpose in ('post','avatar','badge')),created_at timestamptz not null default now());
create index media_owner on private.media(owner_id);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('cloudder','cloudder',false,10485760,array['image/jpeg','image/png','image/webp']);

do $$ declare t text;begin
 foreach t in array array['profiles','posts','post_images','comments','reactions','follows','follow_requests','blocks','notification_preferences','notifications','badges','user_badges','user_roles','roles','reports','maintenance_settings'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 end loop;
end $$;
alter table private.media enable row level security;
alter table private.activity enable row level security;
alter table private.moderation enable row level security;
alter table private.registrations enable row level security;

create function private.status_info() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('active',enabled and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now()),
 'announcement',case when enabled and (ends_at is null or ends_at>now()) then announcement else '' end,
 'starts_at',case when enabled then starts_at end,'ends_at',case when enabled then ends_at end,
 'updated_at',greatest(updated_at,case when enabled and starts_at<=now() then starts_at end,case when enabled and ends_at<=now() then ends_at end))
 from public.maintenance_settings where singleton
$$;
create function public.service_status() returns jsonb language sql stable security invoker set search_path='' as $$ select private.status_info() $$;
create function private.has_role(r text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.user_roles where user_id=auth.uid() and role=r)
$$;
create function private.allowed() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and not banned)
 and exists(select 1 from auth.sessions where id=(auth.jwt()->>'session_id')::uuid and user_id=auth.uid())
 and (private.has_role('admin') or not (private.status_info()->>'active')::boolean)
$$;
create function private.visible(u uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=u and not banned) and not exists(select 1 from public.blocks where (blocker=auth.uid() and blocked=u) or (blocker=u and blocked=auth.uid()))
$$;
create function private.can_read(u uuid) returns boolean language sql stable security definer set search_path='' as $$
 select u=auth.uid() or (private.visible(u) and (exists(select 1 from public.profiles where id=u and not is_private) or exists(select 1 from public.follows where following=u and follower=auth.uid())))
$$;
create function private.post_visible(p uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.posts where id=p and private.can_read(author))
$$;
create function private.media_visible(key text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.badges where icon=key) or exists(select 1 from public.profiles where avatar=key and (private.visible(id) or private.has_role('admin')))
 or exists(select 1 from public.post_images where path=key and (private.post_visible(post_id) or private.has_role('admin') or (private.has_role('moderator') and exists(select 1 from public.reports r where r.target_type='post' and r.target_id=post_id and r.status='open'))))
$$;
create policy cloudder_download on storage.objects for select to authenticated using (bucket_id='cloudder' and (select private.allowed()) and private.media_visible(name));
-- No client can write storage directly. An authenticated Edge Function checks file contents first.
grant select on public.posts,public.post_images,public.comments,public.notification_preferences,public.blocks,public.follow_requests,public.reactions,public.badges to authenticated;
create policy read_posts on public.posts for select to authenticated using ((select private.allowed()) and private.can_read(author));
create policy read_post_images on public.post_images for select to authenticated using ((select private.allowed()) and private.post_visible(post_id));
create policy read_comments on public.comments for select to authenticated using ((select private.allowed()) and private.post_visible(post_id) and private.visible(author));
create policy own_preferences on public.notification_preferences for select to authenticated using ((select private.allowed()) and user_id=(select auth.uid()));
create policy own_blocks on public.blocks for select to authenticated using ((select private.allowed()) and blocker=(select auth.uid()));
create policy own_requests on public.follow_requests for select to authenticated using ((select private.allowed()) and (requester=(select auth.uid()) or recipient=(select auth.uid())));
create policy own_reactions on public.reactions for select to authenticated using ((select private.allowed()) and user_id=(select auth.uid()) and private.post_visible(post_id));
create policy read_badges on public.badges for select to authenticated using ((select private.allowed()));

create function private.on_join() returns trigger language plpgsql security definer set search_path='' as $$
declare n bigint; handle text:=lower(new.raw_user_meta_data->>'username');begin
 update private.registrations set total=total+1 where singleton returning total into n;
 if handle is null or handle !~ '^[a-z0-9_]{3,24}$' or exists(select from public.profiles where username=handle) then handle:='member_'||substr(replace(new.id::text,'-',''),1,16);end if;
 insert into public.profiles(id,username,display_name,created_at) values(new.id,handle,handle,new.created_at);
 insert into public.notification_preferences(user_id) values(new.id);
 insert into public.user_badges(user_id,badge) values(new.id,'MEMBER');
 if n<=20 then insert into public.user_badges(user_id,badge) values(new.id,'OG');end if;
 insert into public.notifications(recipient,category,details) values(new.id,'account','Welcome to Cloudder. Review your profile and privacy settings.');
 return new;
end $$;
create trigger cloudder_join after insert on auth.users for each row execute function private.on_join();
create function private.role_badge() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op<>'INSERT' and old.role='moderator' then delete from public.user_badges where user_id=old.user_id and badge='Moderator';end if;
 if tg_op<>'DELETE' and new.role='moderator' then insert into public.user_badges(user_id,badge) values(new.user_id,'Moderator') on conflict do nothing;end if;
 return null;
end $$;
create trigger role_badge after insert or update or delete on public.user_roles for each row execute function private.role_badge();
revoke execute on all functions in schema private from public,anon,authenticated;
revoke execute on function public.service_status() from public;
grant execute on function private.status_info(),public.service_status() to anon,authenticated;
grant execute on function private.allowed(),private.can_read(uuid),private.visible(uuid),private.post_visible(uuid),private.media_visible(text) to authenticated;
