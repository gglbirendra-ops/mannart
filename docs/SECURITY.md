# Security Model — Zero-Build Static App + Supabase

This document describes the security architecture of the database layer defined in `supabase/`, the threat model, the exact Row Level Security (RLS) contract, and a verification checklist for QA.

## 1. Architecture & Trust Boundaries

The frontend is a static site (HTML/CSS/ES modules) that talks directly to Supabase PostgREST, GoTrue (Auth) and Storage using the **publishable/anon key**. There is no application server and no service_role key in browser code.

```
Browser (untrusted) ──anon JWT / user JWT──▶ Supabase API Gateway
                                              ├── Auth (GoTrue)
                                              ├── PostgREST  ──▶ Postgres (RLS enforced)
                                              └── Storage    ──▶ storage.objects (RLS enforced)
```

**Trust boundaries**
1. **Anonymous visitor** — holds only the public anon key. Can read public content and submit the contact form.
2. **Signed-in member (`role='member'`)** — holds a user JWT (`sub` = `auth.uid()`). Can read member-visible content, manage their own profile, comments, bookmarks, reports, submissions and error logs.
3. **Editor (`role='editor'`)** — can manage content, taxonomy, navigation, media and comments.
4. **Admin (`role='admin'`, `is_active=true`)** — full control of application data, settings, moderation, logs and user roles/status.
5. **Database definer functions** — `SECURITY DEFINER` with `set search_path = public, pg_temp`, used for privilege checks and controlled aggregation. They never accept raw SQL or secrets.

**Key principle:** every privilege decision is enforced in Postgres by RLS policies, triggers and explicit function guards. Hiding UI controls is cosmetic only; an attacker calling the REST API directly must hit the same policies.

## 2. Threat Model

