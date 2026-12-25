-- ============================================================================
-- 003 / ROW LEVEL SECURITY POLICIES
-- Run order: after 20260101000100_functions_triggers.sql
-- Safe to re-run: every policy is dropped before being recreated.
--
-- Design notes:
--   * RLS is enabled AND forced on all 14 public tables.
--   * Role checks call public.is_admin() / public.is_editor(), which are
--     SECURITY DEFINER with pinned search_path and therefore bypass RLS on
--     public.profiles (no infinite recursion).
--   * activity_logs is strictly append-only: SELECT + INSERT (admin) only,
--     never UPDATE or DELETE for any role.
--   * Anonymous visitors can only read published public content, visible
--     taxonomy/navigation, allowlisted site_settings, public media metadata,
--     approved comments on public content, and can submit contact forms.
-- ============================================================================

-- Enable + force RLS on all application tables -------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'categories', 'sections', 'nav_items', 'content',
    'comments', 'bookmarks', 'media', 'site_settings', 'app_config',
    'activity_logs', 'error_logs', 'reports', 'submissions'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

-- ============================================================================
-- 1. profiles
-- ============================================================================
drop policy if exists app_profiles_select_own on public.profiles;
create policy app_profiles_select_own on public.profiles
  for select to authenticated
  using (id = auth.uid());

-- Narrow public read: only active authors of published public content, so the
-- frontend can display author names/avatars without exposing the user directory.
drop policy if exists app_profiles_select_public_authors on public.profiles;
create policy app_profiles_select_public_authors on public.profiles
  for select to anon, authenticated
  using (
    is_active = true
    and exists (
      select 1 from public.content c
      where c.author_id = profiles.id
        and c.status = 'published'
        and c.visibility = 'public'
        and (c.published_at is null or c.published_at <= now())
    )
  );

drop policy if exists app_profiles_select_admin on public.profiles;
create policy app_profiles_select_admin on public.profiles
  for select to authenticated
  using (public.is_admin());

-- Role/is_active/id changes are blocked by prevent_role_escalation() trigger.
drop policy if exists app_profiles_update_own on public.profiles;
create policy app_profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

drop policy if exists app_profiles_insert_admin on public.profiles;
create policy app_profiles_insert_admin on public.profiles
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists app_profiles_update_admin on public.profiles;
create policy app_profiles_update_admin on public.profiles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists app_profiles_delete_admin on public.profiles;
create policy app_profiles_delete_admin on public.profiles
  for delete to authenticated
  using (public.is_admin());

-- ============================================================================
-- 2. categories
-- ============================================================================
drop policy if exists app_categories_select_public on public.categories;
create policy app_categories_select_public on public.categories
  for select to anon, authenticated
  using (is_visible = true);

drop policy if exists app_categories_select_editor on public.categories;
create policy app_categories_select_editor on public.categories
  for select to authenticated
  using (public.is_editor());

drop policy if exists app_categories_insert_editor on public.categories;
create policy app_categories_insert_editor on public.categories
  for insert to authenticated
  with check (public.is_editor());

drop policy if exists app_categories_update_editor on public.categories;
create policy app_categories_update_editor on public.categories
  for update to authenticated
  using (public.is_editor())
  with check (public.is_editor());

drop policy if exists app_categories_delete_editor on public.categories;
create policy app_categories_delete_editor on public.categories
  for delete to authenticated
  using (public.is_editor());

drop policy if exists app_categories_all_admin on public.categories;
create policy app_categories_all_admin on public.categories
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ============================================================================
-- 3. sections
-- ============================================================================
drop policy if exists app_sections_select_public on public.sections;
create policy app_sections_select_public on public.sections
  for select to anon, authenticated
  using (is_visible = true);

drop policy if exists app_sections_select_editor on public.sections;
create policy app_sections_select_editor on public.sections
  for select to authenticated
  using (public.is_editor());

drop policy if exists app_sections_insert_editor on public.sections;
create policy app_sections_insert_editor on public.sections
  for insert to authenticated
  with check (public.is_editor());

drop policy if exists app_sections_update_editor on public.sections;
create policy app_sections_update_editor on public.sections
  for update to authenticated
  using (public.is_editor())
  with check (public.is_editor());

drop policy if exists app_sections_delete_editor on public.sections;
create policy app_sections_delete_editor on public.sections
  for delete to authenticated
  using (public.is_editor());

drop policy if exists app_sections_all_admin on public.sections;
create policy app_sections_all_admin on public.sections
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ============================================================================
-- 4. nav_items
-- ============================================================================
drop policy if exists app_nav_items_select_public on public.nav_items;
create policy app_nav_items_select_public on public.nav_items
  for select to anon, authenticated
  using (is_visible = true);

