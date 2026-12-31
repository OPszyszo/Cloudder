create table private.admin_messages (
 id uuid primary key,
 created_by uuid references public.profiles(id) on delete set null,
 title text not null check(char_length(title) between 1 and 100 and title=btrim(title)),
 body text not null check(char_length(body) between 1 and 2000 and body=btrim(body)),
 audience text not null check(audience in ('one','all')),
 recipient_id uuid references public.profiles(id) on delete set null,
 created_at timestamptz not null default now(),
 last_recipient uuid,
 sent_count integer not null default 0 check(sent_count>=0),
 completed_at timestamptz
);
create index admin_messages_date on private.admin_messages(created_at desc,id desc);
create index admin_messages_author on private.admin_messages(created_by);
create index admin_messages_recipient on private.admin_messages(recipient_id) where recipient_id is not null;
alter table private.admin_messages enable row level security;
revoke all on private.admin_messages from public,anon,authenticated;
create policy api_only on private.admin_messages for all to anon,authenticated using(false) with check(false);
alter table public.notifications add column admin_message_id uuid references private.admin_messages(id) on delete cascade;
create unique index notification_admin_message on public.notifications(admin_message_id,recipient) where admin_message_id is not null;

-- At most 25 recipients per transaction, without loading a user list in a client.
-- The row lock, caller-owned request ID and unique index make retries safe.
create function private.deliver_admin_message(message_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare m private.admin_messages;last_id uuid;delivered integer:=0;begin
 if not private.allowed() or not private.has_role('admin') then raise exception 'Administrator permission required.';end if;
 select * into m from private.admin_messages where id=message_id and created_by=auth.uid() for update;
 if not found then raise exception 'Message unavailable.';end if;
 if m.completed_at is null then
  with recipients as materialized (
   select p.id from public.profiles p where not p.deleting and p.deactivated_at is null and not private.ban_active(p.banned,p.ban_until)
    and p.created_at<=m.created_at and (m.audience='all' or p.id=m.recipient_id)
    and (m.last_recipient is null or p.id>m.last_recipient) order by p.id limit 25
  ), inserted as (
   insert into public.notifications(recipient,category,details,admin_message_id)
    select id,'account',m.title,m.id from recipients on conflict do nothing returning id
  ) select (select id from recipients order by id desc limit 1),(select count(*)::integer from inserted) into last_id,delivered;
  update private.admin_messages set last_recipient=coalesce(last_id,m.last_recipient),sent_count=sent_count+delivered where id=m.id;
  if last_id is null or m.audience='one' or not exists(
   select from public.profiles p where not p.deleting and p.deactivated_at is null and not private.ban_active(p.banned,p.ban_until)
    and p.created_at<=m.created_at and p.id>last_id
  ) then update private.admin_messages set completed_at=now() where id=m.id;end if;
 end if;
 select * into m from private.admin_messages where id=message_id;
 return jsonb_build_object('id',m.id,'sent_count',m.sent_count,'complete',m.completed_at is not null,'dispatch_push',delivered>0);
end $$;
-- The user explicitly requested the v1.1.4 changelog after the prior release.
-- Preserve earlier versions; refresh only this version's entry.
do $$
declare release_changes jsonb:='[
 {"category":"New","text":"Administrators can send custom system notifications to one user or all active users, with a preview and delivery history.","link":"/notifications"},
 {"category":"New","text":"New accounts can set up a photo, name, bio and follows before entering Home.","link":"/home"},
 {"category":"New","text":"Share or download a profile QR code with the icon beside @username."},
 {"category":"New","text":"Schedule up to five posts and manage scheduled or pending posts.","link":"/scheduled"},
 {"category":"New","text":"Temporarily deactivate your account and reactivate it when you return.","link":"/settings/account"},
 {"category":"New","text":"Discover trending hashtags and account suggestions alongside your feed.","link":"/discover"},
 {"category":"New","text":"Send private feedback from Settings and receive account sign-in alerts in Notifications.","link":"/settings/feedback"},
 {"category":"Improved","text":"Settings have a clearer section menu, while Home and Discover use individual post cards.","link":"/settings"},
 {"category":"Fixed","text":"Warning notifications open their reason and date in a dedicated screen.","link":"/notifications"},
 {"category":"Fixed","text":"Active Sessions groups repeated sign-ins from the same installation.","link":"/settings/security"},
 {"category":"Fixed","text":"Pin labels appear only on profiles. Verified stays beside the name, and the 3+ badge button opens the full list."},
 {"category":"Fixed","text":"Dates and version numbers are no longer treated as links by moderation."},
 {"category":"Improved","text":"Windows and Android downloads both report version 1.1.4. Windows includes tray operation and a session-based Discord activity timer.","link":"/download"}
 ]';
