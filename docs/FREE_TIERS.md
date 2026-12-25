# Verified Free-Tier Limits (checked December 2026)

All services selected for this project have genuinely free tiers with **no credit card required**, **no trial expiry**, and **no paid subscription needed** for normal operation. Limits below come from official pricing/limits documentation.

## Supabase — Free Plan (`$0/month`)

| Resource | Free limit |
| --- | --- |
| Active projects | 2 (counted across all organizations where you are Owner/Admin; paused projects do not count) |
| Database size | 500 MB per project (shared CPU, 500 MB RAM; disk becomes read-only near 95% capacity) |
| Monthly active users (Auth) | 50,000 MAU |
| API requests | Unlimited |
| File storage | 1 GB total, 50 MB per file |
| Egress | 5 GB + 5 GB cached egress |
| Edge Function invocations | 500,000/month (this app does not use Edge Functions) |
| Realtime | 2 million messages/month, 200 concurrent connections (not used) |
| Log history | 1 day |
| Automatic backups | **None** on Free |
| Project pausing | **Paused after 1 week of inactivity**; resume from dashboard in one click |
| Built-in Auth email | **2 emails/hour per project, only to Supabase organization member addresses** (applies to every plan, not just Free) |

### Important workarounds (still $0)

1. **Public registration & password recovery emails:** Supabase's built-in SMTP is for testing only (2/hour, team members only). In **Supabase Dashboard → Authentication → Providers → Email**, you can leave "Confirm email" off for low-traffic use, OR connect a **free custom SMTP** provider in **Project Settings → Authentication → SMTP Settings**:
   - Gmail with a free Google account + App Password (SMTP `smtp.gmail.com:587`, TLS), or
   - Any other free SMTP service.
   Once custom SMTP is enabled, Supabase raises the default auth email limit to **30/hour**, adjustable upward in **Authentication → Rate Limits**. Our frontend displays a clear, actionable message when `over_email_send_rate_limit` or `email_address_not_authorized` occurs.
2. **No automatic backups:** Periodically use **Supabase Dashboard → Database → Backups** (manual export/download where available) or export table data via the API/Table Editor. Keep `supabase/migrations/*.sql` in GitHub so your schema is always reproducible.
3. **Project pause after 1 week of inactivity:** normal traffic keeps it active. If paused, click **Restore** in the Supabase dashboard; no data is lost.

## Cloudflare Pages — Free Plan (`$0/month`)

| Resource | Free limit |
| --- | --- |
| Sites / users / seats | Unlimited |
| Static requests & bandwidth | **Free and unlimited** |
| Builds | 500/month, 1 concurrent build, 20-minute build timeout |
| Files per site | 20,000 (this app has < 100) |
| Max file size | 25 MiB |
| Custom domains per project | 100 (a custom domain itself must be purchased separately — not included) |
| Preview deployments | Unlimited |
| Free subdomain | `<project-name>.pages.dev` with automatic HTTPS |

This app is **static-only** (no Pages Functions / Workers), so it does **not** consume the Workers Free quota of 100,000 requests/day and 10 ms CPU per invocation.

## GitHub — Free Plan (`$0/month`)

| Resource | Free limit |
| --- | --- |
| Public & private repositories | Unlimited |
| File size / recommended repo size | 100 MB file limit, 1 GB recommended repo size |
| GitHub Actions | 2,000 minutes/month for private repos (this app needs no CI builds) |

## Costs that are NOT included (and not purchased)

- Custom domain registration (optional; `*.pages.dev` is free)
- Paid SMTP providers with paid tiers (free Gmail App Password / free SMTP tiers work)
- Supabase Pro ($25/month) and Cloudflare Workers Paid ($5/month) are **not required**

## If a free limit is reached

- **Database > 500 MB:** remove old media/error logs via the admin panel, or export and prune `activity_logs`/`error_logs`.
- **Storage > 1 GB:** delete unused media in **Admin → Media**.
- **Email limit:** configure free custom SMTP as above.
- **Free project paused:** restore it in the Supabase dashboard.
