# Mannart — Open-Source Art & Community Platform

A complete, production-ready, **zero-build** bold-dark website for visual art, artists, exhibitions and creative stories, with a full administrator dashboard. Backed by Supabase and hosted for free on Cloudflare Pages. Everything is managed through a web browser — no local Node.js, Python, Git, databases, or IDE required.

> **Brand note:** Mannart's name, tagline, hero, colors, logo, footer and navigation can be changed at any time in **Admin → Settings** without touching code. Designated administrator: `gglbirendra@gmail.com` (chosen password set at signup; nothing hardcoded).

## Architecture

| Layer | Technology | License | Why |
| --- | --- | --- | --- |
| Frontend | Semantic HTML5, vanilla ES modules, custom CSS design system | MIT | Zero build step, fast, maintainable, no framework lock-in |
| Supabase SDK | `@supabase/supabase-js` v2.121.0 (vendored in `vendor/supabase-js/`) | MIT | Self-contained, no CDN dependency at runtime |
| Backend | Supabase: Postgres 15+, PostgREST, Auth (GoTrue), Storage, RLS, SQL RPC | Open source (Apache 2.0 / MIT) | Real database + secure auth + file storage on a free tier |
| Source control | GitHub | Free | Browser-based code management |
| Hosting | Cloudflare Pages (Git-connected) | Free | Unlimited static requests & bandwidth, free HTTPS, global CDN |
| Testing | In-browser Chromium test runner (`tests/index.html`) | MIT | Zero-install QA |

**No server-side runtime or paid AI service is required.** Security is enforced in PostgreSQL with Row Level Security (RLS) and `SECURITY DEFINER` functions, so the public anon key can safely live in `config.js`.

## Features

### Public website
- Responsive bold-dark design (mobile, tablet, desktop), accessible navigation and keyboard focus
- Dynamic homepage with configurable hero, featured items, latest items, categories and live stats
- Full-text search with category/tag/type filters, sorting, pagination and URL state
- Article/detail pages with safe Markdown rendering, cover images, tags, bookmarks, share, related items, views counter, comments and report button
- Registration, login, secure password recovery, profile editing, avatar upload, password/email change
- Saved items, personal comments & submissions history
- Public contact / content submission form → admin inbox
- SEO: dynamic title, description, canonical, Open Graph, JSON-LD (`WebSite`, `Article`, `BreadcrumbList`), `robots.txt`, `sitemap.xml`
- Loading skeletons, empty states, error states with retry, toasts and modals

### Admin dashboard (`/admin.html`)
- Auth-gated separate entry point; access verified against the database role on every action (RLS)
- Dashboard with live statistics, distribution chart, recent activity and recent errors
- Content CRUD with Markdown editor + live preview, publish/unpublish, duplicate, delete, SEO fields, visibility controls
- Categories, Sections and Navigation item CRUD
- Media library: drag-and-drop upload to Supabase Storage, alt text, copy URL, delete
- Users: search, role management (member/editor/admin), suspend/activate with last-admin protection
- Reports, contact submissions and comment moderation queues
- Site settings (live brand, colors, hero, logo, social links, registration/comments/maintenance toggles)
- Activity logs (append-only), client error logs, health/status monitor with diagnostics export

## Project structure

```text
index.html                  Public SPA entry point
admin.html                  Auth-gated admin entry point
reset.html                  Password recovery handler
config.js                   Public Supabase URL + anon key (placeholders initially)
config.example.js           Config template
assets/css/                 tokens, base, components, public, admin stylesheets
assets/js/                  config-free ES modules: api, auth/data layer, UI, router apps
assets/img/                 SVG favicon & social card
vendor/supabase-js/         Vendored MIT Supabase JS v2.121.0 ESM modules
supabase/migrations/        Schema, functions/triggers, RLS policies (run in order)
supabase/setup_admin.sql    One-time admin email designation (no password hardcoded)
supabase/seed.sql           Optional starter content
tests/index.html            Zero-install browser test runner
docs/                       SETUP, DEPLOYMENT, ADMIN_GUIDE, SECURITY, FREE_TIERS, MAINTENANCE
_headers, _redirects        Cloudflare Pages security headers & SPA routing
robots.txt, sitemap.xml, 404.html
```

## Quick start (browser only)

1. Create a free Supabase project and a free GitHub repository.
2. Run the three SQL migrations + `setup_admin.sql` (pre-configured for `gglbirendra@gmail.com`) in the **Supabase SQL Editor**, then run `seed.sql` for starter art content.
3. Edit `config.js` in the GitHub web editor with your Supabase URL and public anon key.
4. Connect the GitHub repository to a new **Cloudflare Pages** project (build command empty, output directory `/`).
5. Visit your `<project>.pages.dev` URL, register using the exact admin email from step 2, and open `/admin.html`.

Full step-by-step instructions: [docs/SETUP.md](docs/SETUP.md) and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Documentation

- [Setup guide](docs/SETUP.md)
- [Deployment guide](docs/DEPLOYMENT.md)
- [No-code admin guide](docs/ADMIN_GUIDE.md)
- [Security model](docs/SECURITY.md)
- [Verified free-tier limits](docs/FREE_TIERS.md)
- [Maintenance & troubleshooting](docs/MAINTENANCE.md)

## License

MIT — see [LICENSE](LICENSE). Third-party vendored modules retain their MIT licenses (see `vendor/supabase-js/README.md`).
