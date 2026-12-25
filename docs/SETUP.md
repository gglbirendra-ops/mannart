# Browser-Only Setup Guide

You only need a modern web browser (Chrome, Edge, Firefox or Safari). **No software installation and no terminal commands.**

## 1. Create your free accounts

1. **GitHub:** https://github.com/signup → create a free account.
2. **Supabase:** https://supabase.com/dashboard → "Start your project" → sign in with GitHub → create a **new project** on the **Free** plan. Choose a region close to your audience and set a database password you keep private (you will not need it for this app).
3. **Cloudflare:** https://dash.cloudflare.com/sign-up → create a free account.

## 2. Upload the source code to GitHub (browser only)

1. On GitHub, click **+ → New repository**. Name it e.g. `mannart`, choose **Public** (or Private), leave "Add a README" unchecked, and click **Create repository**.
2. On the repository page click **uploading an existing file** (or **Add file → Upload files**).
3. Drag in all project files and folders **including hidden/static files**:
   `index.html`, `admin.html`, `reset.html`, `404.html`, `config.js`, `config.example.js`, `robots.txt`, `sitemap.xml`, `_headers`, `_redirects`, `LICENSE`, `README.md`, plus the `assets/`, `vendor/`, `supabase/`, `docs/`, `tests/` and `.github/` folders.
4. Click **Commit changes**.

> Tip: if you are working in an online IDE connected to GitHub (e.g. GitHub Codespaces or any browser coding workspace), you can commit the whole folder at once there instead.

## 3. Set up the database (Supabase SQL Editor, browser only)

In your Supabase project, open **SQL Editor → New query**, paste each file below **in this exact order** and click **Run**:

1. `supabase/migrations/20260101000000_init_schema.sql`
2. `supabase/migrations/20260101000100_functions_triggers.sql`
3. `supabase/migrations/20260101000200_rls_policies.sql`

### Designate your administrator email

4. Open `supabase/setup_admin.sql`. It is pre-configured for **gglbirendra@gmail.com**; paste and run it in the SQL Editor as-is (or change the email first if you want a different administrator).

   - **No password is hardcoded anywhere.** You choose your own strong password when you sign up on the website.
   - On your first sign-up with that exact email, a database trigger creates your profile with the `admin` role and locks the bootstrap setting so nobody else can ever claim admin this way.
   - Ordinary registered users always get the `member` role.

5. *(Optional)* Run `supabase/seed.sql` to load starter categories, sections, navigation, settings and sample articles. You can edit or delete all of it later in the admin panel.

### Verify the database

Run in the SQL Editor:

```sql
select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename;
```

Every table should show `rowsecurity = true`.

## 4. Connect Supabase to the website

1. In Supabase, open **Project Settings → API**.
2. Copy:
   - **Project URL** (looks like `https://abcdefgh.supabase.co`)
   - **Publishable key / anon key** (`sb_publishable_...` or `eyJ...`)
   - ⚠️ **Never copy the `service_role` / secret key into the website.** It bypasses RLS and must stay in Supabase only.
3. On GitHub, open `config.js` in the web editor and replace:
   ```js
   SUPABASE_URL: 'https://YOUR_PROJECT_REF.supabase.co',
   SUPABASE_ANON_KEY: 'YOUR_PUBLIC_ANON_KEY',
   ```
   with your real URL and anon key, then **Commit changes**. (These two values are public by design; RLS protects your data.)

## 5. Configure authentication (browser only)

In **Supabase Dashboard → Authentication → Providers → Email**:
- For a quick start, you can keep **Confirm email** disabled while using the built-in test mailer (which only emails project team members, 2/hour).
- For public signups and password resets, enable **Confirm email** and configure a free custom SMTP provider under **Project Settings → Authentication → SMTP Settings**. See [FREE_TIERS.md](FREE_TIERS.md).
- Set **Site URL** to your Cloudflare Pages URL (e.g. `https://mannart.pages.dev`) and add `https://mannart.pages.dev/**` to **Redirect URLs**.

## 6. Deploy & create your admin account

Continue with [DEPLOYMENT.md](DEPLOYMENT.md), then register on your live site using the exact admin email from step 3.4 and open `/admin.html`.

## 7. Run the built-in tests

Open `<your-site>/tests/index.html` in your browser after deployment — the green/red summary verifies utilities, UI primitives and API/RBAC logic with zero installation.
