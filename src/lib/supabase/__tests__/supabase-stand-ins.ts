/** The parts of Supabase the migrations lean on, for tests that run them on PGlite. */
export const SUPABASE_STAND_INS = `
  create role anon; create role authenticated; create role service_role bypassrls;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create schema auth; create schema storage; create schema realtime;
  grant usage on schema auth, storage, realtime to anon, authenticated;
  create table auth.users (id uuid primary key, is_anonymous boolean not null default false);
  create table auth.identities (
    user_id uuid references auth.users(id), provider text, provider_id text, identity_data jsonb);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
  create table storage.buckets (
    id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql
    as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  create table realtime.messages (topic text, extension text);
  alter table realtime.messages enable row level security;
  create function realtime.topic() returns text language sql stable
    as $$ select current_setting('test.topic', true) $$;
  grant all on storage.objects, realtime.messages to anon, authenticated;
  create publication supabase_realtime;
`;
