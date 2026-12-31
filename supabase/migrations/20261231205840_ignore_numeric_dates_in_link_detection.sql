-- A bare hostname needs a real alphabetic/punycode TLD. Dates and version
-- numbers are ordinary text. Explicit HTTP(S) URLs still get full validation.
do $$ declare definition text; revised text;begin
 definition:=pg_get_functiondef('private.content_policy(text)'::regprocedure);
 revised:=replace(definition,'[[:alnum:]-]{2,63}(?:[:/]','(?:xn--[a-z0-9-]{2,59}|[[:alpha:]]{2,63})(?:[:/]');
 if revised=definition then raise exception 'Expected link extraction pattern was not found.';end if;
 execute revised;
end $$;
