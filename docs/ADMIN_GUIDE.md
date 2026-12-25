# Managing Your Website Without Coding

Everything below happens in your web browser. Open `https://<your-site>.pages.dev/admin.html` and sign in with your administrator account.

## Admin panel map

| Section | What you can do |
| --- | --- |
| **Dashboard** | See content, user, report and error totals; review recent activity and errors; jump to common actions |
| **Content** | Create, edit, publish, unpublish, duplicate and delete articles/pages/listings/announcements |
| **Categories** | Organize content with visible/hidden categories and ordering |
| **Sections / Navigation** | Control site sections and header/footer navigation links |
| **Media** | Upload images/PDFs, edit alt text, copy public URLs, delete files |
| **Comments** | Approve, hide, mark as spam or delete comments |
| **Users** | Search members, promote to editor/admin, suspend or reactivate accounts |
| **Reports** | Review user-submitted content reports, set status and write resolution notes |
| **Submissions** | Read contact/suggestion form messages, mark as read/responded/archived, add internal notes |
| **Settings** | Change brand name, tagline, hero, accent color, logo, footer, contact email, social links and feature toggles |
| **Activity Logs** | Read-only audit trail of content/user/settings changes |
| **Error Logs** | Review browser errors reported by signed-in visitors and admins; dismiss resolved errors |
| **System Status** | Live database/storage health, latency, buckets, counts and diagnostics export |

## Publishing your first article

1. **Admin → Media** → upload a cover image (optional) and copy its URL.
2. **Admin → Content → New content**.
3. Fill in **Title** (slug auto-fills), **Excerpt**, **Category**, **Tags**, and **Body**.
   - Body supports Markdown: `## Heading`, `**bold**`, `*italic*`, `- bullet`, `> quote`, `` `code` ``, `[link](https://...)`, `![image](https://...)`, and fenced code blocks. Raw HTML is escaped for safety.
   - Use the **Preview** toggle to check formatting before publishing.
4. Set **Status = Published**, **Visibility = Public**, optionally toggle **Featured** to show it on the homepage.
5. Add **SEO title / description** if you want custom search snippets (otherwise the title/excerpt are used).
6. Click **Save**. Visit `/p/<slug>` on the live site to confirm.

> Drafts stay invisible to visitors. **Visibility = Members** restricts a published item to signed-in users; **Private** is admin-only.

## Rebranding without code

**Admin → Settings**:
- **site_name / tagline / description:** browser title, header brand, SEO description
- **hero_title / hero_body:** homepage headline and intro
- **accent_color:** pick any hex color — buttons, links and glows update immediately
- **logo_url / og_image:** pick from your Media library
- **allow_registration:** turn off to stop new public signups
- **comments_enabled:** globally disable commenting
- **maintenance_mode:** flag for maintenance (toggle back off when done)
- **items_per_page:** number of items per Explore page (1–48)
- **social_links:** JSON object, e.g. `{"GitHub":"https://github.com/yourname","X":"https://x.com/yourname"}`

Click **Save settings** — changes are stored in the database and applied immediately, no redeploy needed.

## Roles & permissions

| Role | Capabilities |
| --- | --- |
| **Admin** | Everything in the admin panel, all settings, users, roles, logs and system tools |
| **Editor** | Manage content, categories, sections, navigation, media and comments |
| **Member** | Register, edit own profile, bookmark, comment, report, submit forms |

The last active administrator cannot be demoted or suspended (enforced by a database trigger).

## Useful browser-only tasks

- **Edit code / config:** GitHub → your repository → click any file → pencil icon → commit changes → Cloudflare Pages redeploys automatically (usually < 1 minute).
- **Inspect database:** Supabase Dashboard → **Table Editor** or **SQL Editor**.
- **Manage users' passwords / permanent deletion:** Supabase Dashboard → **Authentication → Users** (use "Send password recovery" or delete user there; in the admin panel you can suspend a user immediately).
- **Restore a paused Supabase project:** Supabase Dashboard → click **Restore** (free projects pause after 1 week of inactivity).
- **View deployment logs:** Cloudflare Dashboard → Workers & Pages → your project → Deployments.
