-- The authenticated recipient may dispatch its own server-created release notice.
-- The worker remains service-only and keeps the existing single-claim semantics.
do $$ declare definition text; updated text;begin
 definition:=pg_get_functiondef('public.claim_push_jobs(uuid)'::regprocedure);
 updated:=replace(definition,'where (n.actor=sender or (n.actor is null',
  'where (n.actor=sender or (n.recipient=sender and n.release_id is not null) or (n.actor is null');
 if updated=definition then raise exception 'Expected push worker definition.';end if;
 execute updated;
end $$;
