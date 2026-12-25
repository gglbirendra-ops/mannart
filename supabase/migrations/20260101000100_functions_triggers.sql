-- ============================================================================
-- 002 / FUNCTIONS, RPCs AND TRIGGERS
-- Run order: after 20260101000000_init_schema.sql, before 20260101000200_rls_policies.sql
-- Safe to re-run: functions use create or replace, triggers are dropped/recreated.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Role helpers (SECURITY DEFINER to avoid RLS recursion on public.profiles).
-- search_path is pinned to public, pg_temp; direct table access bypasses RLS
-- because the function owner is the table owner.
-- ----------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and p.is_active = true
  );
$$;

create or replace function public.is_editor()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role in ('editor', 'admin')
      and p.is_active = true
  );
$$;

revoke all on function public.is_admin() from public, anon;
revoke all on function public.is_editor() from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_editor() to authenticated;

-- ----------------------------------------------------------------------------
-- Public stats (home page counters). SECURITY DEFINER so anonymous visitors
-- get the real active-member count without exposing any profiles rows.
-- Only aggregate counts are returned.
-- ----------------------------------------------------------------------------
create or replace function public.get_public_stats()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'content_count', (select count(*) from public.content
                      where status = 'published' and visibility = 'public'
                        and (published_at is null or published_at <= now())),
    'category_count', (select count(*) from public.categories where is_visible = true),
    'member_count', (select count(*) from public.profiles where is_active = true),
    'total_views', (select coalesce(sum(view_count), 0) from public.content
                    where status = 'published' and visibility = 'public'
                      and (published_at is null or published_at <= now()))
  );
$$;

revoke all on function public.get_public_stats() from public;
grant execute on function public.get_public_stats() to anon, authenticated;