drop policy if exists app_nav_items_select_editor on public.nav_items;
create policy app_nav_items_select_editor on public.nav_items
  for select to authenticated
  using (public.is_editor());

drop policy if exists app_nav_items_insert_editor on public.nav_items;
create policy app_nav_items_insert_editor on public.nav_items
  for insert to authenticated
  with check (public.is_editor());

drop policy if exists app_nav_items_update_editor on public.nav_items;
create policy app_nav_items_update_editor on public.nav_items
  for update to authenticated
  using (public.is_editor())
  with check (public.is_editor());

drop policy if exists app_nav_items_delete_editor on public.nav_items;
create policy app_nav_items_delete_editor on public.nav_items
  for delete to authenticated
  using (public.is_editor());

drop policy if exists app_nav_items_all_admin on public.nav_items;
create policy app_nav_items_all_admin on public.nav_items
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ============================================================================
-- 5. content
-- ============================================================================
drop policy if exists app_content_select_public on public.content;
create policy app_content_select_public on public.content
  for select to anon, authenticated
  using (
    status = 'published'
    and visibility = 'public'
    and (published_at is null or published_at <= now())
  );

drop policy if exists app_content_select_members on public.content;
create policy app_content_select_members on public.content
  for select to authenticated
  using (
    status = 'published'
    and visibility = 'members'
    and (published_at is null or published_at <= now())
  );

drop policy if exists app_content_select_editor on public.content;
create policy app_content_select_editor on public.content
  for select to authenticated
  using (public.is_editor());

drop policy if exists app_content_insert_editor on public.content;
create policy app_content_insert_editor on public.content
  for insert to authenticated
  with check (public.is_editor());

drop policy if exists app_content_update_editor on public.content;
create policy app_content_update_editor on public.content
  for update to authenticated
  using (public.is_editor())
  with check (public.is_editor());

drop policy if exists app_content_delete_editor on public.content;
create policy app_content_delete_editor on public.content
  for delete to authenticated
  using (public.is_editor());

drop policy if exists app_content_all_admin on public.content;
create policy app_content_all_admin on public.content
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ============================================================================
-- 6. comments
-- ============================================================================
drop policy if exists app_comments_select_public_approved on public.comments;
create policy app_comments_select_public_approved on public.comments
  for select to anon, authenticated
  using (
    status = 'approved'
    and exists (
      select 1 from public.content c
      where c.id = comments.content_id
        and c.status = 'published'
        and c.visibility = 'public'
        and (c.published_at is null or c.published_at <= now())
    )
  );

drop policy if exists app_comments_select_members_approved on public.comments;
create policy app_comments_select_members_approved on public.comments
  for select to authenticated
  using (
    status = 'approved'
    and exists (
      select 1 from public.content c
      where c.id = comments.content_id
        and c.status = 'published'
        and c.visibility = 'members'
        and (c.published_at is null or c.published_at <= now())
    )
  );

drop policy if exists app_comments_select_own on public.comments;
create policy app_comments_select_own on public.comments
  for select to authenticated
  using (author_id = auth.uid());

drop policy if exists app_comments_select_editor on public.comments;
create policy app_comments_select_editor on public.comments
  for select to authenticated
  using (public.is_editor());

-- Trigger set_comment_author() fills author_id from auth.uid(); default
-- status is 'approved' so new comments appear immediately.
drop policy if exists app_comments_insert_authenticated on public.comments;
create policy app_comments_insert_authenticated on public.comments
  for insert to authenticated
  with check (author_id = auth.uid() and status = 'approved');

-- Only body is editable by the author (enforced by
-- prevent_comment_status_change() trigger).
drop policy if exists app_comments_update_own on public.comments;
create policy app_comments_update_own on public.comments
  for update to authenticated
  using (author_id = auth.uid())
  with check (author_id = auth.uid());

drop policy if exists app_comments_insert_editor on public.comments;
create policy app_comments_insert_editor on public.comments
  for insert to authenticated
  with check (public.is_editor());

drop policy if exists app_comments_update_editor on public.comments;
create policy app_comments_update_editor on public.comments
  for update to authenticated
  using (public.is_editor())
  with check (public.is_editor());

drop policy if exists app_comments_delete_editor on public.comments;
create policy app_comments_delete_editor on public.comments
  for delete to authenticated
  using (public.is_editor());

drop policy if exists app_comments_all_admin on public.comments;
create policy app_comments_all_admin on public.comments
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ============================================================================
-- 7. bookmarks
-- ============================================================================
drop policy if exists app_bookmarks_select_own on public.bookmarks;
create policy app_bookmarks_select_own on public.bookmarks
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists app_bookmarks_insert_own on public.bookmarks;
create policy app_bookmarks_insert_own on public.bookmarks
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists app_bookmarks_delete_own on public.bookmarks;
create policy app_bookmarks_delete_own on public.bookmarks
  for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists app_bookmarks_select_admin on public.bookmarks;
