-- Existing accounts keep their completed experience. New profiles start setup.
alter table public.profiles add column setup_completed_at timestamptz;
update public.profiles set setup_completed_at=now() where setup_completed_at is null;
alter table public.user_sessions add column device_id uuid;
create index sessions_installation on public.user_sessions(user_id,device_id) where device_id is not null;
alter table public.notifications add column moderation_event_id uuid references private.moderation_events(id) on delete set null;
create index notifications_moderation_event on public.notifications(moderation_event_id) where moderation_event_id is not null;

-- A warning and its mandatory notification are written in the same transaction.
create function private.attach_warning_event() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.category='account' and new.details like 'Account warning. %' then
  select e.id into new.moderation_event_id from private.moderation_events e
  where e.user_id=new.recipient and e.action='warn' and new.details='Account warning. '||e.reason
   and e.issued_by=auth.uid() and e.created_at=new.created_at
  order by e.id desc limit 1;
 end if;
 return new;
end $$;
revoke all on function private.attach_warning_event() from public,anon,authenticated;
create trigger attach_warning_event before insert on public.notifications for each row execute function private.attach_warning_event();
update public.notifications n set moderation_event_id=(
 select e.id from private.moderation_events e where e.user_id=n.recipient and e.action='warn'
 and n.details='Account warning. '||e.reason and e.created_at=n.created_at order by e.id desc limit 1
) where n.category='account' and n.details like 'Account warning. %' and n.moderation_event_id is null;

-- Preserve the existing moderation, privacy, publishing and live-session checks.
do $$begin
 execute replace(pg_get_functiondef('private.read_data(text,jsonb)'::regprocedure),'FUNCTION private.read_data(', 'FUNCTION private.read_data_experience_base(');
 execute replace(pg_get_functiondef('private.perform_action(text,jsonb)'::regprocedure),'FUNCTION private.perform_action(', 'FUNCTION private.perform_action_experience_base(');
end $$;
revoke all on function private.read_data_experience_base(text,jsonb),private.perform_action_experience_base(text,jsonb) from public,anon,authenticated;

-- Random installation IDs group real sessions. Legacy labels are explicitly
-- shown as earlier sign-ins; they are never presented as a known physical device.
create function private.session_group_key(owner_id uuid,session uuid) returns text language sql stable security definer set search_path='' as $$
 select case when m.device_id is not null then 'device:'||m.device_id::text
 else 'legacy:'||jsonb_build_array(coalesce(m.device_name,'Other device'),coalesce(m.platform,'Other'),coalesce(m.app_type,'Cloudder'))::text end
 from auth.sessions s left join public.user_sessions m on m.session_id=s.id and m.user_id=s.user_id
 where s.user_id=owner_id and s.id=session
$$;
revoke all on function private.session_group_key(uuid,uuid) from public,anon,authenticated;

create or replace function private.read_data(section text,filters jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid(); result jsonb; begin
 if not private.allowed() then return private.read_data_experience_base(section,filters);end if;
 if section='account_notice' then
  return (select jsonb_build_object('id',n.id,'kind','warn','reason',coalesce(e.reason,substring(n.details from 18)),
   'created_at',coalesce(e.created_at,n.created_at),'source','Cloudder moderation')
   from public.notifications n left join private.moderation_events e on e.id=n.moderation_event_id and e.user_id=me and e.action='warn'
   where n.id=(filters->>'id')::uuid and n.recipient=me and n.category='account' and n.details like 'Account warning. %');
 elsif section='sessions' then
  with live as (
   select s.id,coalesce(m.device_name,'Other device') device_name,coalesce(m.platform,'Other') platform,
    coalesce(m.app_type,'Cloudder') app_type,m.last_seen,m.device_id is null as legacy,
    s.id=(auth.jwt()->>'session_id')::uuid as current,private.session_group_key(me,s.id) group_key
   from auth.sessions s left join public.user_sessions m on m.session_id=s.id and m.user_id=me where s.user_id=me
   and (to_jsonb(s)->>'not_after' is null or (to_jsonb(s)->>'not_after')::timestamptz>now())
  ), ranked as (
   select *,row_number() over(partition by group_key order by current desc,last_seen desc nulls last,id) position,
    count(*) over(partition by group_key) session_count,max(last_seen) over(partition by group_key) latest_seen,
    bool_or(current) over(partition by group_key) is_current from live
  ) select coalesce(jsonb_agg(to_jsonb(t) order by t.current desc,t.last_seen desc nulls last),'[]') into result from (
   select id,device_name,platform,app_type,latest_seen last_seen,legacy,session_count,is_current as current from ranked where position=1
   order by is_current desc,latest_seen desc nulls last,id limit 50)t;
  return result;
 end if;
 result:=private.read_data_experience_base(section,filters);
 if section in ('session','me') then
  result:=result||jsonb_build_object('needs_setup',exists(select from public.profiles where id=me and setup_completed_at is null));
 end if;
 return result;
end $$;

create or replace function private.perform_action(kind text,payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();sid uuid:=(auth.jwt()->>'session_id')::uuid;target uuid;installation uuid;group_key text;result jsonb;ends_current boolean;begin
 if kind not in ('complete_setup','session_touch','revoke_session','revoke_other_sessions') then
  return private.perform_action_experience_base(kind,payload);
 end if;
 if not private.allowed() then raise exception 'Access denied. Please check your session.';end if;
 if kind='complete_setup' then
  update public.profiles set setup_completed_at=now() where id=me and setup_completed_at is null;
 elsif kind='session_touch' then
  if payload ? 'device_id' and coalesce(payload->>'device_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'Invalid device identifier.';end if;
  installation:=(payload->>'device_id')::uuid;
  result:=private.perform_action_experience_base(kind,payload);
  if installation is not null then
   update public.user_sessions set device_id=installation where session_id=sid and user_id=me and device_id is distinct from installation;
  end if;
  return result;
 else
  perform 1 from public.profiles where id=me for update;
  if kind='revoke_session' then
   target:=(payload->>'id')::uuid;
   group_key:=private.session_group_key(me,target);
   if group_key is null then raise exception 'Session unavailable.';end if;
   ends_current:=private.session_group_key(me,sid)=group_key;
   delete from auth.sessions s where s.user_id=me and private.session_group_key(me,s.id)=group_key;
  else
   select device_id into installation from public.user_sessions where session_id=sid and user_id=me;
   delete from auth.sessions s where s.user_id=me and s.id<>sid and (installation is null or not exists(
    select from public.user_sessions m where m.session_id=s.id and m.user_id=me and m.device_id=installation));
   ends_current:=false;
  end if;
  return jsonb_build_object('ok',true,'ends_current',ends_current);
 end if;
 return jsonb_build_object('ok',true);
end $$;