-- ----------------------------------------------------------------------------
-- Increment view counter (only published public content)
-- ----------------------------------------------------------------------------
create or replace function public.increment_content_views(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.content
     set view_count = view_count + 1
   where id = p_id
     and status = 'published'
     and visibility = 'public'
     and (published_at is null or published_at <= now());
end;
$$;

revoke all on function public.increment_content_views(uuid) from public;
grant execute on function public.increment_content_views(uuid) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- Search / filter / sort / paginate content.
-- SECURITY INVOKER: RLS applies automatically, so anon sees only public
-- published content and members additionally see published 'members' content.
-- ----------------------------------------------------------------------------
create or replace function public.search_content(
  p_q          text default null,
  p_category   text default null,
  p_tag        text default null,
  p_sort       text default 'latest',
  p_page       int default 1,
  p_page_size  int default 12,
  p_featured   boolean default null,
  p_type       text default null
)
returns table (
  id            uuid,
  slug          text,
  title         text,
  excerpt       text,
  cover_url     text,
  type          text,
  status        text,
  visibility    text,
  featured      boolean,
  tags          text[],
  category_id   uuid,
  category_name text,
  category_slug text,
  author_name   text,
  author_avatar text,
  view_count    int,
  published_at  timestamptz,
  created_at    timestamptz,
  updated_at    timestamptz,
  total_count   bigint
)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_page      int := greatest(coalesce(p_page, 1), 1);
  v_page_size int := least(greatest(coalesce(p_page_size, 12), 1), 100);
  v_q         text := nullif(btrim(coalesce(p_q, '')), '');
  v_category  text := nullif(btrim(coalesce(p_category, '')), '');
  v_tag       text := nullif(btrim(coalesce(p_tag, '')), '');
  v_sort      text := lower(coalesce(p_sort, 'latest'));
  v_type      text := nullif(btrim(coalesce(p_type, '')), '');
  v_tsquery   tsquery;
begin
  -- Full-text query for longer terms; very short terms fall back to ilike.
  if v_q is not null and length(v_q) >= 3 then
    v_tsquery := websearch_to_tsquery('simple', v_q);
  end if;

  return query
  with filtered as (
    select
      c.id, c.slug, c.title, c.excerpt, c.cover_url, c.type, c.status,
      c.visibility, c.featured, c.tags, c.category_id,
      cat.name as category_name, cat.slug as category_slug,
      coalesce(nullif(pr.display_name, ''), pr.username) as author_name,
      pr.avatar_url as author_avatar,
      c.view_count, c.published_at, c.created_at, c.updated_at
    from public.content c
    left join public.categories cat on cat.id = c.category_id
    left join public.profiles pr on pr.id = c.author_id
    where (
      v_q is null
      or (v_tsquery is not null and c.search_vector @@ v_tsquery)
      or c.title ilike '%' || v_q || '%'
      or c.excerpt ilike '%' || v_q || '%'
    )
    and (
      v_category is null
      or cat.slug = v_category
      or c.category_id::text = v_category
      or cat.name ilike v_category
    )
    and (v_tag is null or v_tag = any(c.tags))
    and (p_featured is null or coalesce(c.featured, false) = p_featured)
    and (v_type is null or c.type = v_type)
  ),
  counted as (
    select f.*, count(*) over () as total_count
    from filtered f
  )
  select
    x.id, x.slug, x.title, x.excerpt, x.cover_url, x.type, x.status,
    x.visibility, x.featured, x.tags, x.category_id,
    x.category_name, x.category_slug, x.author_name, x.author_avatar,
    x.view_count, x.published_at, x.created_at, x.updated_at, x.total_count
  from counted x
  order by
    case when v_sort = 'popular' then x.view_count end desc nulls last,
    case when v_sort = 'oldest' then coalesce(x.published_at, x.created_at) end asc nulls last,
    case when v_sort = 'title' then lower(x.title) end asc nulls last,
    case when v_sort not in ('popular', 'oldest', 'title') then coalesce(x.published_at, x.created_at) end desc nulls last,
    x.id
  limit v_page_size
  offset (v_page - 1) * v_page_size;
end;
$$;

revoke all on function public.search_content(text, text, text, text, int, int, boolean, text) from public;
grant execute on function public.search_content(text, text, text, text, int, int, boolean, text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- Admin dashboard stats (SECURITY DEFINER + explicit is_admin() guard)
-- Raises 'Forbidden' (42501) for non-admins rather than returning NULL.
-- ----------------------------------------------------------------------------
create or replace function public.admin_get_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'content_total',      (select count(*) from public.content),
      'published',          (select count(*) from public.content where status = 'published'),
      'drafts',             (select count(*) from public.content where status = 'draft'),
      'archived',           (select count(*) from public.content where status = 'archived'),
      'categories',         (select count(*) from public.categories),
      'users',              (select count(*) from public.profiles),
      'active_users',       (select count(*) from public.profiles where is_active = true),
      'admins',             (select count(*) from public.profiles where role = 'admin' and is_active = true),
      'open_reports',       (select count(*) from public.reports where status = 'open'),
      'new_submissions',    (select count(*) from public.submissions where status = 'new'),
      'approved_comments',  (select count(*) from public.comments where status = 'approved'),
      'pending_comments',   (select count(*) from public.comments where status = 'pending'),
      'errors_24h',         (select count(*) from public.error_logs where created_at >= now() - interval '24 hours'),
      'total_views',        (select coalesce(sum(view_count), 0) from public.content),
      'media_files',        (select count(*) from public.media),
      'storage_bytes',      (select coalesce(sum(size_bytes), 0) from public.media)
    )
  );
end;
$$;

revoke all on function public.admin_get_stats() from public, anon, authenticated;
grant execute on function public.admin_get_stats() to authenticated;

