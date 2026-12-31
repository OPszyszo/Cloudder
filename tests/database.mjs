import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { readFileSync, readdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
// Minimal local Auth and Storage contracts for exercising the real migrations.
export async function database() {
  const pg = new PGlite({ extensions: { pg_trgm } })
  await pg.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create schema storage;create schema extensions;
 grant usage on schema auth,storage to anon,authenticated,service_role;
 create table auth.users(id uuid primary key,raw_user_meta_data jsonb,created_at timestamptz default now());
 create table auth.sessions(id uuid primary key,user_id uuid references auth.users on delete cascade);
 create function auth.jwt() returns jsonb stable language sql as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
 create function auth.uid() returns uuid stable language sql as $$select (auth.jwt()->>'sub')::uuid$$;
 create function storage.allow_only_operation(text) returns boolean stable language sql as $$select replace(current_setting('storage.operation',true),'storage.','')=replace($1,'storage.','')$$;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(bucket_id text,name text);alter table storage.objects enable row level security;
 grant select on storage.objects to authenticated;`)
  for (const file of readdirSync('supabase/migrations').sort()) {
    if (file.endsWith('.sql')) await pg.exec(readFileSync('supabase/migrations/' + file, 'utf8'))
  }
  return pg
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pg = await database()
  try {
    await pg.exec(readFileSync('tests/backend.sql', 'utf8'))
    await pg.exec(readFileSync('tests/moderation.sql', 'utf8'))
    await pg.exec(readFileSync('tests/social.sql', 'utf8'))
    await pg.exec(readFileSync('tests/releases.sql', 'utf8'))
    await pg.exec(readFileSync('tests/features.sql', 'utf8'))
    await pg.exec(readFileSync('tests/experience.sql', 'utf8'))
    await pg.exec(readFileSync('tests/admin-messages.sql', 'utf8'))
    const unfiltered = await pg.query(
      `select count(*) n from regexp_matches(pg_get_functiondef('private.perform_action(text,jsonb)'::regprocedure), 'update (public|private)[.][a-z_]+ set ([^;]+);','gi') v where v[2] !~* ' where '`,
    )
    assert.equal(unfiltered.rows[0].n, 0, 'A settings write is missing its row filter')
    assert.equal((await pg.query('select count(*) as n from public.profiles')).rows[0].n, 0)
    console.log('Migrations, rollback and social permissions passed.')
  } finally {
    await pg.close()
  }
}