| Threat | Mitigation |
| --- | --- |
| Anonymous user reads drafts, private content, `app_config`, non-public settings, logs or profiles | RLS allows only published+public content, visible taxonomy/nav, 15-key settings allowlist, public media metadata and approved comments on public content; `app_config`, `activity_logs`, `error_logs` have no anon SELECT |
| Privilege escalation by editing own `profiles.role` / `is_active` / `id` | `prevent_role_escalation()` BEFORE UPDATE trigger blocks all non-admin changes to those columns; only `admin_set_user_role()` / `admin_set_user_active()` RPCs (admin-guarded, logged) may change them |
| Account takeover of the admin bootstrap | No admin password or API key is in the repo; `setup_admin.sql` only pins an email, and `handle_new_user()` promotes at most one matching signup while no active admin exists, then locks `app_config` |
| Lockout by deleting/demoting/deactivating the last admin | `prevent_last_admin_delete()`, `prevent_role_escalation()`, `admin_set_user_role()`, `admin_set_user_active()` all refuse to remove the last active admin |
| RLS recursion via `is_admin()` querying `profiles` | `is_admin()` and `is_editor()` are `SECURITY DEFINER` with pinned `search_path`, bypassing `profiles` RLS |
| Forged ownership (inserting comments/bookmarks/reports/errors as another user, or setting `status='approved'`/`handled_by`) | BEFORE INSERT attribution triggers fill `auth.uid()`; WITH CHECK policies pin `author_id`/`user_id` to `auth.uid()` and lock moderation/admin fields to defaults |
| Comment status tampering by authors | `prevent_comment_status_change()` restricts non-admin UPDATEs to `body` only |
| Secret leakage via `site_settings` | Writes are admin-only; public read is a 15-key allowlist; documentation forbids storing keys/tokens in settings |
| Audit log tampering | `activity_logs` has SELECT+INSERT (admin) only — no UPDATE/DELETE policies for any role; logging trigger is best-effort and cannot roll back business writes |
| Storage abuse (uploading to arbitrary buckets or another user's avatar folder) | Bucket MIME/size limits; `storage.objects` policies restrict `media` writes to editors/admins and `avatars` writes to `<uid>/...` or admin |
| Spam in reports/submissions | Anon `submissions` INSERT is restricted to `submitter_id is null`, `status='new'`, `handled_by is null`, `admin_note=''`; frontend truncates fields; hosting-level rate limiting recommended |

## 3. RLS Policy Matrix

All 14 `public` tables have `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`. Default deny: anything not listed is denied. `is_admin()` = `profiles.role='admin' AND is_active=true`; `is_editor()` = `role IN ('editor','admin') AND is_active=true`.

| Table | anon | authenticated (member) | editor | admin |
| --- | --- | --- | --- | --- |
| `profiles` | SELECT active authors of published public content only | SELECT own; UPDATE own non-privilege fields (trigger-enforced) | same as member | SELECT / INSERT / UPDATE / DELETE all |
| `categories` | SELECT where `is_visible` | same as anon | SELECT / INSERT / UPDATE / DELETE all | full |
| `sections` | SELECT where `is_visible` | same as anon | SELECT / INSERT / UPDATE / DELETE all | full |
| `nav_items` | SELECT where `is_visible` | same as anon | SELECT / INSERT / UPDATE / DELETE all | full |
| `content` | SELECT `status='published' AND visibility='public'` and not future-dated | + SELECT `visibility='members'` when published | SELECT / INSERT / UPDATE / DELETE all | full |
| `comments` | SELECT `status='approved'` on published public content | + approved on published members content; SELECT own; INSERT own (`author_id=auth.uid()`, `status='approved'`); UPDATE own `body` only | SELECT / INSERT / UPDATE / DELETE all | full |
| `bookmarks` | — | SELECT / INSERT / DELETE where `user_id=auth.uid()` | same as member | full |
| `media` | SELECT all (public bucket metadata) | same as anon | SELECT / INSERT / UPDATE / DELETE all | full |
| `site_settings` | SELECT 15-key public allowlist | same as anon | same as anon (**no writes**) | SELECT / INSERT / UPDATE / DELETE all |
| `app_config` | — | — | — | SELECT / INSERT / UPDATE / DELETE all |
| `activity_logs` | — | — | — | **SELECT + INSERT only (append-only)** |
| `error_logs` | — | SELECT own `user_id`; INSERT own `user_id` | same as member | SELECT all; DELETE; no UPDATE |
| `reports` | — | SELECT own; INSERT with `reporter_id=auth.uid()`, `status='open'`, `handled_by=null`, `resolution_note=''` | same as member | full |
| `submissions` | INSERT with `submitter_id=null`, `status='new'`, `handled_by=null`, `admin_note=''` | SELECT own; INSERT with safe defaults (trigger fills `submitter_id`) | same as member | full |

**Public `site_settings` allowlist (15 keys, identical to `assets/js/api.js`):**
`site_name`, `tagline`, `description`, `hero_title`, `hero_body`, `accent_color`, `logo_url`, `og_image`, `contact_email`, `footer_text`, `social_links`, `allow_registration`, `comments_enabled`, `maintenance_mode`, `items_per_page`.

**Storage (`storage.objects` / `storage.buckets`)**

| Resource | anon | authenticated | editor | admin |
| --- | --- | --- | --- | --- |
| `storage.buckets` (`public = true`) | SELECT | SELECT | SELECT | SELECT |
| `media/*` | SELECT | SELECT | SELECT / INSERT / UPDATE / DELETE | full |
| `avatars/<uid>/*` | SELECT | SELECT / INSERT / UPDATE / DELETE own folder | own folder | full |

Bucket limits: `media` — 10 MB, `image/jpeg`, `image/png`, `image/webp`, `image/gif`, `image/svg+xml`, `application/pdf`; `avatars` — 2 MB, `image/jpeg`, `image/png`, `image/webp`, `image/gif`.

**Function access**

| Function | Security | Allowed roles | Guard |
| --- | --- | --- | --- |
| `is_admin()`, `is_editor()` | DEFINER, stable | authenticated | reads `profiles` directly |
| `get_public_stats()` | DEFINER, stable | anon, authenticated | aggregate counts only |
| `increment_content_views(uuid)` | DEFINER | anon, authenticated | updates only published public content |
| `search_content(...)` | INVOKER, stable | anon, authenticated | RLS applies automatically |
| `admin_get_stats()` | DEFINER, stable | authenticated | raises `Forbidden` (`42501`) unless `is_admin()` |
| `admin_set_user_role(uuid,text)` | DEFINER | authenticated | `is_admin()`, valid role, last-admin protection, audit log |
| `admin_set_user_active(uuid,boolean)` | DEFINER | authenticated | `is_admin()`, last-admin protection, audit log |

## 4. Admin Bootstrap Procedure

No administrator credentials are stored in the repository. Bootstrap is email-gated and self-service:

1. Run the migrations in order in the **Supabase SQL Editor**:
   - `supabase/migrations/20260101000000_init_schema.sql`
   - `supabase/migrations/20260101000100_functions_triggers.sql`
   - `supabase/migrations/20260101000200_rls_policies.sql`
2. Open `supabase/setup_admin.sql` (pre-configured for `gglbirendra@gmail.com`; edit the email if desired) and run it. It writes `app_config['initial_admin_email']` with `locked = true`. If an active admin already exists, the script is a no-op.
3. In Supabase **Authentication → Providers → Email**, enable Email provider. On the free tier, either confirm emails or add your own SMTP (see §8).
4. Sign up in the web app using **that exact email** and a password you choose.
   - `handle_new_user()` creates `profiles` (unique username derived from the email local part, `display_name` from `raw_user_meta_data`).
   - If `lower(new.email) = lower(initial_admin_email)` and **no active admin exists**, the profile gets `role='admin'` and `app_config` is locked.
   - All subsequent signups get `role='member'`, even if `app_config` is later edited, because an active admin now exists.
5. Verify: `select id, username, role from public.profiles where role = 'admin';` should return exactly your account.
6. Optionally run `supabase/seed.sql` for starter content, then promote trusted editors via admin dashboard → Users, which calls `admin_set_user_role`.

**Recovery:** if you lose access to the admin account, use Supabase Auth's password recovery (or change the email in **Authentication → Users**) to sign in again. If the account itself was deleted, restore access via the SQL Editor by promoting a known active profile (`update public.profiles set role='admin' where id = '<uuid>';`), then re-lock `app_config`.

## 5. Secrets Handling

- **Never** put `service_role` keys, JWT secrets, database passwords, SMTP passwords or OAuth client secrets in `config.js`, `site_settings`, `app_config`, `seed.sql` or any client-side file.
- `config.js` / `config.example.js` should contain only the project URL and the **anon/publishable** key. The anon key is public by design (see §8).
- Keep secrets in Supabase project settings (Auth → SMTP, Auth → Providers, Database → Connection string) or a server-side secret manager if you later add edge functions.
- `site_settings` is a **public** key/value store (the 15 allowlisted keys are readable by anyone); treat all values as public display configuration.
- Rotate keys in the Supabase dashboard if a `service_role` key is ever accidentally committed; revoke leaked user sessions via Auth → Users if an account is compromised.

## 6. Security Headers

Because the app is static, set headers at your host (Netlify `_headers`, Vercel `vercel.json`, Cloudflare, etc.):

```
/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Content-Security-Policy: default-src 'self'; script-src 'self' https://*.supabase.co; connect-src 'self' https://*.supabase.co; img-src 'self' data: https://*.supabase.co; style-src 'self' 'unsafe-inline'; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'
  Strict-Transport-Security: max-age=31536000; includeSubDomains
```

Adjust `script-src`/`img-src` if you embed third-party media. Enforce HTTPS (HSTS) in production. Store uploaded SVGs in the public `media` bucket knowing that SVG can contain scripts — prefer raster uploads for untrusted contributors, or serve uploads from a separate origin with `Content-Disposition: attachment` for `application/pdf` and `image/svg+xml`.

## 7. Password Recovery & Session Flow

- `resetPassword(email)` calls `auth.resetPasswordForEmail` with `redirectTo: /reset.html`; GoTrue sends a single-use, time-limited recovery link.
- `/reset.html` exchanges the recovery token for a session and calls `updatePassword(newPassword)` (`auth.updateUser`).
- Supabase Auth hashes passwords with bcrypt, enforces the project's minimum password length, and stores no plaintext passwords in `public` tables.
- Email change (`auth.updateUser({ email })`) triggers a confirmation email to the new address by default; `profiles.id` stays stable because it references `auth.users.id`.
- To invalidate a compromised session, revoke refresh tokens via the Supabase dashboard (Auth → Users → sign out / delete session) or ban the user with `admin_set_user_active(userId, false)`.

## 8. Rate Limits & Known Limitations

- **The anon key is public by design.** It identifies the Supabase project, not a privileged user; all access is gated by RLS and JWT claims. Never confuse "public key" with "service_role key".
- **Last-admin protection:** you cannot demote, deactivate or delete the last active admin. If that admin's email becomes inaccessible, use Auth user management or SQL Editor recovery (§4). Keep at least two admins in production.
- **Free-tier email limits:** Supabase's built-in mailer is typically capped at ~2 emails/hour and restricts recipient addresses to project team members until custom SMTP is configured. This affects signup confirmations, password resets and email changes. Configure custom SMTP (or disable email confirmation during local development only) for production.
- **No database-level rate limiting:** `submissions`, `comments`, `reports` and `error_logs` can be spammed by authenticated users (and `submissions` by anonymous visitors). Enforce rate limits at the CDN/edge (Cloudflare/Netlify rules) or add a Supabase Edge Function for form submission with captcha + IP throttling.
- **Client-side error telemetry** (`error_logs`) only accepts authenticated users to limit abuse; anon errors are intentionally dropped by `api.js`.
- **Public `media` bucket** means anyone with the file URL can view uploaded files; do not upload sensitive documents there.
- **Moderation is manual:** comments default to `approved` so they appear immediately; use the admin dashboard to hide/spam abusive comments and review reports/submissions.
- **FORCE ROW LEVEL SECURITY** applies to the table owner as well; `SECURITY DEFINER` functions run as `postgres` (superuser in Supabase), which bypasses RLS intentionally and only expose the guarded operations listed above.

## 9. Audit Logging

`log_activity()` fires AFTER INSERT/UPDATE/DELETE on `content`, `categories`, `sections`, `nav_items`, `site_settings`, `media`, `reports`, `submissions`, `comments`, `profiles`, writing `actor_id`, `actor_email`, `action` (`<table>.<insert|update|delete>`), `entity_type`, `entity_id` and a small safe `detail` JSON object. Role/active changes via the admin RPCs additionally write `admin.set_user_role` / `admin.set_user_active` with before/after values.

- No comment bodies, article bodies, passwords, tokens or secrets are stored in `detail`.
- The trigger wraps its INSERT in an exception handler; a logging failure emits a warning and never rolls back the wrapped transaction.
- `activity_logs` is append-only: there are no UPDATE or DELETE policies for any role. Retention/cleanup must be performed out-of-band as `postgres` if desired.

## 10. QA Verification Checklist

Run each query in the **Supabase SQL Editor** (as `postgres`) to confirm the deployment is hardened.

```sql
-- 1. All 14 tables have RLS enabled and forced
select schemaname, tablename, rowsecurity, forcerowsecurity
  from pg_tables
 where schemaname = 'public'
 order by tablename;
-- Expect 14 rows, all true / true.

-- 2. No table has an UPDATE or DELETE policy on activity_logs
select polname, cmd from pg_policies
 where schemaname = 'public' and tablename = 'activity_logs';
-- Expect only SELECT and INSERT.

-- 3. Anon cannot read app_config / activity_logs / error_logs
set local role anon;
select * from public.app_config;          -- expect 0 rows
select * from public.activity_logs;       -- expect 0 rows
select * from public.error_logs;          -- expect 0 rows
select key from public.site_settings;     -- expect only the 15 allowlisted keys
reset role;

-- 4. Anon cannot see drafts, private or future-dated content
set local role anon;
select id, status, visibility from public.content;
-- Expect only status='published', visibility='public', published_at <= now().
reset role;

-- 5. is_admin() / is_editor() do not recurse and work for the bootstrap admin
select public.is_admin(), public.is_editor();  -- as postgres: both false (no JWT)
select id, username, role, is_active from public.profiles where role = 'admin';
-- Expect exactly the designated admin(s).

-- 6. Bootstrap config is locked and only one initial_admin_email row exists
select key, value, locked from public.app_config;
-- Expect initial_admin_email with locked = true.

-- 7. Search RPC respects RLS and returns total_count
select count(*), max(total_count) from public.search_content(p_q => 'welcome');

-- 8. RPC privilege enforcement
set local role authenticated;
select public.admin_get_stats();          -- expect ERROR: Forbidden (42501)
reset role;

-- 9. Role escalation trigger blocks direct UPDATE by non-admins
-- (Simulate an authenticated user JWT via set local request.jwt.claims)
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated"}';
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-000000000000';
-- Expect ERROR: Forbidden: cannot modify role, is_active or id (42501)
reset role;

-- 10. Last active admin cannot be demoted, deactivated or deleted
-- (Run while signed in as the admin in the app, or call admin_set_user_role
--  targeting the sole active admin — expect an exception.)

-- 11. Storage policies cover both buckets
select policyname, cmd, roles from pg_policies
 where schemaname = 'storage' and tablename = 'objects'
 order by policyname;
-- Expect app_objects_* SELECT for anon/authenticated, editor media policies,
-- and owner/admin avatar policies.

-- 12. Buckets have correct limits and MIME allowlists
select id, public, file_size_limit, allowed_mime_types from storage.buckets
 where id in ('media', 'avatars');

-- 13. Generated search_vector column and GIN index exist
select attname, generated from pg_attribute
 where attrelid = 'public.content'::regclass and attname = 'search_vector';
select indexname, indexdef from pg_indexes
 where tablename = 'content' and indexdef ilike '%gin%';

-- 14. Anon contact submission is allowed with safe defaults only
set local role anon;
insert into public.submissions (name, email, message)
values ('QA', 'qa@example.com', 'Verification message')
returning id, submitter_id, status, handled_by, admin_note;
-- Expect submitter_id NULL, status 'new', handled_by NULL, admin_note ''.
-- Delete this test row afterwards as postgres.
reset role;
delete from public.submissions where email = 'qa@example.com' and name = 'QA';
```

**Browser smoke tests (with anon key only, from DevTools console / public site):**
1. Public home, search, article and comment views load; no `42501` errors.
2. Contact form submits successfully as an anonymous visitor.
3. Sign up a normal user → `profiles.role = 'member'`; cannot view drafts or edit `role`.
4. Sign up / sign in with the bootstrap admin email → `role = 'admin'`; dashboard stats, settings, moderation and logs load.
5. Try `supabase.from('app_config').select('*')` as admin only; confirm anon gets 0 rows.
6. Upload an avatar under `<uid>/...` succeeds; uploading under another user's folder fails.
7. Upload to `media` fails for a `member` and succeeds for an `editor`/`admin`.

## 11. Migration Run Order

1. `supabase/migrations/20260101000000_init_schema.sql`
2. `supabase/migrations/20260101000100_functions_triggers.sql`
3. `supabase/migrations/20260101000200_rls_policies.sql`
4. `supabase/setup_admin.sql` (pre-configured for `gglbirendra@gmail.com`; run once)
5. `supabase/seed.sql` (optional)

All files are idempotent and safe to re-run in the Supabase SQL Editor. No CLI or local Postgres instance is required.
