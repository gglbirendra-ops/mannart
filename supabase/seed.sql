-- ============================================================================
-- MANNART · SAFE STARTER CONTENT
-- Run AFTER the three migrations and setup_admin.sql (or any time afterwards).
-- Idempotent: safe to re-run; existing rows are never overwritten.
--
-- Contains NO credentials, NO admin role assignment, NO service_role keys.
-- Content is authored with author_id = null (no fake users are created).
-- ============================================================================

-- Default public site settings (same allowlist as assets/js/api.js) ----------
insert into public.site_settings (key, value) values
  ('site_name',          '"Mannart"'),
  ('tagline',            '"Art, boldly seen."'),
  ('description',        '"Mannart is a dark, curated home for visual art, artists, exhibitions and creative stories."'),
  ('hero_title',         '"Where art takes shape."'),
  ('hero_body',          '"Discover striking works, artist stories and exhibitions — and share your own creative voice."'),
  ('accent_color',       '"#8b5cf6"'),
  ('logo_url',           '""'),
  ('og_image',           '""'),
  ('contact_email',      '""'),
  ('footer_text',        '"A home for bold visual art and the people behind it."'),
  ('social_links',       '{}'),
  ('allow_registration', 'true'),
  ('comments_enabled',   'true'),
  ('maintenance_mode',   'false'),
  ('items_per_page',     '12')
on conflict (key) do nothing;

-- Categories (6) -------------------------------------------------------------
insert into public.categories (name, slug, description, icon, color, sort_order, is_visible) values
  ('Paintings',      'paintings',      'Traditional and contemporary painting, from canvas to mural.', 'palette',   '#8b5cf6', 1, true),
  ('Photography',    'photography',    'Editorial, street, portrait and fine-art photography.',       'camera',    '#06b6d4', 2, true),
  ('Digital Art',    'digital-art',    'Generative, 3D, illustration and screen-based work.',          'sparkles',  '#a855f7', 3, true),
  ('Sculpture',      'sculpture',      'Form, material and object-based practice.',                    'box',       '#f59e0b', 4, true),
  ('Exhibitions',    'exhibitions',    'Gallery shows, openings and art events worth seeing.',          'grid',      '#10b981', 5, true),
  ('Artist Stories', 'artist-stories', 'Interviews, studio visits and creative processes.',            'users',     '#ec4899', 6, true)
on conflict (slug) do nothing;

-- Sections (2) ---------------------------------------------------------------
insert into public.sections (name, slug, description, sort_order, is_visible) values
  ('Main',   'main',   'Primary navigation links.', 1, true),
  ('Footer', 'footer', 'Footer navigation links.', 2, true)
on conflict (slug) do nothing;

-- Navigation items (SPA routes; idempotent by label + href) ------------------
insert into public.nav_items (label, href, section_id, sort_order, is_visible, target)
select v.label, v.href, s.id, v.sort_order, true, '_self'
from (values
  ('Home',       '/',                     'main',   1),
  ('Explore',    '/explore',              'main',   2),
  ('Categories', '/categories',           'main',   3),
  ('Submit',     '/submit',               'main',   4),
  ('About',      '/page/about-mannart',   'footer', 1),
  ('Contact',    '/submit',               'footer', 2)
) as v(label, href, section_slug, sort_order)
join public.sections s on s.slug = v.section_slug
where not exists (
  select 1 from public.nav_items n where n.label = v.label and n.href = v.href
);