-- ----------------------------------------------------------------------------
-- Admin user role / active toggles (last active admin protection + audit log)
-- ----------------------------------------------------------------------------
create or replace function public.admin_set_user_role(p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_target public.profiles%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  if p_role is null or p_role not in ('member', 'editor', 'admin') then
    raise exception 'Invalid role' using errcode = '22023';
  end if;

  select * into v_target from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  -- Never allow the last active admin to lose admin role.
  if v_target.role = 'admin' and v_target.is_active and p_role <> 'admin' then
    if (select count(*) from public.profiles where role = 'admin' and is_active = true) <= 1 then
      raise exception 'Cannot demote the last active admin' using errcode = 'P0001';
    end if;
  end if;

  update public.profiles
     set role = p_role, updated_at = now()
   where id = p_user_id;

  insert into public.activity_logs (actor_id, actor_email, action, entity_type, entity_id, detail)
  values (
    auth.uid(),
    auth.jwt() ->> 'email',
    'admin.set_user_role',
    'profiles',
    p_user_id::text,
    jsonb_build_object('from_role', v_target.role, 'to_role', p_role)
  );
end;
$$;

create or replace function public.admin_set_user_active(p_user_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_target public.profiles%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  if p_active is null then
    raise exception 'p_active is required' using errcode = '22023';
  end if;

  select * into v_target from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  -- Never allow deactivation of the last active admin.
  if v_target.role = 'admin' and v_target.is_active and p_active = false then
    if (select count(*) from public.profiles where role = 'admin' and is_active = true) <= 1 then
      raise exception 'Cannot deactivate the last active admin' using errcode = 'P0001';
    end if;
  end if;

  update public.profiles
     set is_active = p_active, updated_at = now()
   where id = p_user_id;

  insert into public.activity_logs (actor_id, actor_email, action, entity_type, entity_id, detail)
  values (
    auth.uid(),
    auth.jwt() ->> 'email',
    'admin.set_user_active',
    'profiles',
    p_user_id::text,
    jsonb_build_object('from_active', v_target.is_active, 'to_active', p_active)
  );
end;
$$;

revoke all on function public.admin_set_user_role(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_set_user_active(uuid, boolean) from public, anon, authenticated;
grant execute on function public.admin_set_user_role(uuid, text) to authenticated;
grant execute on function public.admin_set_user_active(uuid, boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- Trigger: handle_new_user()
-- Secure, passwordless admin bootstrap:
--   * Every new auth.users row gets a public.profiles row.
--   * If app_config['initial_admin_email'] exists and the signup email matches
--     (case-insensitive) and NO active admin profile exists yet, the new user
--     is promoted to admin and the bootstrap config row is locked.
--   * No admin password is ever hardcoded: the designated admin signs up via
--     the normal Auth flow with their own password.
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_local   text;
  v_base    text;
  v_name    text;
  v_suffix  text;
  v_attempt int := 0;
  v_initial_email text;
  v_is_first_admin boolean := false;
begin
  -- Derive a clean, unique username from the email local part (or fallback).
  v_local := lower(coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'user'));
  v_base := nullif(regexp_replace(v_local, '[^a-z0-9_]', '', 'g'), '');
  if v_base is null then
    v_base := 'user';
  end if;
  if length(v_base) > 30 then
    v_base := left(v_base, 30);
  end if;

  v_name := v_base;
  loop
    exit when not exists (select 1 from public.profiles where username = v_name);
    v_attempt := v_attempt + 1;
    v_suffix := substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    v_name := left(v_base, greatest(length(v_base), 30 - length(v_suffix) - 1)) || '_' || v_suffix;
    if v_attempt > 10 then
      v_name := 'user_' || replace(gen_random_uuid()::text, '-', '');
      exit;
    end if;
  end loop;

  -- Bootstrap check: configured initial admin email AND no active admin yet.
  select value ->> 'email' into v_initial_email
    from public.app_config
   where key = 'initial_admin_email';

  v_is_first_admin :=
    v_initial_email is not null
    and lower(new.email) = lower(trim(v_initial_email))
    and not exists (
      select 1 from public.profiles where role = 'admin' and is_active = true
    );

  insert into public.profiles (id, username, display_name, role, is_active)
  values (
    new.id,
    v_name,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), v_name),
    case when v_is_first_admin then 'admin' else 'member' end,
    true
  )
  on conflict (id) do nothing;

  -- Lock the bootstrap config once claimed so another signup cannot be promoted.
  if v_is_first_admin then
    update public.app_config
       set locked = true, updated_at = now()
     where key = 'initial_admin_email';
  end if;

  return new;
exception
  when others then
    -- Never block authentication because of profile bootstrap errors.
    raise warning 'handle_new_user failed for %: %', new.id, sqlerrm;
    return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- Trigger: prevent_role_escalation()
-- Non-admin callers cannot change role / is_active / id on their own profile;
-- admins cannot demote or deactivate the last active admin (also enforced by
-- admin_set_user_role / admin_set_user_active).
-- ----------------------------------------------------------------------------
create or replace function public.prevent_role_escalation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Protect identity and privilege columns from all direct DML except the
  -- bootstrap trigger running during signup (which is an INSERT, not UPDATE).
  if new.id is distinct from old.id
     or new.role is distinct from old.role
     or new.is_active is distinct from old.is_active
  then
    if not public.is_admin() then
      raise exception 'Forbidden: cannot modify role, is_active or id' using errcode = '42501';
    end if;

    if old.role = 'admin' and old.is_active
       and (new.role <> 'admin' or new.is_active = false)
    then
      if (select count(*) from public.profiles where role = 'admin' and is_active = true) <= 1 then
        raise exception 'Cannot demote or deactivate the last active admin' using errcode = 'P0001';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_prevent_role_escalation on public.profiles;
create trigger profiles_prevent_role_escalation
  before update on public.profiles
  for each row execute function public.prevent_role_escalation();

-- ----------------------------------------------------------------------------
-- Trigger: prevent_last_admin_delete()
-- ----------------------------------------------------------------------------
create or replace function public.prevent_last_admin_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.role = 'admin' and old.is_active then
    if (select count(*) from public.profiles where role = 'admin' and is_active = true) <= 1 then
      raise exception 'Cannot delete the last active admin' using errcode = 'P0001';
    end if;
  end if;
  return old;
end;
$$;

drop trigger if exists profiles_prevent_last_admin_delete on public.profiles;
create trigger profiles_prevent_last_admin_delete
  before delete on public.profiles
  for each row execute function public.prevent_last_admin_delete();

-- ----------------------------------------------------------------------------
-- Trigger: set_updated_at()
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'categories', 'sections', 'nav_items', 'content',
    'comments', 'site_settings', 'app_config', 'reports', 'submissions'
  ] loop
    execute format('drop trigger if exists %I on public.%I', 'trg_' || t || '_updated_at', t);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
      'trg_' || t || '_updated_at', t
    );
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- Trigger: log_activity()
-- Best-effort audit logging. Wrapped in an exception handler so a logging
-- failure can never roll back the wrapped business transaction.
-- Only safe, small scalar fields are stored (never bodies, emails of other
-- users, tokens, passwords or secrets).
-- ----------------------------------------------------------------------------
create or replace function public.log_activity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_action text := tg_table_name || '.' || lower(tg_op);
  v_entity_id text;
  v_detail jsonb := '{}'::jsonb;
