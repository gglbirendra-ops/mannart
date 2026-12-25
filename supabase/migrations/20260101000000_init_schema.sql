-- ============================================================================
-- 001 / INIT SCHEMA
-- Zero-build static web app backed by Supabase (Postgres 15+)
-- Run order (Supabase SQL Editor, browser only, in this exact order):
--   1. supabase/migrations/20260101000000_init_schema.sql
--   2. supabase/migrations/20260101000100_functions_triggers.sql
--   3. supabase/migrations/20260101000200_rls_policies.sql
--   4. supabase/setup_admin.sql    (once; configured for gglbirendra@gmail.com)
--   5. supabase/seed.sql           (optional starter content)
-- Safe to re-run: all statements are idempotent.
-- ============================================================================

-- Extensions ----------------------------------------------------------------
create extension if not exists pgcrypto;

-- Tables --------------------------------------------------------------------

-- 1. profiles: 1:1 with auth.users, carries role + public profile data.
create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  username     text not null unique,
  display_name text not null default '',
  bio          text default '',
  avatar_url   text default '',
  website      text default '',
  role         text not null default 'member' check (role in ('member', 'editor', 'admin')),
  is_active    boolean not null default true,
  last_seen_at timestamptz,
  created_at   timestamptz default now(),
  updated_at   timestamptz default now()
);

-- 2. categories
create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  slug        text not null unique,
  description text default '',
  icon        text default '',
  color       text default '',
  sort_order  int not null default 0,
  is_visible  boolean not null default true,
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