-- Published starter stories (4) ---------------------------------------------
insert into public.content (
  title, slug, excerpt, body, cover_url, type, status, visibility,
  featured, allow_comments, category_id, author_id, tags,
  meta_title, meta_description, view_count, published_at
) values
  (
    'Welcome to Mannart',
    'welcome-to-mannart',
    'A dark stage for bold visual art, the artists who make it, and the stories behind the work.',
    E'## Art, boldly seen\n\nMannart is a curated space for visual work — paintings, photography, sculpture, digital art, exhibitions and the people who shape them.\n\n### What you will find here\n\n- **Featured works and stories** chosen for craft and originality.\n- **Artist stories** that look inside the studio and the process.\n- **Exhibition notes** for shows worth making time for.\n- **An open community** where members can save favourites, join the conversation and submit their own work.\n\nEvery piece of starter content here can be edited or replaced from the admin panel. Make Mannart your own.',
    '', 'article', 'published', 'public', true, true,
    (select id from public.categories where slug = 'artist-stories'), null,
    array['intro', 'welcome', 'art'], 'Welcome to Mannart', 'An introduction to the Mannart art community.',
    0, now()
  ),
  (
    'Light, Contrast and the Dark Gallery',
    'light-contrast-and-the-dark-gallery',
    'Why a near-black room changes how we read colour, edge and negative space.',
    E'## The room is part of the work\n\nA dark wall does not compete with a painting. It gives colour room to breathe and turns a small highlight into an event.\n\n### Three things to notice\n\n1. **Edges:** contrast reveals where a form ends and the room begins.\n2. **Colour temperature:** a single warm note against deep charcoal feels immediate.\n3. **Pacing:** negative space gives the eye somewhere to rest between works.\n\nWhether you hang a show or photograph one, treat darkness as an active material rather than an absence of light.',
    '', 'article', 'published', 'public', true, true,
    (select id from public.categories where slug = 'exhibitions'), null,
    array['exhibitions', 'lighting', 'design'], 'Light, Contrast and the Dark Gallery', 'On presenting art in dark spaces.',
    0, now() - interval '2 days'
  ),
  (
    'A Studio Notebook: Working Across Mediums',
    'a-studio-notebook-working-across-mediums',
    'Notes on moving between paint, lens and screen without losing a single visual idea.',
    E'## One idea, many surfaces\n\nSketches, tests and finished pieces rarely stay in one medium. A colour study made in paint can become a photographic light scheme or the palette of a generative piece.\n\n### A simple practice\n\n- Keep a visual notebook of colour, texture and composition fragments.\n- Revisit an unfinished idea in a different material after a week away.\n- Photograph work in progress under the same light every time so you can compare honestly.\n\nThe medium changes; the eye keeps developing.',
    '', 'article', 'published', 'public', false, true,
    (select id from public.categories where slug = 'paintings'), null,
    array['studio', 'process', 'painting'], 'A Studio Notebook', 'Notes on working across artistic mediums.',
    0, now() - interval '5 days'
  ),
  (
    'Community Guidelines for Mannart',
    'community-guidelines-for-mannart',
    'How we keep critique generous, respectful and genuinely useful to artists.',
    E'## Critique ideas, not people\n\nMannart welcomes makers and viewers at every level. Discuss technique, composition and intent with care — and credit the artist when you share work.\n\n- Be specific and constructive in comments.\n- Do not repost another artist''s work as your own.\n- Use the report button for spam, harassment or uncredited copies; moderators review every report.\n\nGreat communities make it easier to make things.',
    '', 'article', 'published', 'public', false, true,
    (select id from public.categories where slug = 'artist-stories'), null,
    array['community', 'guidelines'], 'Mannart Community Guidelines', 'Guidelines for constructive art discussion.',
    0, now() - interval '8 days'
  )
on conflict (slug) do nothing;

-- Sample static page (1) -----------------------------------------------------
insert into public.content (
  title, slug, excerpt, body, type, status, visibility,
  featured, allow_comments, tags, meta_title, meta_description, published_at
) values
  (
    'About Mannart',
    'about-mannart',
    'What Mannart is and who it is for.',
    E'## About Mannart\n\nMannart is an open, dark-themed home for visual art and the creative community around it. It is built as a lightweight, zero-build publication backed by Supabase, so everything here — works, stories, categories, navigation and settings — can be managed from the browser.\n\nArtists can share process notes, curators can announce exhibitions, and visitors can explore, save and discuss what they find.\n\nUse **Submit** on the site to send an idea, a submission or a message.',
    'page', 'published', 'public', false, false,
    array['about', 'mannart'], 'About Mannart', 'About the Mannart art platform.', now()
  )
on conflict (slug) do nothing;

-- End of seed.sql