begin
  if tg_op = 'DELETE' then
    if tg_table_name = 'site_settings' then
      v_entity_id := old.key;
    else
      v_entity_id := old.id::text;
    end if;
  else
    if tg_table_name = 'site_settings' then
      v_entity_id := new.key;
    else
      v_entity_id := new.id::text;
    end if;

    if tg_table_name = 'content' then
      v_detail := jsonb_build_object(
        'title', left(coalesce(new.title, ''), 200),
        'slug', left(coalesce(new.slug, ''), 200),
        'status', new.status,
        'visibility', new.visibility
      );
    elsif tg_table_name = 'categories' or tg_table_name = 'sections' then
      v_detail := jsonb_build_object('name', left(coalesce(new.name, ''), 120), 'is_visible', new.is_visible);
    elsif tg_table_name = 'nav_items' then
      v_detail := jsonb_build_object('label', left(coalesce(new.label, ''), 120), 'href', left(coalesce(new.href, ''), 200));
    elsif tg_table_name = 'site_settings' then
      v_detail := jsonb_build_object('key', new.key);
    elsif tg_table_name = 'media' then
      v_detail := jsonb_build_object('filename', left(coalesce(new.filename, ''), 200), 'path', left(coalesce(new.path, ''), 300));
    elsif tg_table_name = 'comments' then
      v_detail := jsonb_build_object('content_id', new.content_id, 'status', new.status);
    elsif tg_table_name = 'reports' then
      v_detail := jsonb_build_object('status', new.status, 'content_id', new.content_id);
    elsif tg_table_name = 'submissions' then
      v_detail := jsonb_build_object('status', new.status, 'type', new.type);
    elsif tg_table_name = 'profiles' then
      v_detail := jsonb_build_object(
        'username', left(coalesce(new.username, ''), 60),
        'role', new.role,
        'is_active', new.is_active
      );
    end if;
  end if;

  insert into public.activity_logs (actor_id, actor_email, action, entity_type, entity_id, detail)
  values (
    auth.uid(),
    auth.jwt() ->> 'email',
    v_action,
    tg_table_name,
    v_entity_id,
    v_detail
  );
  return null;