create policy app_bookmarks_select_admin on public.bookmarks
  for select to authenticated
  using (public.is_admin());

drop policy if exists app_bookmarks_insert_admin on public.bookmarks;
create policy app_bookmarks_insert_admin on public.bookmarks
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists app_bookmarks_update_admin on public.bookmarks;
create policy app_bookmarks_update_admin on public.bookmarks
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists app_bookmarks_delete_admin on public.bookmarks;
create policy app_bookmarks_delete_admin on public.bookmarks
  for delete to authenticated
  using (public.is_admin());

-- ============================================================================
-- 8. media (metadata for public bucket files)
-- ============================================================================
drop policy if exists app_media_select_public on public.media;
create policy app_media_select_public on public.media
  for select to anon, authenticated
  using (true);

drop policy if exists app_media_insert_editor on public.media;
create policy app_media_insert_editor on public.media
  for insert to authenticated
  with check (public.is_editor());

drop policy if exists app_media_update_editor on public.media;
create policy app_media_update_editor on public.media
  for update to authenticated
  using (public.is_editor())
  with check (public.is_editor());

drop policy if exists app_media_delete_editor on public.media;
create policy app_media_delete_editor on public.media
  for delete to authenticated
  using (public.is_editor());

drop policy if exists app_media_insert_admin on public.media;
create policy app_media_insert_admin on public.media
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists app_media_update_admin on public.media;
create policy app_media_update_admin on public.media
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists app_media_delete_admin on public.media;
create policy app_media_delete_admin on public.media
  for delete to authenticated
  using (public.is_admin());

-- ============================================================================
-- 9. site_settings (public allowlist = same 15 keys as assets/js/api.js)
-- Never store API keys, SMTP credentials, or service_role keys here.
-- ============================================================================
drop policy if exists app_site_settings_select_public on public.site_settings;
create policy app_site_settings_select_public on public.site_settings
  for select to anon, authenticated
  using (
    key in (
      'site_name', 'tagline', 'description', 'hero_title', 'hero_body', 'accent_color',
      'logo_url', 'og_image', 'contact_email', 'footer_text', 'social_links',
      'allow_registration', 'comments_enabled', 'maintenance_mode', 'items_per_page'
    )
  );

drop policy if exists app_site_settings_select_admin on public.site_settings;
create policy app_site_settings_select_admin on public.site_settings
  for select to authenticated
  using (public.is_admin());

drop policy if exists app_site_settings_insert_admin on public.site_settings;
create policy app_site_settings_insert_admin on public.site_settings
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists app_site_settings_update_admin on public.site_settings;
create policy app_site_settings_update_admin on public.site_settings
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists app_site_settings_delete_admin on public.site_settings;
create policy app_site_settings_delete_admin on public.site_settings
  for delete to authenticated
  using (public.is_admin());

-- ============================================================================
-- 10. app_config (no public read; admin only)
-- ============================================================================
drop policy if exists app_app_config_select_admin on public.app_config;
create policy app_app_config_select_admin on public.app_config
  for select to authenticated
  using (public.is_admin());

drop policy if exists app_app_config_insert_admin on public.app_config;
create policy app_app_config_insert_admin on public.app_config
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists app_app_config_update_admin on public.app_config;
create policy app_app_config_update_admin on public.app_config
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists app_app_config_delete_admin on public.app_config;
create policy app_app_config_delete_admin on public.app_config
  for delete to authenticated
  using (public.is_admin());

-- ============================================================================
-- 11. activity_logs (STRICTLY APPEND-ONLY: no UPDATE / DELETE policies)
-- ============================================================================
drop policy if exists app_activity_logs_select_admin on public.activity_logs;
create policy app_activity_logs_select_admin on public.activity_logs
  for select to authenticated
  using (public.is_admin());

drop policy if exists app_activity_logs_insert_admin on public.activity_logs;
create policy app_activity_logs_insert_admin on public.activity_logs
  for insert to authenticated
  with check (public.is_admin());

-- ============================================================================
-- 12. error_logs
-- ============================================================================
drop policy if exists app_error_logs_select_own on public.error_logs;
create policy app_error_logs_select_own on public.error_logs
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists app_error_logs_select_admin on public.error_logs;
create policy app_error_logs_select_admin on public.error_logs
  for select to authenticated
  using (public.is_admin());

-- Trigger set_error_log_user() fills user_id from auth.uid().
drop policy if exists app_error_logs_insert_authenticated on public.error_logs;
create policy app_error_logs_insert_authenticated on public.error_logs
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists app_error_logs_delete_admin on public.error_logs;
create policy app_error_logs_delete_admin on public.error_logs
  for delete to authenticated
  using (public.is_admin());

