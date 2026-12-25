# Browser-Only Deployment Guide (GitHub → Cloudflare Pages)

Prerequisite: complete [SETUP.md](SETUP.md) first.

## 1. Connect GitHub to Cloudflare Pages

1. Open https://dash.cloudflare.com → **Workers & Pages** → **Create application** → **Pages** → **Connect to Git**.
2. Authorize GitHub and select your repository → **Begin setup**.
3. Configure:
   - **Project name:** e.g. `mannart` → your live URL becomes `https://mannart.pages.dev`
   - **Production branch:** `main` (or `master`, matching your GitHub default branch)
   - **Framework preset:** `None`
   - **Build command:** *leave empty* (this project requires no build step)
   - **Build output directory:** `/` (root)
4. Click **Save and Deploy**. Wait for the build log to show success.
5. Cloudflare also gives you a **preview URL** for every non-production commit.

> Why Git integration instead of drag-and-drop? Drag-and-drop projects **cannot** later be switched to Git integration. Git integration gives automatic redeploys on every edit made in the GitHub web editor.

## 2. Configure environment / security

- No server-side environment variables or secrets are needed. `config.js` holds only the public URL and anon key.
- `_headers` applies security headers (CSP, HSTS, nosniff, X-Frame-Options, noindex for admin) automatically on Cloudflare Pages.
- `_redirects` maps `/admin`, `/reset-password` and all SPA routes to the correct entry points.
- Enable **Automatic HTTPS** (on by default for `*.pages.dev`).
- Optional in Cloudflare: **Security → WAF → Managed rules** (free) and **Bot Fight Mode** (free).

## 3. First-time activation on the live site

1. Visit `https://<project>.pages.dev/`. If `config.js` still has placeholders, a setup banner appears — edit `config.js` on GitHub and wait for the automatic redeploy.
2. Click **Join / Register** and sign up with the **exact administrator email** you placed in `supabase/setup_admin.sql`, using a strong password of your choice.
3. Open `https://<project>.pages.dev/admin.html`. You should see the full admin dashboard. If you see "403 Administrator access required", the email did not match `app_config.initial_admin_email` — run `setup_admin.sql` again with the correct email (before any other admin exists) or check `profiles.role` in the Supabase Table Editor.
4. Go to **Admin → Settings** and set your site name, tagline, accent color, hero text and contact email. Changes appear immediately.

## 4. Production verification checklist

- [ ] Home, Explore, Categories, Submit, Login and Register pages load without console errors.
- [ ] Search, category filtering, sorting and pagination return real database results.
- [ ] Create a test article in **Admin → Content**, publish it, and view it at `/p/<slug>`.
- [ ] Register a second account with a different email → confirm it gets `member` role and **cannot** open `/admin.html` (shows 403 gate; direct API calls are rejected by RLS).
- [ ] Test bookmarking, commenting, report button and the contact submission form.
- [ ] Upload an image in **Admin → Media** and verify it renders on the public site.
- [ ] Change a setting in **Admin → Settings** and verify it reflects on the public site.
- [ ] Check **Admin → System** shows database OK, storage OK and buckets present.
- [ ] Open `<site>/tests/index.html` and verify all tests pass.
- [ ] Test on a phone viewport (360px) and tablet (768px) — no horizontal scrolling.

## 5. Custom domain (optional, not purchased by this project)

A custom domain costs money at a registrar and is **not** required. If you already own one, add it in **Cloudflare Pages → your project → Custom domains**, then update **Supabase → Authentication → URL Configuration → Site URL / Redirect URLs** to the new origin.

## 6. Rollback

Every Cloudflare Pages deployment has a history list. Open **Deployments**, find a previous successful deployment and click **Rollback to this deployment**. Source code history is always on GitHub.