begin
 update private.whats_new set version='v1.1.4',title='Cloudder v1.1.4 — Community and account improvements',published_on=current_date,changes=release_changes,updated_at=now()
  where regexp_replace(version,'^v','')='1.1.4';
 if not found then insert into private.whats_new(version,title,published_on,changes)
  values('v1.1.4','Cloudder v1.1.4 — Community and account improvements',current_date,release_changes);end if;
end $$;
revoke all on function private.deliver_admin_message(uuid) from public,anon,authenticated;

do $$begin
 execute replace(pg_get_functiondef('private.read_data(text,jsonb)'::regprocedure),'FUNCTION private.read_data(', 'FUNCTION private.read_data_messages_base(');
 execute replace(pg_get_functiondef('private.perform_action(text,jsonb)'::regprocedure),'FUNCTION private.perform_action(', 'FUNCTION private.perform_action_messages_base(');
end $$;
revoke all on function private.read_data_messages_base(text,jsonb),private.perform_action_messages_base(text,jsonb) from public,anon,authenticated;

create or replace function private.read_data(section text,filters jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid();result jsonb;search_value text:=lower(ltrim(btrim(coalesce(filters->>'q','')),'@'));begin
 if not private.allowed() then return private.read_data_messages_base(section,filters);end if;
 if section='system_message' then
  return (select jsonb_build_object('id',n.id,'title',m.title,'body',m.body,'created_at',n.created_at,'source','Cloudder team')
   from public.notifications n join private.admin_messages m on m.id=n.admin_message_id
   where n.id=(filters->>'id')::uuid and n.recipient=me and n.category='account' and n.actor is null);
 elsif section in ('admin_messages','admin_message_recipients') then
  if not private.has_role('admin') then raise exception 'Administrator permission required.';end if;
  if section='admin_message_recipients' then
   if char_length(search_value)<2 or char_length(search_value)>64 then return '[]';end if;
   select jsonb_agg(private.person(p.id) order by p.username) into result from (
    select id,username from public.profiles where not deleting and deactivated_at is null and not private.ban_active(banned,ban_until)
     and (starts_with(username,search_value) or starts_with(lower(display_name),search_value)) order by username limit 8)p;
  else
   select jsonb_agg(to_jsonb(m)||jsonb_build_object('recipient',private.person(m.recipient_id),'sender',private.person(m.created_by),'can_resume',m.created_by=me and m.completed_at is null) order by m.created_at desc,m.id desc)
    into result from (select * from private.admin_messages where (filters->>'before_time' is null or (created_at,id)<((filters->>'before_time')::timestamptz,(filters->>'before_id')::uuid))
    order by created_at desc,id desc limit 13)m;
  end if;
  return coalesce(result,'[]');
 end if;
 return private.read_data_messages_base(section,filters);
end $$;

create or replace function private.perform_action(kind text,payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();request_id uuid;target uuid;m private.admin_messages;title_value text:=btrim(coalesce(payload->>'title',''));body_value text:=btrim(coalesce(payload->>'body',''));begin
 if kind not in ('admin_message_send','admin_message_continue') then return private.perform_action_messages_base(kind,payload);end if;
 if not private.allowed() or not private.has_role('admin') then raise exception 'Administrator permission required.';end if;
 request_id:=(payload->>'id')::uuid;
 if request_id is null then raise exception 'Missing send request identifier.';end if;
 perform 1 from public.profiles where id=me for update;
 if kind='admin_message_send' then
  if char_length(title_value) not between 1 and 100 or char_length(body_value) not between 1 and 2000 or title_value !~ '[^[:space:]]' or body_value !~ '[^[:space:]]' then raise exception 'Enter a title (1–100 characters) and message (1–2000 characters).';end if;
  if coalesce(payload->>'audience','') not in ('one','all') then raise exception 'Choose one user or all users.';end if;
  if payload->>'audience'='one' then target:=(payload->>'recipient_id')::uuid;end if;
  select * into m from private.admin_messages where id=request_id;
  if found then
   if m.created_by is distinct from me then raise exception 'Message unavailable.';end if;
   if m.title<>title_value or m.body<>body_value or m.audience<>payload->>'audience' or m.recipient_id is distinct from target then
    raise exception 'This send request has different content. Start a new message.';
   end if;
  else
   if payload->>'audience'='one' and not exists(select from public.profiles where id=target and not deleting and deactivated_at is null and not private.ban_active(banned,ban_until)) then raise exception 'Choose an active recipient.';end if;
   insert into private.admin_messages(id,created_by,title,body,audience,recipient_id) values(request_id,me,title_value,body_value,payload->>'audience',target);
  end if;
 end if;
 return private.deliver_admin_message(request_id);
end $$;
