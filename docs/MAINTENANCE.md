# Maintenance & Troubleshooting

## Routine maintenance (monthly, browser only)

1. **Admin → Error Logs:** review and dismiss resolved errors.
2. **Admin → Media:** delete unused uploads (Supabase Free includes 1 GB storage).
3. **Supabase Dashboard → Database:** check database size (Free: 500 MB). Export a backup of important tables periodically — Free projects have **no automatic backups**.
4. **Admin → System Status:** confirm database and storage report OK.
5. **GitHub:** keep `config.js` and docs tidy; every commit triggers a free Cloudflare Pages deployment (500/month limit).

## Updating the website through the browser

- **Content, categories, media, settings:** change directly in `/admin.html` — no code or redeploy.
- **Appearance/layout or new features:** edit files in your GitHub repository using the web editor and commit. Cloudflare Pages automatically builds and publishes the new version. Check the deployment status in **Workers & Pages → Deployments**.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| "Supabase is not configured yet" banner | `config.js` still has placeholders | Edit `config.js` in GitHub with Project URL + anon key; commit and wait for redeploy |
| `email_address_not_authorized` on signup/reset | Built-in Supabase email only delivers to project team addresses | Configure free custom SMTP (see `FREE_TIERS.md`) or add the address to your Supabase organization team |
| `over_email_send_rate_limit` (429) | Built-in email limit is 2/hour across the project | Wait up to an hour, or configure free custom SMTP (starts at 30/hour, adjustable) |
| "403 Administrator access required" | Signed in with a different email than `setup_admin.sql` | Sign in with the designated admin email, or run `setup_admin.sql` again with your email before another admin exists; check `profiles.role` in Supabase Table Editor |
| Blank page / CSP or 404 on deep links | Wrong `_redirects` or file path | Confirm `_redirects` and `_headers` are in the repository root and deployment output |
| Database writes fail with 42501 | RLS denied the operation (e.g. ordinary user attempting admin action) | Expected security behavior; check the user's `profiles.role` and `is_active` |
| Site shows old content | Browser/CDN cache | Hard-refresh, then check Cloudflare Deployments for the latest build |
| Supabase project paused | 1 week of inactivity on Free | Open Supabase dashboard and click **Restore** |
| Image upload fails | File > 10 MB in admin, > 2 MB avatar, or storage full | Resize image or delete unused media in Admin → Media |

## Running the test suite

Open `https://<your-site>.pages.dev/tests/index.html` (or the local workspace `tests/index.html` in the OpenCode browser). It runs entirely in the browser: utility/XSS tests, UI primitive tests, API contract checks and mocked auth/RBAC integration tests.

## Backups & disaster recovery

1. Your **schema** lives in `supabase/migrations/*.sql` in GitHub.
2. Your **application code** lives in GitHub; Cloudflare Pages can redeploy any past commit.
3. Your **data** lives in Supabase: export tables regularly from **Table Editor → Export CSV** or via SQL `COPY`/pg_dump if you have a database tool. Keep exported files outside the public repo.
4. To rebuild from scratch: create a fresh free Supabase project, run migrations in order, run `setup_admin.sql` with your email, update `config.js`, commit, and Cloudflare Pages redeploys.

## Security updates

- Vendored `@supabase/supabase-js` is pinned to **v2.121.0** in `vendor/supabase-js/`. To update, download the new `+esm` bundle and its dependency modules from jsDelivr, rewrite absolute `/npm/...` imports to local `./` paths, then run `tests/index.html`.
- Review `docs/SECURITY.md` before granting anyone the `editor` or `admin` role.
