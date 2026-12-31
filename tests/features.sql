begin;
do $$
declare a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();admin_id uuid:=gen_random_uuid();moderator_id uuid:=gen_random_uuid();
sa uuid:=gen_random_uuid();sb uuid:=gen_random_uuid();sm uuid:=gen_random_uuid();sx uuid:=gen_random_uuid();p uuid;pending_id uuid;other_post uuid;feedback_id uuid;i int;x jsonb;begin
 insert into auth.users(id,raw_user_meta_data) values(a,'{"username":"featurealice"}'),(b,'{"username":"featurebob"}'),(admin_id,'{"username":"featureadmin"}'),(moderator_id,'{"username":"featuremod"}');
 insert into auth.sessions(id,user_id) values(sa,a),(sb,b),(sm,admin_id),(sx,moderator_id);
 insert into public.user_roles values(admin_id,'admin',now()),(moderator_id,'moderator',now());
 update private.moderation set posts_hour=120;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',sa)::text,true);set local role authenticated;
 -- Owner-only scheduling, backend five-item cap, no premature reads/mentions.
 for i in 1..5 loop
 x:=public.perform_action('schedule_post',jsonb_build_object('body','Planned '||i||' @featurebob #planned','category','Art','comments_mode','everyone','scheduled_at',now()+interval '1 hour'));
 assert x->>'publication_state'='scheduled','Scheduled state';p:=(x->>'id')::uuid;
 end loop;
 assert jsonb_array_length(public.read_data('scheduled_posts'))=5,'Five scheduled';
 begin perform public.perform_action('schedule_post',jsonb_build_object('body','Sixth','category','Art','comments_mode','everyone','scheduled_at',now()+interval '1 hour'));assert false,'Sixth allowed';exception when raise_exception then null;end;
 assert public.read_data('post',jsonb_build_object('post',p)) is null,'Hidden scheduled detail';
 assert public.read_data('profile_posts','{"username":"featurealice"}')='[]','Hidden profile scheduled';
 assert not exists(select from public.posts where id=p),'RLS hides unpublished';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'session_id',sb)::text,true);
 assert public.read_data('scheduled_posts')='[]','Owner-only schedules';
 assert not exists(select from public.notifications where post_id=p),'No scheduled mentions';
 begin perform public.perform_action('publish_scheduled',jsonb_build_object('id',p));assert false,'Other published';exception when raise_exception then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',sa)::text,true);
 perform public.perform_action('edit_scheduled',jsonb_build_object('id',p,'body','Revised plan @featurebob #planned','category','Nature','comments_mode','off','scheduled_at',now()+interval '2 hours'));
 -- A cron tick publishes once and only once, with original-author mentions.
 reset role;update public.posts set scheduled_at=now()-interval '1 minute' where id=p;
 perform private.maintain_12();perform private.maintain_12();
 assert (select publication_state from public.posts where id=p)='published','Cron published';
 assert (select count(*) from public.notifications where post_id=p and recipient=b and actor=a)=1,'Exactly one mention';
 set local role authenticated;
 assert public.read_data('post',jsonb_build_object('post',p)) is not null,'Published visible';
 -- Every unapproved domain goes to review, including normalized/multiple URLs.
 x:=public.perform_action('post','{"body":"Links https://EXAMPLE.com/path and https://cloudder.vercel.app/help #pendingtag","category":"General","comments_mode":"everyone"}');
 pending_id:=(x->>'id')::uuid;assert x->>'publication_state'='pending','Unapproved domain queued';
 assert public.read_data('post',jsonb_build_object('post',pending_id)) is null,'Pending hidden';
 assert jsonb_array_length(public.read_data('my_pending_posts'))=1,'Owner review list';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'session_id',sb)::text,true);
 assert public.read_data('my_pending_posts')='[]','Other review list hidden';
 begin perform public.perform_action('reaction',jsonb_build_object('id',pending_id,'name','like'));assert false,'Reacted to pending';exception when raise_exception then null;end;
 begin perform public.read_data('admin_queue');assert false,'Queue exposed';exception when raise_exception then null;end;
 -- Moderator approval publishes an existing record, never creates a copy.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',moderator_id,'session_id',sx)::text,true);
 x:=public.read_data('admin_queue');assert x->0->'urls'->0->>'domain'='example.com','Normalized hostname';
 assert jsonb_array_length(x->0->'urls')=2,'All links extracted';
 perform public.perform_action('review_post',jsonb_build_object('id',pending_id,'status','approved','note','Reviewed safe destination.'));
 begin perform public.perform_action('review_post',jsonb_build_object('id',pending_id,'status','approved','note','Again'));assert false,'Duplicate review';exception when raise_exception then null;end;
 begin perform public.perform_action('domain_save','{"domain":"example.com","status":"approved"}');assert false,'Moderator domain edit';exception when raise_exception then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'session_id',sm)::text,true);
 perform public.perform_action('domain_save','{"domain":"example.com","status":"approved"}');
 perform public.perform_action('domain_save','{"domain":"bad.example","status":"blocked","include_subdomains":true}');
 perform public.perform_action('automod_settings','{"blocked_terms":["filterfixture"]}');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',sa)::text,true);
 assert public.read_data('post',jsonb_build_object('post',pending_id)) is not null,'Approved post visible';
 x:=public.perform_action('post','{"body":"Approved https://example.com/hello","category":"General","comments_mode":"everyone"}');assert x->>'publication_state'='published','Approved exact domain';
 x:=public.perform_action('post','{"body":"Suffix https://example.com.evil.org/hello","category":"General","comments_mode":"everyone"}');assert x->>'publication_state'='pending','Suffix bypass denied';
 x:=public.perform_action('post','{"body":"Subdomain https://news.example.com/hello","category":"General","comments_mode":"everyone"}');assert x->>'publication_state'='pending','Subdomains require opt in';
 x:=public.perform_action('post','{"body":"Words filterfixture","category":"General","comments_mode":"everyone"}');assert x->>'publication_state'='pending','Word filter queues';
 begin perform public.perform_action('post','{"body":"Blocked https://sub.bad.example/hello","category":"General","comments_mode":"everyone"}');assert false,'Blocked subdomain allowed';exception when raise_exception then null;end;
 begin perform public.perform_action('post','{"body":"Deceptive https://example.com@evil.org/hello","category":"General","comments_mode":"everyone"}');assert false,'Userinfo allowed';exception when raise_exception then null;end;
 begin perform public.perform_action('post','{"body":"Unsafe javascript:alert(1)","category":"General","comments_mode":"everyone"}');assert false,'Unsafe scheme';exception when raise_exception then null;end;
 begin perform public.perform_action('post','{"body":"Encoded https://example%2ecom/hello","category":"General","comments_mode":"everyone"}');assert false,'Encoded authority';exception when raise_exception then null;end;
 -- Feedback is private, validated, deduplicated and administrable.
 feedback_id:=(public.perform_action('feedback','{"category":"Suggestion","title":"A useful suggestion","details":"Please add this useful improvement."}')->>'id')::uuid;
 assert jsonb_array_length(public.read_data('my_feedback'))=1;
 begin perform public.perform_action('feedback','{"category":"Suggestion","title":"A useful suggestion","details":"Please add this useful improvement."}');assert false,'Duplicate feedback';exception when raise_exception then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'session_id',sb)::text,true);
 assert public.read_data('my_feedback')='[]';
 begin perform public.read_data('admin_feedback');assert false,'Private feedback exposed';exception when raise_exception then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'session_id',sm)::text,true);
 perform public.perform_action('feedback_update',jsonb_build_object('id',feedback_id,'status','Planned'));
 assert public.read_data('admin_feedback','{"status":"Planned"}')->0->>'id'=feedback_id::text;
 assert jsonb_array_length(public.read_data('whats_new'))>=2;
 perform public.perform_action('whats_new_save','{"version":"9.0","title":"Future update","published_on":"2099-01-01","changes":[{"category":"New","text":"Future feature","link":"/discover"}]}');
 assert not exists(select from jsonb_array_elements(public.read_data('whats_new')) e where e->>'version'='9.0'),'Draft hidden';
 -- Deactivation retains data but closes all public/interaction paths.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',sa)::text,true);
 perform public.perform_action('deactivate','{"confirmation":"DEACTIVATE"}');assert public.read_data('session')->>'deactivated'='true';
 begin perform public.perform_action('post','{"body":"While paused","category":"General","comments_mode":"everyone"}');assert false,'Deactivated write';exception when raise_exception then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'session_id',sb)::text,true);
 assert public.read_data('profile','{"username":"featurealice"}') is null,'Deactivated profile hidden';
 assert public.read_data('post',jsonb_build_object('post',p)) is null,'Deactivated content hidden';
 assert public.read_data('search','{"q":"#planned"}')='[]';
 begin perform public.perform_action('follow',jsonb_build_object('id',a));assert false,'Follow deactivated';exception when raise_exception then null;end;
 reset role;update public.posts set scheduled_at=now()-interval '1 minute' where author=a and publication_state='scheduled';perform private.maintain_12();
 assert (select count(*) from public.posts where author=a and publication_state='scheduled')=4,'Schedules paused';
 set local role authenticated;perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',sa)::text,true);
 perform public.perform_action('reactivate','{"confirmation":"REACTIVATE"}');assert public.read_data('session')->>'username'='featurealice';
 reset role;perform private.maintain_12();assert not exists(select from public.posts where author=a and publication_state='scheduled');
 -- Public-author ranking is cached and repeated posts count once per author.
 update private.discovery_cache set refreshed_at=null where singleton;perform private.maintain_12();
 assert (select trends @> '[{"tag":"planned","authors":1}]' from private.discovery_cache),'Unique contributor trend';
 set local role authenticated;perform public.perform_action('privacy','{"enabled":true}');assert public.read_data('trending')='[]','Privacy invalidates cache';
 perform public.perform_action('privacy','{"enabled":false}');
 -- Login events trust an actual Auth session, are deduped and flag bursts once.
 for i in 1..6 loop
 reset role;sx:=gen_random_uuid();insert into auth.sessions values(sx,b);
 set local role authenticated;perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'session_id',sx)::text,true);
 perform public.perform_action('session_touch','{"device_name":"Test phone","platform":"Android","app_type":"Cloudder App"}');
 perform public.perform_action('session_touch','{"device_name":"Test phone","platform":"Android","app_type":"Cloudder App"}');end loop;
 reset role;assert (select count(*) from private.security_events where user_id=b and kind='new_login')=6;
 assert (select count(*) from private.security_events where user_id=b and kind='login_burst')=1;
 assert not has_function_privilege('authenticated','private.maintain_12()','execute');
 assert not has_function_privilege('authenticated','private.perform_action_11(text,jsonb)','execute');
 assert not has_table_privilege('authenticated','private.feedback','select');
 assert not has_function_privilege('authenticated','public.claim_login_email(uuid)','execute');
 assert not exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relkind='r' and not c.relrowsecurity),'Private tables enforce RLS';
 -- Same-day update versions sort numerically, and cursor pages never overlap.
 for i in 1..15 loop insert into private.whats_new(version,title,changes) values('7.'||i,'Cursor fixture','[{"category":"New","text":"Cursor test"}]');end loop;
 x:=public.read_data('whats_new');assert x->0->>'version'='7.15','Numeric version ordering';
 assert jsonb_array_length(public.read_data('whats_new',jsonb_build_object('before_time',x->12->>'published_on','before_version',x->12->'sort_version','before_id',x->12->>'id')))=4,'Cursor page size';
 assert private.content_policy('https://xn--bcher-kva.xn--p1ai/path')->>'state'='pending','Punycode IDN supported';
 assert private.content_policy('Version 1.12.20 released on 31.12.2026.')->>'state'='published','Dates and version numbers are ordinary text';
 assert private.content_policy('See xn--bcher-kva.xn--p1ai/path')->>'state'='pending','Bare punycode host detected';
 begin perform private.content_policy('https://bücher.de/path');assert false,'Ambiguous IDN allowed';exception when raise_exception then null;end;
end $$;
rollback;