exception
  when others then
    raise warning 'log_activity failed for %.%: %', tg_table_name, tg_op, sqlerrm;
    return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'content', 'categories', 'sections', 'nav_items', 'site_settings',
    'media', 'reports', 'submissions', 'comments', 'profiles'
  ] loop
    execute format('drop trigger if exists %I on public.%I', 'trg_' || t || '_log_activity', t);
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.log_activity()',
      'trg_' || t || '_log_activity', t
    );
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- Attribution triggers: frontend inserts omit user-id columns; fill them from
-- auth.uid() so RLS WITH CHECK policies stay strict (= auth.uid()).
-- ----------------------------------------------------------------------------
create or replace function public.set_comment_author()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.author_id is null then
    new.author_id := auth.uid();
  end if;
  new.status := coalesce(new.status, 'approved');
  return new;
end;
$$;

create or replace function public.set_submitter_id()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.submitter_id is null then
    new.submitter_id := auth.uid();
  end if;
  return new;
end;
$$;

create or replace function public.set_reporter_id()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.reporter_id is null then
    new.reporter_id := auth.uid();
  end if;
  return new;
end;
$$;

create or replace function public.set_error_log_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.user_id is null then
    new.user_id := auth.uid();
  end if;
  return new;
end;
$$;

-- Non-admin users may only edit the body of their own comments.
create or replace function public.prevent_comment_status_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin()
     and (new.status is distinct from old.status
          or new.content_id is distinct from old.content_id
          or new.author_id is distinct from old.author_id
          or new.parent_id is distinct from old.parent_id
          or new.id is distinct from old.id)
  then
    raise exception 'Forbidden: only comment body may be edited' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_comments_set_author on public.comments;
create trigger trg_comments_set_author
  before insert on public.comments
  for each row execute function public.set_comment_author();

drop trigger if exists trg_submissions_set_submitter on public.submissions;
create trigger trg_submissions_set_submitter
  before insert on public.submissions
  for each row execute function public.set_submitter_id();

drop trigger if exists trg_reports_set_reporter on public.reports;
create trigger trg_reports_set_reporter
  before insert on public.reports
  for each row execute function public.set_reporter_id();

drop trigger if exists trg_error_logs_set_user on public.error_logs;
create trigger trg_error_logs_set_user
  before insert on public.error_logs
  for each row execute function public.set_error_log_user();

drop trigger if exists trg_comments_body_only on public.comments;
create trigger trg_comments_body_only
  before update on public.comments
  for each row execute function public.prevent_comment_status_change();

-- End of 002 / FUNCTIONS, RPCs AND TRIGGERS