-- 3. sections
create table if not exists public.sections (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  slug        text not null unique,
  description text default '',
  sort_order  int not null default 0,
  is_visible  boolean not null default true,
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

-- 4. nav_items
create table if not exists public.nav_items (
  id         uuid primary key default gen_random_uuid(),
  label      text not null,
  href       text not null,
  section_id uuid references public.sections(id) on delete set null,
  sort_order int not null default 0,
  is_visible boolean not null default true,
  target     text default '_self',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 5. content
create table if not exists public.content (
  id              uuid primary key default gen_random_uuid(),
  title           text not null,
  slug            text unique not null,
  excerpt         text default '',
  body            text not null default '',
  cover_url       text default '',
  type            text not null default 'article' check (type in ('article', 'page', 'listing', 'announcement')),
  status          text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  visibility      text not null default 'public' check (visibility in ('public', 'members', 'private')),
  featured        boolean default false,
  allow_comments  boolean default true,
  category_id     uuid references public.categories(id) on delete set null,
  author_id       uuid references public.profiles(id) on delete set null,
  tags            text[] not null default '{}',
  meta_title      text default '',
  meta_description text default '',
  view_count      int not null default 0,
  published_at    timestamptz,
  created_at      timestamptz default now(),
  updated_at      timestamptz default now(),
  search_vector   tsvector generated always as (
                    to_tsvector(
                      'simple',
                      coalesce(title, '') || ' ' ||
                      coalesce(excerpt, '') || ' ' ||
                      coalesce(body, '') || ' ' ||
                      array_to_string(tags, ' ')
                    )
                  ) stored
);

-- 6. comments (threaded via parent_id)
create table if not exists public.comments (
  id         uuid primary key default gen_random_uuid(),
  content_id uuid not null references public.content(id) on delete cascade,
  author_id  uuid references public.profiles(id) on delete cascade,
  parent_id  uuid references public.comments(id) on delete cascade,
  body       text not null,
  status     text not null default 'approved' check (status in ('pending', 'approved', 'hidden', 'spam')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 7. bookmarks
create table if not exists public.bookmarks (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  content_id uuid not null references public.content(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (user_id, content_id)
);

-- 8. media (metadata for files in storage.buckets 'media')
create table if not exists public.media (
  id          uuid primary key default gen_random_uuid(),
  filename    text not null,
  path        text not null unique,
  public_url  text not null,
  mime_type   text default '',
  size_bytes  bigint default 0,
  width       int,
  height      int,
  alt_text    text default '',
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at  timestamptz default now()
);

-- 9. site_settings (key/value; only allowlisted keys are publicly readable)
create table if not exists public.site_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

-- 10. app_config (bootstrap state, never publicly readable)
create table if not exists public.app_config (
  key        text primary key,
  value      jsonb not null,
  locked     boolean not null default false,
  updated_at timestamptz default now()
);

-- 11. activity_logs (strictly append-only: no UPDATE/DELETE policies, no triggers)
create table if not exists public.activity_logs (
  id          bigint generated always as identity primary key,
  actor_id    uuid,
  actor_email text,
  action      text not null,
  entity_type text default '',
  entity_id   text default '',
  detail      jsonb default '{}'::jsonb,
  created_at  timestamptz default now()
);

-- 12. error_logs (client-side error reports; append-only in practice via RLS)
create table if not exists public.error_logs (
  id         bigint generated always as identity primary key,
  level      text default 'error',
  message    text not null,
  stack      text default '',
  url        text default '',
  user_agent text default '',
  user_id    uuid,
  created_at timestamptz default now()
);

-- 13. reports (user moderation reports)
create table if not exists public.reports (
  id             uuid primary key default gen_random_uuid(),
  reporter_id    uuid references public.profiles(id) on delete set null,
  content_id     uuid references public.content(id) on delete set null,
  reason         text not null,
  details        text default '',
  status         text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  resolution_note text default '',
  handled_by     uuid references public.profiles(id) on delete set null,
  created_at     timestamptz default now(),
  updated_at     timestamptz default now()
);

-- 14. submissions (contact / guest post / feedback forms; anon may submit)
create table if not exists public.submissions (
  id           uuid primary key default gen_random_uuid(),
  submitter_id uuid references public.profiles(id) on delete set null,
  name         text default '',
  email        text default '',
  subject      text default '',
  message      text not null,
  type         text not null default 'contact',
  status       text not null default 'new' check (status in ('new', 'read', 'responded', 'archived')),
  admin_note   text default '',
  handled_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz default now(),
  updated_at   timestamptz default now()
);

-- Idempotent column additions (helpful if an older partial schema exists) ---
do $$
begin
  -- content.search_vector generated column
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'content' and column_name = 'search_vector'
  ) then
    alter table public.content
      add column search_vector tsvector generated always as (
        to_tsvector(
          'simple',
          coalesce(title, '') || ' ' ||
          coalesce(excerpt, '') || ' ' ||
          coalesce(body, '') || ' ' ||
          array_to_string(tags, ' ')
        )
      ) stored;
  end if;
end $$;

-- Indexes -------------------------------------------------------------------
-- GIN full-text index on the generated tsvector column
create index if not exists content_search_vector_idx on public.content using gin (search_vector);

-- Content listing / filtering / admin speed
create index if not exists content_status_visibility_published_idx
  on public.content (status, visibility, published_at desc, created_at desc);
create index if not exists content_category_id_idx on public.content (category_id);
create index if not exists content_author_id_idx on public.content (author_id);
create index if not exists content_type_idx on public.content (type);
create index if not exists content_featured_idx on public.content (featured) where featured = true;
create index if not exists content_tags_gin_idx on public.content using gin (tags);
create index if not exists content_view_count_idx on public.content (view_count desc);

-- Profiles / auth helpers
create index if not exists profiles_role_active_idx on public.profiles (role, is_active);
create index if not exists profiles_username_idx on public.profiles (username);

-- Comments / bookmarks / media / logs / moderation
create index if not exists comments_content_id_idx on public.comments (content_id, created_at);
create index if not exists comments_author_id_idx on public.comments (author_id);
create index if not exists comments_parent_id_idx on public.comments (parent_id);
create index if not exists bookmarks_content_id_idx on public.bookmarks (content_id);
create index if not exists media_uploaded_by_idx on public.media (uploaded_by);
create index if not exists activity_logs_created_at_idx on public.activity_logs (created_at desc);
create index if not exists activity_logs_actor_id_idx on public.activity_logs (actor_id);
create index if not exists error_logs_created_at_idx on public.error_logs (created_at desc);
create index if not exists error_logs_user_id_idx on public.error_logs (user_id);
create index if not exists reports_status_idx on public.reports (status, created_at desc);
create index if not exists submissions_status_idx on public.submissions (status, created_at desc);
create index if not exists nav_items_sort_idx on public.nav_items (sort_order);
create index if not exists categories_sort_idx on public.categories (sort_order);
create index if not exists sections_sort_idx on public.sections (sort_order);

-- Storage buckets -----------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'media', 'media', true, 10485760,
    array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml', 'application/pdf']::text[]
  ),
  (
    'avatars', 'avatars', true, 2097152,
    array['image/jpeg', 'image/png', 'image/webp', 'image/gif']::text[]
  )
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- End of 001 / INIT SCHEMA
