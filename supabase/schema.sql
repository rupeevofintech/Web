-- Rupeevo admin: run this ONCE in Supabase -> SQL Editor -> New query -> Run.
-- Before running, change the email in the last "insert into admins" line to YOUR admin email.

-- 1. Who is an admin
create table if not exists public.admins (
  email text primary key
);
alter table public.admins enable row level security;   -- no policies = nobody can read it directly

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.admins a
    where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- 2. Blog posts and web stories
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('blog', 'story')),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null,
  description text not null default '',
  cover_url text,
  body text not null default '',
  slides jsonb not null default '[]'::jsonb,
  cta_text text,
  cta_url text,
  status text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, slug)
);
alter table public.posts enable row level security;

drop policy if exists "public can read published" on public.posts;
create policy "public can read published" on public.posts
  for select using (status = 'published');

drop policy if exists "admin full access" on public.posts;
create policy "admin full access" on public.posts
  for all using (public.is_admin()) with check (public.is_admin());

-- 3. Settings (the deploy hook link is stored here, so only the admin can read it)
create table if not exists public.settings (
  key text primary key,
  value text not null default ''
);
alter table public.settings enable row level security;

drop policy if exists "admin settings" on public.settings;
create policy "admin settings" on public.settings
  for all using (public.is_admin()) with check (public.is_admin());

-- 4. Image storage (public to read, admin only to upload)
insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do nothing;

drop policy if exists "media public read" on storage.objects;
create policy "media public read" on storage.objects
  for select using (bucket_id = 'media');

drop policy if exists "media admin insert" on storage.objects;
create policy "media admin insert" on storage.objects
  for insert with check (bucket_id = 'media' and public.is_admin());

drop policy if exists "media admin update" on storage.objects;
create policy "media admin update" on storage.objects
  for update using (bucket_id = 'media' and public.is_admin());

drop policy if exists "media admin delete" on storage.objects;
create policy "media admin delete" on storage.objects
  for delete using (bucket_id = 'media' and public.is_admin());

-- 5. YOUR admin email (change this!)
insert into public.admins (email) values ('YOUR-ADMIN-EMAIL@example.com')
on conflict (email) do nothing;