-- ============================================================================
-- 13. reports
-- ============================================================================
drop policy if exists app_reports_select_own on public.reports;
create policy app_reports_select_own on public.reports
  for select to authenticated
  using (reporter_id = auth.uid());

drop policy if exists app_reports_select_admin on public.reports;
create policy app_reports_select_admin on public.reports
  for select to authenticated
  using (public.is_admin());

-- Trigger set_reporter_id() fills reporter_id from auth.uid().
drop policy if exists app_reports_insert_authenticated on public.reports;
create policy app_reports_insert_authenticated on public.reports
  for insert to authenticated
  with check (
    (reporter_id = auth.uid() or reporter_id is null)
    and status = 'open'
    and handled_by is null
    and resolution_note = ''
  );

drop policy if exists app_reports_insert_admin on public.reports;
create policy app_reports_insert_admin on public.reports
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists app_reports_update_admin on public.reports;
create policy app_reports_update_admin on public.reports
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists app_reports_delete_admin on public.reports;
create policy app_reports_delete_admin on public.reports
  for delete to authenticated
  using (public.is_admin());

-- ============================================================================
-- 14. submissions (anon contact form allowed, locked to safe defaults)
-- ============================================================================
drop policy if exists app_submissions_select_own on public.submissions;
create policy app_submissions_select_own on public.submissions
  for select to authenticated
  using (submitter_id = auth.uid());

drop policy if exists app_submissions_select_admin on public.submissions;
create policy app_submissions_select_admin on public.submissions
  for select to authenticated
  using (public.is_admin());

-- Anonymous contact form: no submitter, new status, no admin fields.
drop policy if exists app_submissions_insert_anon on public.submissions;
create policy app_submissions_insert_anon on public.submissions
  for insert to anon
  with check (
    submitter_id is null
    and status = 'new'
    and handled_by is null
    and admin_note = ''
  );

-- Trigger set_submitter_id() fills submitter_id from auth.uid() when logged in.
drop policy if exists app_submissions_insert_authenticated on public.submissions;
create policy app_submissions_insert_authenticated on public.submissions
  for insert to authenticated
  with check (
    (submitter_id = auth.uid() or submitter_id is null)
    and status = 'new'
    and handled_by is null
    and admin_note = ''
  );

drop policy if exists app_submissions_insert_admin on public.submissions;
create policy app_submissions_insert_admin on public.submissions
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists app_submissions_update_admin on public.submissions;
create policy app_submissions_update_admin on public.submissions
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists app_submissions_delete_admin on public.submissions;
create policy app_submissions_delete_admin on public.submissions
  for delete to authenticated
  using (public.is_admin());

-- ============================================================================
-- Storage: buckets and objects
-- ============================================================================
alter table storage.objects enable row level security;
alter table storage.buckets enable row level security;

-- Public buckets may be listed (used by adminHealthCheck in api.js).
drop policy if exists app_buckets_select_public on storage.buckets;
create policy app_buckets_select_public on storage.buckets
  for select to anon, authenticated
  using (public = true);

-- Public read of files in the two public buckets.
drop policy if exists app_objects_select_public on storage.objects;
create policy app_objects_select_public on storage.objects
  for select to anon, authenticated
  using (bucket_id in ('media', 'avatars'));

-- 'media' bucket: editors/admins only.
drop policy if exists app_objects_insert_media_editor on storage.objects;
create policy app_objects_insert_media_editor on storage.objects
  for insert to authenticated
  with check (bucket_id = 'media' and public.is_editor());

drop policy if exists app_objects_update_media_editor on storage.objects;
create policy app_objects_update_media_editor on storage.objects
  for update to authenticated
  using (bucket_id = 'media' and public.is_editor())
  with check (bucket_id = 'media' and public.is_editor());

drop policy if exists app_objects_delete_media_editor on storage.objects;
create policy app_objects_delete_media_editor on storage.objects
  for delete to authenticated
  using (bucket_id = 'media' and public.is_editor());

-- 'avatars' bucket: owner folder (<uid>/...) or admin.
drop policy if exists app_objects_insert_avatar_owner on storage.objects;
create policy app_objects_insert_avatar_owner on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

drop policy if exists app_objects_update_avatar_owner on storage.objects;
create policy app_objects_update_avatar_owner on storage.objects
  for update to authenticated
  using (
    bucket_id = 'avatars'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  )
  with check (
    bucket_id = 'avatars'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

drop policy if exists app_objects_delete_avatar_owner on storage.objects;
create policy app_objects_delete_avatar_owner on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatars'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

-- End of 003 / ROW LEVEL SECURITY POLICIES
