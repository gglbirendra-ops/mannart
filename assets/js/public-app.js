import {
  getPublicStats, searchContent, getContentBySlug, incrementViews,
  login, register, logout, resetPassword, updatePassword, updateEmail, updateProfile, uploadAvatar,
  toggleBookmark, getBookmarks, addComment, getMyComments, submitForm, getMySubmissions, reportContent, logClientError,
} from './api.js';
import { initApp, getState, subscribe, refreshAuth, DEFAULT_SETTINGS } from './state.js';
import {
  el, icon, toast, modal, confirmDialog, handleForm, renderInto, skeleton, emptyState, errorState,
  setSeo, setJsonLd, badge, avatar, formatError,
} from './ui.js';
import {
  escapeHtml, safeUrl, slugify, formatDate, formatDateTime, formatRelative, formatNumber, truncate, debounce,
  validateEmail, validatePassword, getQueryParams, setQueryParams, copyToClipboard, parseMarkdown, initials,
} from './utils.js';

const mainEl = () => document.getElementById('main');
const progressEl = () => document.getElementById('route-progress');
let currentRender = 0;
let lastViewKey = '';

function isConfigured() {
  return getState().configured;
}

function settings() {
  return { ...DEFAULT_SETTINGS, ...(getState().settings || {}) };
}

function siteName() {
  return settings().site_name || 'Mannart';
}

function currentPath() {
  return location.pathname.replace(/\/+$/, '') || '/';
}

function navigate(to, { replace = false } = {}) {
  const url = new URL(to, location.origin);
  const next = url.pathname + url.search + url.hash;
  const now = location.pathname + location.search + location.hash;
  if (next === now) return;
  history[replace ? 'replaceState' : 'pushState']({}, '', next);
  route();
}

function normalizeNext(raw) {
  const value = String(raw || '').trim();
  if (!value.startsWith('/') || value.startsWith('//')) return '/';
  return value;
}

function showProgress(on) {
  const bar = progressEl();
  if (!bar) return;
  bar.hidden = !on;
  bar.classList.toggle('is-active', !!on);
}

function setBusyLoading(container, count = 3, variant = 'card') {
  renderInto(container, skeleton(count, variant));
}

function pageWrap(...children) {
  return el('div', { class: 'page-enter' }, ...children);
}

function container(...children) {
  return el('div', { class: 'container' }, ...children);
}

function sectionBlock(inner, extraClass = '') {
  return el('section', { class: `section ${extraClass}`.trim() }, inner);
}

function makeLink(href, attrs = {}, ...children) {
  const a = el('a', { href, ...attrs }, ...children);
  if (String(href).startsWith('/')) a.setAttribute('data-link', '');
  return a;
}

function routeMatch(pathname) {
  const path = pathname.replace(/\/+$/, '') || '/';
  const table = [
    ['home', /^\/$/],
    ['explore', /^\/explore$/],
    ['categories', /^\/categories$/],
    ['category', /^\/category\/([^/]+)$/],
    ['content', /^\/p\/([^/]+)$/],
    ['page', /^\/page\/([^/]+)$/],
    ['profile', /^\/profile$/],
    ['saved', /^\/saved$/],
    ['submit', /^\/submit$/],
    ['login', /^\/login$/],
    ['register', /^\/register$/],
    ['forgot', /^\/forgot-password$/],
  ];
  for (const [name, re] of table) {
    const m = path.match(re);
    if (m) return { name, params: { slug: m[1] ? decodeURIComponent(m[1]) : '' } };
  }
  return { name: 'notfound', params: {} };
}

function setPageSeo({ title, description, image = '', type = 'website', path = location.pathname }) {
  const s = settings();
  setSeo({
    title: title || s.site_name,
    description: description || s.description || s.tagline || '',
    image: image || s.og_image || '',
    type,
    url: new URL(path + location.search, location.origin).href,
  });
}

function setDefaultJsonLd() {
  const s = settings();
  setJsonLd({
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: s.site_name || 'Mannart',
    url: new URL('/', location.origin).href,
    description: s.description || s.tagline || '',
  });
}

function setupBanner() {
  const host = document.getElementById('setup-banner');
  if (!host) return;
  const state = getState();
  if (state.configured) { host.replaceChildren(); host.hidden = true; return; }
  host.hidden = false;
  renderInto(host, el('div', { class: 'setup-banner' },
    container(el('div', { class: 'setup-banner__inner' },
      icon('alert', 18),
      el('div', { class: 'setup-banner__content' },
        el('strong', { text: 'Setup required' }),
        el('p', { text: 'Connect Supabase to activate this site. Add your project URL and public anon key in config.js, then run the SQL and storage setup.' }),
      ),
      el('div', { class: 'setup-banner__actions' },
        makeLink('/docs/SETUP.md', { class: 'btn btn--sm btn--primary', target: '_blank', rel: 'noopener noreferrer' }, 'Setup guide'),
        makeLink('/docs/FREE_TIERS.md', { class: 'btn btn--sm btn--ghost', target: '_blank', rel: 'noopener noreferrer' }, 'Free tier notes')
      )
    ))
  ));
}

function authActionLinks(next = currentPath() + location.search) {
  const wrap = el('div', { class: 'auth-inline-actions' },
    makeLink(`/login?next=${encodeURIComponent(next)}`, { class: 'btn btn--primary btn--sm' }, 'Sign in'),
  );
  if (settings().allow_registration !== false) {
    wrap.appendChild(makeLink(`/register?next=${encodeURIComponent(next)}`, { class: 'btn btn--ghost btn--sm' }, 'Create account'));
  }
  return wrap;
}

function requireAuth(nextPath = '/profile') {
  const state = getState();
  if (state.user) return true;
  navigate(`/login?next=${encodeURIComponent(nextPath)}`, { replace: true });
  return false;
}
function renderBrand() {
  const brand = document.querySelector('.brand');
  if (!brand) return;
  const s = settings();
  const logo = safeUrl(s.logo_url);
  brand.replaceChildren();
  brand.setAttribute('href', '/');
  brand.setAttribute('data-link', '');
  brand.setAttribute('aria-label', `${s.site_name || 'Mannart'} home`);
  if (logo) {
    brand.appendChild(el('img', { class: 'brand__logo', src: logo, alt: s.site_name || 'Mannart', loading: 'eager' }));
  } else {
    brand.appendChild(el('span', { class: 'brand__mark', 'aria-hidden': 'true', text: (s.site_name || 'N').trim().charAt(0).toUpperCase() || 'N' }));
  }
  brand.appendChild(el('span', { class: 'brand__name', text: s.site_name || 'Mannart' }));
}

function defaultNav() {
  return [
    { label: 'Home', url: '/', is_visible: true },
    { label: 'Explore', url: '/explore', is_visible: true },
    { label: 'Categories', url: '/categories', is_visible: true },
    { label: 'Submit', url: '/submit', is_visible: true },
  ];
}

function navItems() {
  const items = (getState().navItems || []).filter((n) => n && n.is_visible !== false);
  const source = items.length ? items : defaultNav();
  return source.map((n) => ({
    label: String(n.label || 'Link'),
    url: safeUrl(n.url, true) || '/',
    new_tab: !!n.new_tab,
  })).filter((n) => n.url);
}

function isActiveNav(url) {
  const path = currentPath();
  const clean = String(url || '').split('?')[0].replace(/\/+$/, '') || '/';
  if (clean === '/') return path === '/';
  return path === clean || path.startsWith(clean + '/');
}

function renderNav() {
  const nav = document.getElementById('site-nav');
  const mobile = document.getElementById('mobile-drawer');
  const actions = document.getElementById('header-actions');
  const menuBtn = document.getElementById('mobile-menu-btn');
  if (!nav || !actions || !mobile) return;

  const items = navItems();
  nav.replaceChildren(...items.map((item) => {
    const attrs = {
      class: `nav-link${isActiveNav(item.url) ? ' is-active' : ''}`,
      href: item.url,
      text: item.label,
    };
    if (item.new_tab) {
      attrs.target = '_blank';
      attrs.rel = 'noopener noreferrer';
    } else if (item.url.startsWith('/')) {
      attrs['data-link'] = '';
    }
    return el('a', attrs);
  }));

  const state = getState();
  const s = settings();
  actions.replaceChildren();

  // Desktop actions
  const desktop = el('div', { class: 'header__actions-desktop' });
  if (state.user) {
    desktop.appendChild(makeLink('/saved', { class: `icon-btn${currentPath() === '/saved' ? ' is-active' : ''}`, 'aria-label': 'Saved items', title: 'Saved' }, icon('bookmark', 18)));
    if (state.isAdmin) {
      desktop.appendChild(el('a', { class: 'btn btn--ghost btn--sm', href: '/admin.html' }, icon('shield', 15), el('span', { text: 'Admin' })));
    }
    desktop.appendChild(makeLink('/profile', { class: 'user-chip', 'aria-label': 'Profile' },
      avatar(state.profile || { display_name: state.user.email }, 'sm'),
      el('span', { class: 'user-chip__name', text: state.profile?.display_name || state.user.email?.split('@')[0] || 'Profile' })
    ));
    desktop.appendChild(el('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: handleSignOut }, 'Sign out'));
  } else {
    desktop.appendChild(makeLink('/login', { class: 'btn btn--ghost btn--sm' }, 'Sign in'));
    if (s.allow_registration !== false) {
      desktop.appendChild(makeLink('/register', { class: 'btn btn--primary btn--sm' }, 'Join'));
    }
  }
  actions.appendChild(desktop);

  // Mobile drawer
  const drawerInner = el('div', { class: 'mobile-drawer__inner container' },
    el('nav', { class: 'mobile-drawer__nav', 'aria-label': 'Mobile' },
      ...items.map((item) => {
        const attrs = {
          class: `mobile-drawer__link${isActiveNav(item.url) ? ' is-active' : ''}`,
          href: item.url,
          text: item.label,
        };
        if (item.new_tab) { attrs.target = '_blank'; attrs.rel = 'noopener noreferrer'; }
        else if (item.url.startsWith('/')) { attrs['data-link'] = ''; }
        return el('a', attrs);
      })
    ),
    el('div', { class: 'mobile-drawer__actions' },
      ...(state.user ? [
        makeLink('/profile', { class: 'btn btn--ghost btn--full mobile-drawer__action' }, icon('user', 16), el('span', { text: 'Profile' })),
        makeLink('/saved', { class: 'btn btn--ghost btn--full mobile-drawer__action' }, icon('bookmark', 16), el('span', { text: 'Saved' })),
        ...(state.isAdmin ? [el('a', { class: 'btn btn--ghost btn--full mobile-drawer__action', href: '/admin.html' }, icon('shield', 16), el('span', { text: 'Admin' }))] : []),
        el('button', { class: 'btn btn--primary btn--full mobile-drawer__action', type: 'button', onclick: async () => { closeMobileMenu(); await handleSignOut(); } }, 'Sign out'),
      ] : [
        makeLink('/login', { class: 'btn btn--ghost btn--full mobile-drawer__action' }, 'Sign in'),
        ...(s.allow_registration !== false ? [makeLink('/register', { class: 'btn btn--primary btn--full mobile-drawer__action' }, 'Join')] : []),
      ])
    )
  );
  mobile.replaceChildren(drawerInner);

  // Menu button icon
  if (menuBtn) {
    const expanded = menuBtn.getAttribute('aria-expanded') === 'true';
    menuBtn.replaceChildren(icon(expanded ? 'close' : 'menu', 20));
  }
}

function openMobileMenu() {
  const btn = document.getElementById('mobile-menu-btn');
  const drawer = document.getElementById('mobile-drawer');
  if (!btn || !drawer) return;
  btn.setAttribute('aria-expanded', 'true');
  drawer.hidden = false;
  drawer.classList.add('is-open');
  btn.replaceChildren(icon('close', 20));
}

function closeMobileMenu() {
  const btn = document.getElementById('mobile-menu-btn');
  const drawer = document.getElementById('mobile-drawer');
  if (!btn || !drawer) return;
  btn.setAttribute('aria-expanded', 'false');
  drawer.hidden = true;
  drawer.classList.remove('is-open');
  btn.replaceChildren(icon('menu', 20));
}

function toggleMobileMenu() {
  const btn = document.getElementById('mobile-menu-btn');
  if (!btn) return;
  const expanded = btn.getAttribute('aria-expanded') === 'true';
  if (expanded) closeMobileMenu(); else openMobileMenu();
}

async function handleSignOut() {
  try {
    await logout();
    await refreshAuth();
    toast('Signed out.', 'success');
    navigate('/');
  } catch (err) {
    toast(formatError(err), 'error');
  }
}
function renderFooter() {
  const footer = document.getElementById('site-footer');
  if (!footer) return;
  const s = settings();
  const state = getState();
  const items = navItems().slice(0, 6);
  const social = s.social_links && typeof s.social_links === 'object' ? s.social_links : {};
  const socialEntries = Object.entries(social)
    .map(([key, value]) => ({ key, url: safeUrl(value) }))
    .filter((x) => x.url);

  const navCol = el('div', { class: 'footer__col' },
    el('h3', { class: 'footer__heading', text: 'Navigate' }),
    el('ul', { class: 'footer__links' },
      ...items.map((item) => el('li', {}, (() => {
        const attrs = { class: 'footer__link', href: item.url, text: item.label };
        if (item.new_tab) { attrs.target = '_blank'; attrs.rel = 'noopener noreferrer'; }
        else if (item.url.startsWith('/')) { attrs['data-link'] = ''; }
        return el('a', attrs);
      })())),
      el('li', {}, makeLink('/submit', { class: 'footer__link' }, 'Contact'))
    )
  );

  const communityCol = el('div', { class: 'footer__col' },
    el('h3', { class: 'footer__heading', text: 'Community' }),
    el('ul', { class: 'footer__links' },
      el('li', {}, makeLink('/explore', { class: 'footer__link' }, 'Explore works')),
      el('li', {}, makeLink('/categories', { class: 'footer__link' }, 'Browse categories')),
      el('li', {}, makeLink('/saved', { class: 'footer__link' }, 'Saved items')),
      el('li', {}, el('a', { class: 'footer__link', href: '/admin.html', text: 'Admin' }))
    )
  );

  const connectCol = el('div', { class: 'footer__col' },
    el('h3', { class: 'footer__heading', text: 'Connect' }),
    s.contact_email ? el('p', { class: 'footer__contact' },
      el('span', { class: 'muted', text: 'Email' }),
      el('a', { class: 'footer__link', href: safeUrl(`mailto:${s.contact_email}`) || '#', text: s.contact_email })
    ) : el('p', { class: 'muted', text: 'Follow along for new stories and updates.' }),
    socialEntries.length ? el('div', { class: 'footer__socials' },
      ...socialEntries.map((entry) => el('a', {
        class: 'footer__social',
        href: entry.url,
        target: '_blank',
        rel: 'noopener noreferrer',
        text: entry.key.charAt(0).toUpperCase() + entry.key.slice(1),
      }))
    ) : el('p', { class: 'muted small', text: 'Social links can be configured in admin settings.' })
  );

  renderInto(footer, container(
    el('div', { class: 'footer__grid' },
      el('div', { class: 'footer__brand' },
        makeLink('/', { class: 'brand brand--footer' },
          safeUrl(s.logo_url) ? el('img', { class: 'brand__logo', src: safeUrl(s.logo_url), alt: s.site_name || 'Mannart', loading: 'lazy' }) : el('span', { class: 'brand__mark', 'aria-hidden': 'true', text: (s.site_name || 'N').charAt(0).toUpperCase() }),
          el('span', { class: 'brand__name', text: s.site_name || 'Mannart' })
        ),
        el('p', { class: 'footer__tagline', text: s.tagline || DEFAULT_SETTINGS.tagline }),
        el('p', { class: 'footer__text muted', text: s.footer_text || 'A home for bold visual art and the people behind it.' })
      ),
      navCol,
      communityCol,
      connectCol
    ),
    el('div', { class: 'footer__bottom' },
      el('p', { class: 'muted', text: `© ${new Date().getFullYear()} ${s.site_name || 'Mannart'}. All rights reserved.` }),
      el('p', { class: 'muted', text: state.user ? `Signed in as ${state.profile?.display_name || state.user.email}` : 'Built for clarity, speed, and free-tier hosting.' })
    )
  ));
}
function formatReadTime(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  const mins = Math.max(1, Math.round(words / 220));
  return `${mins} min read`;
}

function contentCard(item) {
  const s = settings();
  const href = `/p/${encodeURIComponent(item.slug || '')}`;
  const cover = safeUrl(item.cover_url);
  const catName = item.category_name || item.categories?.name || '';
  const catSlug = item.category_slug || item.categories?.slug || '';
  const date = item.published_at || item.created_at;
  const excerpt = truncate(item.excerpt || '', 140);
  const tags = Array.isArray(item.tags) ? item.tags.slice(0, 3) : [];

  const coverEl = cover
    ? el('div', { class: 'content-card__cover' },
        el('img', { src: cover, alt: item.title ? `${item.title} cover` : 'Content cover', loading: 'lazy' })
      )
    : el('div', { class: 'content-card__cover content-card__cover--placeholder', 'aria-hidden': 'true' },
        el('div', { class: 'content-card__cover-fallback' },
          el('span', { class: 'content-card__cover-mark', text: (catName || s.site_name || 'N').charAt(0).toUpperCase() }),
          el('span', { class: 'content-card__cover-label', text: catName || 'Story' })
        )
      );

  const metaChildren = [];
  if (catName) {
    metaChildren.push(makeLink(catSlug ? `/category/${encodeURIComponent(catSlug)}` : '/categories', { class: 'badge badge--accent' }, catName));
  }
  if (date) metaChildren.push(el('span', { class: 'meta-item', text: formatDate(date) }));
  metaChildren.push(el('span', { class: 'meta-item', text: formatReadTime(item.body || item.excerpt || item.title || '') }));

  return el('article', { class: 'content-card' },
    makeLink(href, { class: 'content-card__media', 'aria-label': item.title || 'Read content' }, coverEl),
    el('div', { class: 'content-card__body' },
      el('div', { class: 'content-card__meta' }, ...metaChildren),
      el('h3', { class: 'content-card__title' },
        makeLink(href, { class: 'content-card__title-link', text: item.title || 'Untitled' })
      ),
      excerpt ? el('p', { class: 'content-card__excerpt', text: excerpt }) : null,
      tags.length ? el('div', { class: 'content-card__tags' },
        ...tags.map((t) => el('span', { class: 'chip chip--sm', text: `#${t}` }))
      ) : null,
      el('div', { class: 'content-card__footer' },
        el('span', { class: 'muted small' }, icon('eye', 14), el('span', { text: ` ${formatNumber(item.view_count || 0)}` })),
        makeLink(href, { class: 'btn btn--ghost btn--sm content-card__cta' }, el('span', { text: 'Read' }), icon('arrowRight', 14))
      )
    )
  );
}

function contentGrid(items) {
  if (!items?.length) {
    return emptyState({
      title: 'No stories yet',
      description: 'Published content will appear here once it is available.',
      iconName: 'book',
      action: getState().isAdmin ? el('a', { class: 'btn btn--primary', href: '/admin.html#/content/new' }, 'Create first post') : makeLink('/submit', { class: 'btn btn--primary' }, 'Share an idea')
    });
  }
  return el('div', { class: 'content-grid' }, ...items.map(contentCard));
}

function statCard(label, value, iconName) {
  return el('div', { class: 'stat-card' },
    el('div', { class: 'stat-card__icon' }, icon(iconName, 20)),
    el('div', { class: 'stat-card__body' },
      el('div', { class: 'stat-card__value', text: formatNumber(value || 0) }),
      el('div', { class: 'stat-card__label', text: label })
    )
  );
}

function pageHeader({ eyebrow, title, description, actions = null }) {
  return el('div', { class: 'page-header' },
    el('div', { class: 'page-header__content' },
      eyebrow ? el('p', { class: 'eyebrow', text: eyebrow }) : null,
      el('h1', { class: 'page-title', text: title }),
      description ? el('p', { class: 'page-lead', text: description }) : null
    ),
    actions ? el('div', { class: 'page-header__actions' }, actions) : null
  );
}

function categoryPills(categories, activeSlug = '') {
  const list = el('div', { class: 'category-pills' },
    makeLink('/explore', { class: `pill${!activeSlug ? ' is-active' : ''}` }, 'All'),
    ...(categories || []).map((c) => makeLink(
      `/category/${encodeURIComponent(c.slug)}`,
      { class: `pill${activeSlug === c.slug ? ' is-active' : ''}` },
      c.name || 'Category'
    ))
  );
  return list;
}
async function viewHome() {
  const s = settings();
  const state = getState();
  setPageSeo({ title: s.site_name, description: s.description || s.tagline, path: '/' });
  setDefaultJsonLd();

  const mount = el('div', {});
  renderInto(mainEl(), pageWrap(mount));
  setBusyLoading(mount, 4, 'card');

  try {
    const configured = isConfigured();
    const [featuredRes, latestRes, stats] = configured ? await Promise.all([
      searchContent({ featured: true, pageSize: 3, sort: 'latest' }).catch(() => ({ items: [], total: 0 })),
      searchContent({ page: 1, pageSize: 6, sort: 'latest' }),
      getPublicStats().catch(() => ({ content_count: 0, category_count: 0, member_count: 0, total_views: 0 })),
    ]) : [
      { items: [], total: 0 },
      { items: [], total: 0 },
      { content_count: 0, category_count: 0, member_count: 0, total_views: 0 },
    ];

    const featured = (featuredRes.items && featuredRes.items.length) ? featuredRes.items : latestRes.items.slice(0, 3);
    const latest = latestRes.items || [];
    const cats = (state.categories || []).slice(0, 8);

    const hero = el('section', { class: 'hero' },
      container(el('div', { class: 'hero__inner' },
        el('div', { class: 'hero__content' },
          el('p', { class: 'eyebrow hero__eyebrow', text: s.tagline || DEFAULT_SETTINGS.tagline }),
          el('h1', { class: 'hero__title', text: s.hero_title || DEFAULT_SETTINGS.hero_title }),
          el('p', { class: 'hero__body', text: s.hero_body || DEFAULT_SETTINGS.hero_body }),
          el('div', { class: 'hero__actions' },
            makeLink('/explore', { class: 'btn btn--primary' }, el('span', { text: 'Explore stories' }), icon('arrowRight', 16)),
            makeLink('/submit', { class: 'btn btn--ghost' }, 'Submit an idea'),
            !state.user && s.allow_registration !== false ? makeLink('/register', { class: 'btn btn--ghost' }, 'Join the community') : null
          ),
          el('div', { class: 'hero__meta' },
            el('span', { class: 'meta-pill' }, icon('spark', 14), el('span', { text: 'Curated & community-driven' })),
            el('span', { class: 'meta-pill' }, icon('shield', 14), el('span', { text: 'Built for clarity' }))
          )
        ),
        el('div', { class: 'hero__visual', 'aria-hidden': 'true' },
          el('div', { class: 'hero__panel' },
            el('div', { class: 'hero__panel-grid' },
              el('div', { class: 'hero__panel-card' }, el('span', { class: 'hero__panel-kicker', text: 'MANNART' }), el('strong', { text: 'Bold art, thoughtfully presented.' })),
              el('div', { class: 'hero__panel-card hero__panel-card--muted' }, el('span', { class: 'hero__panel-kicker', text: 'Discover' }), el('span', { text: 'Stories • Guides • Community' })),
              el('div', { class: 'hero__panel-card hero__panel-card--accent' }, el('span', { class: 'hero__panel-kicker', text: 'Signal' }), el('span', { text: 'Less noise. More substance.' }))
            )
          )
        )
      ))
    );

    const statsBar = el('section', { class: 'stats-bar' },
      container(el('div', { class: 'stats-bar__grid' },
        statCard('Stories', stats?.content_count || 0, 'book'),
        statCard('Categories', stats?.category_count || 0, 'folder'),
        statCard('Members', stats?.member_count || 0, 'users'),
        statCard('Reads', stats?.total_views || 0, 'eye')
      ))
    );

    const featuredSection = sectionBlock(container(
      el('div', { class: 'section__head' },
        el('div', {},
          el('p', { class: 'eyebrow', text: 'Featured' }),
          el('h2', { class: 'section__title', text: 'Stories worth your time' })
        ),
        makeLink('/explore', { class: 'btn btn--ghost btn--sm' }, 'View all', icon('arrowRight', 14))
      ),
      featured.length ? contentGrid(featured) : emptyState({
        title: 'No published content yet',
        description: state.isAdmin
          ? 'Your site is ready. Create the first post from the admin dashboard.'
          : 'Fresh stories are on the way. In the meantime, explore categories or submit an idea.',
        iconName: 'spark',
        action: state.isAdmin ? el('a', { class: 'btn btn--primary', href: '/admin.html#/content/new' }, 'Create first post') : makeLink('/submit', { class: 'btn btn--primary' }, 'Submit an idea')
      })
    ), 'section--featured');

    const catsSection = cats.length ? sectionBlock(container(
      el('div', { class: 'section__head' },
        el('div', {},
          el('p', { class: 'eyebrow', text: 'Browse' }),
          el('h2', { class: 'section__title', text: 'Explore by category' })
        ),
        makeLink('/categories', { class: 'btn btn--ghost btn--sm' }, 'All categories', icon('arrowRight', 14))
      ),
      categoryPills(cats, ''),
      el('div', { class: 'category-grid' },
        ...cats.slice(0, 6).map((c) => makeLink(`/category/${encodeURIComponent(c.slug)}`, { class: 'category-card' },
          el('div', { class: 'category-card__top' },
            el('span', { class: 'category-card__icon' }, icon('folder', 18)),
            el('span', { class: 'category-card__count', text: `${formatNumber(c.content_count || 0)} posts` })
          ),
          el('h3', { class: 'category-card__name', text: c.name || 'Category' }),
          el('p', { class: 'category-card__desc', text: c.description || 'Explore stories in this category.' }),
          el('span', { class: 'category-card__arrow', 'aria-hidden': 'true' }, icon('arrowRight', 16))
        ))
      )
    ), 'section--categories') : null;

    const latestSection = sectionBlock(container(
      el('div', { class: 'section__head' },
        el('div', {},
          el('p', { class: 'eyebrow', text: 'Latest' }),
          el('h2', { class: 'section__title', text: 'Fresh from the archive' })
        ),
        makeLink('/explore?sort=latest', { class: 'btn btn--ghost btn--sm' }, 'See more', icon('arrowRight', 14))
      ),
      latest.length ? contentGrid(latest) : null
    ), 'section--latest');

    const cta = sectionBlock(container(
      el('div', { class: 'cta-banner' },
        el('div', { class: 'cta-banner__content' },
          el('p', { class: 'eyebrow', text: 'Got something to say?' }),
          el('h2', { class: 'cta-banner__title', text: 'Share your work with the Mannart community.' }),
          el('p', { class: 'cta-banner__text', text: 'Submit an artwork, propose an exhibition, or send feedback. Every great gallery starts with a conversation.' })
        ),
        el('div', { class: 'cta-banner__actions' },
          makeLink('/submit', { class: 'btn btn--primary' }, 'Submit an idea'),
          makeLink('/explore', { class: 'btn btn--ghost' }, 'Browse stories')
        )
      )
    ), 'section--cta');

    renderInto(mount, [hero, statsBar, featuredSection, catsSection, latestSection, cta].filter(Boolean));
  } catch (err) {
    console.error(err);
    renderInto(mount, container(errorState({ message: formatError(err), onRetry: () => viewHome() })));
  }
}
function parseTagsInput(value) {
  return String(value || '')
    .split(',')
    .map((t) => slugify(t, 40))
    .filter(Boolean)
    .slice(0, 5);
}

function syncQuery(params) {
  setQueryParams(params, true);
}

function pagination({ page, total, pageSize, onPage }) {
  const pages = Math.max(1, Math.ceil((total || 0) / (pageSize || 12)));
  if (pages <= 1) return null;
  const makeBtn = (label, p, opts = {}) => el('button', {
    class: `btn btn--ghost btn--sm pagination__btn${opts.active ? ' is-active' : ''}`,
    type: 'button',
    disabled: !!opts.disabled,
    'aria-current': opts.active ? 'page' : null,
    onclick: () => onPage(p),
  }, label);

  const items = [];
  items.push(makeBtn('Prev', page - 1, { disabled: page <= 1 }));
  const windowSize = 5;
  let start = Math.max(1, page - Math.floor(windowSize / 2));
  let end = Math.min(pages, start + windowSize - 1);
  start = Math.max(1, end - windowSize + 1);
  if (start > 1) {
    items.push(makeBtn('1', 1, { active: page === 1 }));
    if (start > 2) items.push(el('span', { class: 'pagination__ellipsis', text: '…' }));
  }
  for (let p = start; p <= end; p++) items.push(makeBtn(String(p), p, { active: p === page }));
  if (end < pages) {
    if (end < pages - 1) items.push(el('span', { class: 'pagination__ellipsis', text: '…' }));
    items.push(makeBtn(String(pages), pages, { active: page === pages }));
  }
  items.push(makeBtn('Next', page + 1, { disabled: page >= pages }));
  return el('nav', { class: 'pagination', 'aria-label': 'Pagination' }, ...items);
}

async function viewExplore() {
  const s = settings();
  const state = getState();
  const q = getQueryParams();
  const initial = {
    q: q.q || '',
    category: q.category || '',
    tag: q.tag || '',
    sort: q.sort || 'latest',
    page: Math.max(1, Number(q.page || 1) || 1),
  };

  setPageSeo({
    title: 'Explore',
    description: `Search and filter stories on ${s.site_name || 'Mannart'}.`,
    path: '/explore',
  });
  setDefaultJsonLd();

  const resultsHost = el('div', { class: 'explore-results' });
  const countEl = el('p', { class: 'muted small results-count', text: '' });
  const searchInput = el('input', {
    class: 'input input--search',
    type: 'search',
    name: 'q',
    placeholder: 'Search stories, topics, keywords…',
    value: initial.q,
    'aria-label': 'Search content',
    autocomplete: 'off',
  });
  const categorySelect = el('select', { class: 'input select', name: 'category', 'aria-label': 'Filter by category' },
    el('option', { value: '', text: 'All categories' }),
    ...(state.categories || []).map((c) => el('option', { value: c.slug || '', text: c.name || 'Category', selected: initial.category === c.slug }))
  );
  const tagInput = el('input', {
    class: 'input',
    type: 'text',
    name: 'tag',
    placeholder: 'Tag (e.g. design)',
    value: initial.tag,
    'aria-label': 'Filter by tag',
  });
  const sortSelect = el('select', { class: 'input select', name: 'sort', 'aria-label': 'Sort content' },
    el('option', { value: 'latest', text: 'Latest', selected: initial.sort === 'latest' }),
    el('option', { value: 'popular', text: 'Popular', selected: initial.sort === 'popular' }),
    el('option', { value: 'oldest', text: 'Oldest', selected: initial.sort === 'oldest' }),
    el('option', { value: 'title', text: 'Title A–Z', selected: initial.sort === 'title' })
  );

  const filters = { ...initial };

  async function load() {
    if (!isConfigured()) {
      renderInto(resultsHost, emptyState({ title: 'Connect Supabase', description: 'Add your project URL and public anon key in config.js to enable search.', iconName: 'settings' }));
      return;
    }
    setBusyLoading(resultsHost, 6, 'card');
    syncQuery({
      q: filters.q,
      category: filters.category,
      tag: filters.tag,
      sort: filters.sort !== 'latest' ? filters.sort : '',
      page: filters.page > 1 ? String(filters.page) : '',
    });
    try {
      const { items, total } = await searchContent({
        q: filters.q,
        category: filters.category,
        tag: filters.tag,
        sort: filters.sort,
        page: filters.page,
        pageSize: s.items_per_page || 12,
      });
      countEl.textContent = `${formatNumber(total)} ${total === 1 ? 'result' : 'results'}`;
      const grid = items.length ? contentGrid(items) : emptyState({
        title: 'No matching stories',
        description: 'Try a different search, category, or tag.',
        iconName: 'search',
        action: el('button', { class: 'btn btn--ghost', type: 'button', onclick: () => {
          filters.q = ''; filters.category = ''; filters.tag = ''; filters.sort = 'latest'; filters.page = 1;
          searchInput.value = ''; categorySelect.value = ''; tagInput.value = ''; sortSelect.value = 'latest';
          load();
        } }, 'Clear filters')
      });
      const pager = pagination({
        page: filters.page,
        total,
        pageSize: s.items_per_page || 12,
        onPage: (p) => { filters.page = p; load(); window.scrollTo({ top: 0, behavior: 'smooth' }); },
      });
      renderInto(resultsHost, [grid, pager].filter(Boolean));
    } catch (err) {
      console.error(err);
      countEl.textContent = '';
      renderInto(resultsHost, errorState({ message: formatError(err), onRetry: load }));
    }
  }

  const debouncedLoad = debounce(() => { filters.page = 1; load(); }, 300);
  searchInput.addEventListener('input', () => { filters.q = searchInput.value.trim(); debouncedLoad(); });
  categorySelect.addEventListener('change', () => { filters.category = categorySelect.value; filters.page = 1; load(); });
  tagInput.addEventListener('input', () => { filters.tag = slugify(tagInput.value, 40); debouncedLoad(); });
  tagInput.addEventListener('change', () => { filters.tag = slugify(tagInput.value, 40); filters.page = 1; load(); });
  sortSelect.addEventListener('change', () => { filters.sort = sortSelect.value; filters.page = 1; load(); });

  const filterBar = el('div', { class: 'filter-bar' },
    el('div', { class: 'filter-bar__search' },
      el('label', { class: 'field field--inline-grow' },
        el('span', { class: 'sr-only', text: 'Search' }),
        searchInput
      )
    ),
    el('div', { class: 'filter-bar__controls' },
      el('label', { class: 'field' }, el('span', { class: 'field__label sr-only', text: 'Category' }), categorySelect),
      el('label', { class: 'field' }, el('span', { class: 'field__label sr-only', text: 'Tag' }), tagInput),
      el('label', { class: 'field' }, el('span', { class: 'field__label sr-only', text: 'Sort' }), sortSelect)
    )
  );

  const categoryChips = el('div', { class: 'filter-chips' },
    el('button', { class: `chip chip--filter${!filters.category ? ' is-active' : ''}`, type: 'button', onclick: () => { filters.category = ''; categorySelect.value = ''; filters.page = 1; load(); renderActiveChips(); } }, 'All'),
    ...(state.categories || []).map((c) => el('button', {
      class: `chip chip--filter${filters.category === c.slug ? ' is-active' : ''}`,
      type: 'button',
      'data-slug': c.slug || '',
      onclick: () => { filters.category = c.slug || ''; categorySelect.value = c.slug || ''; filters.page = 1; load(); renderActiveChips(); }
    }, c.name || 'Category'))
  );

  function renderActiveChips() {
    categoryChips.querySelectorAll('[data-slug]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.slug === filters.category);
    });
    const allBtn = categoryChips.querySelector('.chip--filter:not([data-slug])');
    if (allBtn) allBtn.classList.toggle('is-active', !filters.category);
  }

  renderInto(mainEl(), pageWrap(container(
    pageHeader({
      eyebrow: 'Library',
      title: 'Explore',
      description: 'Search, filter, and discover stories across the archive.',
    }),
    filterBar,
    categoryChips,
    el('div', { class: 'results-bar' }, countEl),
    resultsHost
  )));

  await load();
}
async function viewCategories() {
  const s = settings();
  setPageSeo({
    title: 'Categories',
    description: `Browse all categories on ${s.site_name || 'Mannart'}.`,
    path: '/categories',
  });
  setDefaultJsonLd();
  const cats = getState().categories || [];

  renderInto(mainEl(), pageWrap(container(
    pageHeader({
      eyebrow: 'Browse',
      title: 'Categories',
      description: 'Find stories by topic and explore what interests you most.',
    }),
    cats.length ? el('div', { class: 'category-grid category-grid--full' },
      ...cats.map((c) => makeLink(`/category/${encodeURIComponent(c.slug)}`, { class: 'category-card' },
        el('div', { class: 'category-card__top' },
          el('span', { class: 'category-card__icon' }, icon('folder', 18)),
          el('span', { class: 'category-card__count', text: `${formatNumber(c.content_count || 0)} posts` })
        ),
        el('h3', { class: 'category-card__name', text: c.name || 'Category' }),
        el('p', { class: 'category-card__desc', text: c.description || 'Explore stories in this category.' }),
        el('span', { class: 'category-card__arrow', 'aria-hidden': 'true' }, icon('arrowRight', 16))
      ))
    ) : emptyState({
      title: 'No categories yet',
      description: 'Categories will appear here once they are created.',
      iconName: 'folder',
      action: getState().isAdmin ? el('a', { class: 'btn btn--primary', href: '/admin.html#/categories' }, 'Manage categories') : null
    })
  )));
}

async function viewCategory(slug) {
  const s = settings();
  const state = getState();
  const cat = (state.categories || []).find((c) => c.slug === slug) || null;
  const name = cat?.name || slug.replace(/-/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
  const description = cat?.description || `Stories published in ${name}.`;

  setPageSeo({
    title: name,
    description,
    path: `/category/${encodeURIComponent(slug)}`,
  });
  setDefaultJsonLd();

  const q = getQueryParams();
  const filters = {
    q: q.q || '',
    sort: q.sort || 'latest',
    page: Math.max(1, Number(q.page || 1) || 1),
  };
  const resultsHost = el('div', { class: 'explore-results' });
  const countEl = el('p', { class: 'muted small results-count', text: '' });
  const searchInput = el('input', { class: 'input input--search', type: 'search', placeholder: `Search in ${name}…`, value: filters.q, 'aria-label': 'Search category content' });
  const sortSelect = el('select', { class: 'input select', 'aria-label': 'Sort' },
    el('option', { value: 'latest', text: 'Latest', selected: filters.sort === 'latest' }),
    el('option', { value: 'popular', text: 'Popular', selected: filters.sort === 'popular' }),
    el('option', { value: 'oldest', text: 'Oldest', selected: filters.sort === 'oldest' }),
    el('option', { value: 'title', text: 'Title A–Z', selected: filters.sort === 'title' })
  );

  async function load() {
    if (!isConfigured()) {
      renderInto(resultsHost, emptyState({ title: 'Connect Supabase', description: 'Add your project URL and public anon key in config.js to enable content.', iconName: 'settings' }));
      return;
    }
    setBusyLoading(resultsHost, 6, 'card');
    syncQuery({ q: filters.q, sort: filters.sort !== 'latest' ? filters.sort : '', page: filters.page > 1 ? String(filters.page) : '' });
    try {
      const { items, total } = await searchContent({
        q: filters.q,
        category: slug,
        sort: filters.sort,
        page: filters.page,
        pageSize: s.items_per_page || 12,
      });
      countEl.textContent = `${formatNumber(total)} ${total === 1 ? 'result' : 'results'}`;
      const grid = items.length ? contentGrid(items) : emptyState({
        title: 'No stories in this category yet',
        description: filters.q ? 'Try a different search term.' : 'Check back soon for new content.',
        iconName: 'book',
        action: filters.q ? el('button', { class: 'btn btn--ghost', type: 'button', onclick: () => { filters.q = ''; searchInput.value = ''; filters.page = 1; load(); } }, 'Clear search') : makeLink('/explore', { class: 'btn btn--ghost' }, 'Browse all stories')
      });
      const pager = pagination({ page: filters.page, total, pageSize: s.items_per_page || 12, onPage: (p) => { filters.page = p; load(); window.scrollTo({ top: 0, behavior: 'smooth' }); } });
      renderInto(resultsHost, [grid, pager].filter(Boolean));
    } catch (err) {
      console.error(err);
      countEl.textContent = '';
      renderInto(resultsHost, errorState({ message: formatError(err), onRetry: load }));
    }
  }

  const debounced = debounce(() => { filters.page = 1; load(); }, 300);
  searchInput.addEventListener('input', () => { filters.q = searchInput.value.trim(); debounced(); });
  sortSelect.addEventListener('change', () => { filters.sort = sortSelect.value; filters.page = 1; load(); });

  renderInto(mainEl(), pageWrap(container(
    el('nav', { class: 'breadcrumb', 'aria-label': 'Breadcrumb' },
      makeLink('/', { class: 'breadcrumb__link' }, 'Home'),
      el('span', { class: 'breadcrumb__sep', 'aria-hidden': 'true', text: '/' }),
      makeLink('/categories', { class: 'breadcrumb__link' }, 'Categories'),
      el('span', { class: 'breadcrumb__sep', 'aria-hidden': 'true', text: '/' }),
      el('span', { class: 'breadcrumb__current', text: name })
    ),
    pageHeader({
      eyebrow: 'Category',
      title: name,
      description,
    }),
    el('div', { class: 'filter-bar' },
      el('div', { class: 'filter-bar__search' }, el('label', { class: 'field field--inline-grow' }, el('span', { class: 'sr-only', text: 'Search' }), searchInput)),
      el('div', { class: 'filter-bar__controls' }, el('label', { class: 'field' }, el('span', { class: 'sr-only', text: 'Sort' }), sortSelect))
    ),
    el('div', { class: 'results-bar' }, countEl),
    resultsHost
  )));

  await load();
}
async function viewContent(slug) {
  const mount = el('div', {});
  renderInto(mainEl(), pageWrap(container(mount)));
  setBusyLoading(mount, 1, 'article');

  try {
    if (!isConfigured()) {
      renderInto(mount, emptyState({
        title: 'Connect Supabase',
        description: 'Add your project URL and public anon key in config.js to load stories.',
        iconName: 'settings',
        action: makeLink('/', { class: 'btn btn--primary' }, 'Back home')
      }));
      return;
    }
    const data = await getContentBySlug(slug);
    if (!data?.item) {
      setPageSeo({ title: 'Not found', description: 'The content you requested could not be found.', path: `/p/${slug}` });
      setDefaultJsonLd();
      renderInto(mount, emptyState({
        title: 'Content not found',
        description: 'This story may have been removed, unpublished, or the link may be incorrect.',
        iconName: 'alert',
        action: makeLink('/explore', { class: 'btn btn--primary' }, 'Browse stories')
      }));
      return;
    }

    const { item, comments, related } = data;
    const s = settings();
    const state = getState();
    const catName = item.categories?.name || '';
    const catSlug = item.categories?.slug || '';
    const authorName = item.profiles?.display_name || item.profiles?.username || 'Mannart';
    const cover = safeUrl(item.cover_url);
    const canonicalPath = `/p/${encodeURIComponent(item.slug)}`;
    const canonicalUrl = new URL(canonicalPath, location.origin).href;

    setPageSeo({
      title: item.seo_title || item.title,
      description: item.seo_description || item.excerpt || truncate(item.body || '', 160),
      image: cover || s.og_image || '',
      type: 'article',
      path: canonicalPath,
    });
    setJsonLd({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Article',
          headline: item.title || '',
          description: item.seo_description || item.excerpt || '',
          image: cover ? [cover] : undefined,
          datePublished: item.published_at || item.created_at || undefined,
          dateModified: item.updated_at || item.published_at || undefined,
          author: { '@type': 'Person', name: authorName },
          publisher: { '@type': 'Organization', name: s.site_name || 'Mannart' },
          mainEntityOfPage: canonicalUrl,
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: new URL('/', location.origin).href },
            ...(catSlug ? [{ '@type': 'ListItem', position: 2, name: catName, item: new URL(`/category/${encodeURIComponent(catSlug)}`, location.origin).href }] : []),
            { '@type': 'ListItem', position: catSlug ? 3 : 2, name: item.title || 'Article', item: canonicalUrl },
          ],
        },
      ],
    });

    // View counter (once per slug per page load)
    const viewKey = `view:${item.id}`;
    if (lastViewKey !== viewKey) {
      lastViewKey = viewKey;
      incrementViews(item.id).catch(() => {});
    }

    // Bookmark state
    let bookmarked = false;
    async function refreshBookmarkState() {
      if (!getState().user) { bookmarked = false; updateBookmarkBtn(); return; }
      try {
        const bms = await getBookmarks();
        bookmarked = (bms || []).some((b) => b?.content?.id === item.id || b?.content_id === item.id);
      } catch { bookmarked = false; }
      updateBookmarkBtn();
    }

    const bookmarkBtn = el('button', { class: 'btn btn--ghost btn--sm', type: 'button' });
    function updateBookmarkBtn() {
      bookmarkBtn.replaceChildren(icon('bookmark', 16), el('span', { text: bookmarked ? 'Saved' : 'Save' }));
      bookmarkBtn.classList.toggle('is-active', bookmarked);
      bookmarkBtn.setAttribute('aria-pressed', bookmarked ? 'true' : 'false');
    }
    updateBookmarkBtn();
    bookmarkBtn.addEventListener('click', async () => {
      if (!getState().user) {
        toast('Sign in to save stories.', 'info');
        navigate(`/login?next=${encodeURIComponent(canonicalPath)}`);
        return;
      }
      bookmarkBtn.disabled = true;
      try {
        bookmarked = await toggleBookmark(item.id);
        updateBookmarkBtn();
        toast(bookmarked ? 'Saved to your profile.' : 'Removed from saved.', 'success');
      } catch (err) {
        toast(formatError(err), 'error');
      } finally {
        bookmarkBtn.disabled = false;
      }
    });

    const copyBtn = el('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: async () => {
      const ok = await copyToClipboard(canonicalUrl);
      toast(ok ? 'Link copied.' : 'Could not copy link.', ok ? 'success' : 'error');
    } }, icon('copy', 16), el('span', { text: 'Copy link' }));

    const reportBtn = el('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => openReportModal(item) }, icon('flag', 16), el('span', { text: 'Report' }));

    const tags = Array.isArray(item.tags) ? item.tags : [];
    const bodyHtml = parseMarkdown(item.body || '');

    const commentsList = el('div', { class: 'comments-list' });
    function renderComments(list) {
      if (!list?.length) {
        renderInto(commentsList, el('p', { class: 'muted', text: 'No comments yet. Be the first to share your thoughts.' }));
        return;
      }
      renderInto(commentsList, list.map((c) => el('article', { class: 'comment' },
        avatar(c.profiles || { display_name: 'User' }, 'sm'),
        el('div', { class: 'comment__body' },
          el('div', { class: 'comment__meta' },
            el('strong', { class: 'comment__author', text: c.profiles?.display_name || c.profiles?.username || 'Member' }),
            el('span', { class: 'muted small', text: formatRelative(c.created_at) })
          ),
          el('p', { class: 'comment__text', text: c.body || '' })
        )
      )));
    }
    renderComments(comments);

    const commentFormWrap = el('div', { class: 'comment-form-wrap' });
    function renderCommentForm() {
      const authed = !!getState().user;
      const commentsEnabled = settings().comments_enabled !== false;
      if (!commentsEnabled) {
        renderInto(commentFormWrap, el('div', { class: 'alert alert--info' }, el('span', { text: 'Comments are currently disabled.' })));
        return;
      }
      if (!authed) {
        renderInto(commentFormWrap, el('div', { class: 'comment-login-prompt' },
          el('p', { class: 'muted', text: 'Sign in to join the conversation.' }),
          authActionLinks(canonicalPath)
        ));
        return;
      }
      const form = el('form', { class: 'form comment-form', novalidate: '' },
        el('label', { class: 'field' },
          el('span', { class: 'field__label', text: 'Add a comment' }),
          el('textarea', { class: 'input textarea', name: 'body', rows: '4', required: '', maxlength: '4000', placeholder: 'Share your thoughts…' })
        ),
        el('div', { class: 'form-error' }),
        el('div', { class: 'form-actions' },
          el('button', { class: 'btn btn--primary', type: 'submit', text: 'Post comment' })
        )
      );
      handleForm(form, async (fd, formEl) => {
        const body = String(fd.body || '').trim();
        if (body.length < 2) throw new Error('Comment is too short.');
        await addComment({ content_id: item.id, body });
        formEl.reset();
        toast('Comment posted.', 'success');
        const refreshed = await getContentBySlug(slug);
        renderComments(refreshed?.comments || []);
      });
      renderInto(commentFormWrap, form);
    }
    renderCommentForm();

    const article = el('article', { class: 'article' },
      el('nav', { class: 'breadcrumb', 'aria-label': 'Breadcrumb' },
        makeLink('/', { class: 'breadcrumb__link' }, 'Home'),
        el('span', { class: 'breadcrumb__sep', 'aria-hidden': 'true', text: '/' }),
        makeLink('/explore', { class: 'breadcrumb__link' }, 'Explore'),
        ...(catSlug ? [
          el('span', { class: 'breadcrumb__sep', 'aria-hidden': 'true', text: '/' }),
          makeLink(`/category/${encodeURIComponent(catSlug)}`, { class: 'breadcrumb__link' }, catName),
        ] : []),
        el('span', { class: 'breadcrumb__sep', 'aria-hidden': 'true', text: '/' }),
        el('span', { class: 'breadcrumb__current', text: item.title || 'Article' })
      ),
      el('header', { class: 'article__header' },
        catName ? makeLink(catSlug ? `/category/${encodeURIComponent(catSlug)}` : '/categories', { class: 'badge badge--accent' }, catName) : null,
        el('h1', { class: 'article__title', text: item.title || 'Untitled' }),
        item.excerpt ? el('p', { class: 'article__lead', text: item.excerpt }) : null,
        el('div', { class: 'article__meta' },
          el('span', { class: 'article__author' },
            avatar(item.profiles || { display_name: authorName }, 'sm'),
            el('span', { class: 'article__author-name', text: authorName })
          ),
          el('span', { class: 'meta-sep', 'aria-hidden': 'true', text: '•' }),
          el('time', { class: 'muted', datetime: item.published_at || item.created_at || '', text: formatDate(item.published_at || item.created_at) }),
          el('span', { class: 'meta-sep', 'aria-hidden': 'true', text: '•' }),
          el('span', { class: 'muted' }, icon('eye', 14), el('span', { text: ` ${formatNumber(item.view_count || 0)} views` })),
          el('span', { class: 'meta-sep', 'aria-hidden': 'true', text: '•' }),
          el('span', { class: 'muted', text: formatReadTime(item.body || '') })
        ),
        el('div', { class: 'article__actions' }, bookmarkBtn, copyBtn, reportBtn)
      ),
      cover ? el('figure', { class: 'article__cover' },
        el('img', { src: cover, alt: item.title || 'Article cover', loading: 'eager' })
      ) : null,
      el('div', { class: 'article__body prose', html: bodyHtml }),
      tags.length ? el('div', { class: 'article__tags' },
        el('span', { class: 'muted small', text: 'Tags:' }),
        ...tags.map((t) => makeLink(`/explore?tag=${encodeURIComponent(slugify(t, 40))}`, { class: 'chip chip--tag' }, `#${t}`))
      ) : null,
      el('hr', { class: 'divider' }),
      el('section', { class: 'comments-section', 'aria-labelledby': 'comments-title' },
        el('div', { class: 'section__head' },
          el('div', {},
            el('p', { class: 'eyebrow', text: 'Discussion' }),
            el('h2', { id: 'comments-title', class: 'section__title section__title--sm', text: `Comments (${comments?.length || 0})` })
          )
        ),
        commentFormWrap,
        commentsList
      )
    );

    const relatedSection = (related && related.length) ? el('section', { class: 'section related-section' },
      el('div', { class: 'section__head' },
        el('div', {},
          el('p', { class: 'eyebrow', text: 'Keep reading' }),
          el('h2', { class: 'section__title section__title--sm', text: 'Related stories' })
        )
      ),
      contentGrid(related)
    ) : null;

    renderInto(mount, [article, relatedSection].filter(Boolean));
    refreshBookmarkState();
  } catch (err) {
    console.error(err);
    renderInto(mount, errorState({ message: formatError(err), onRetry: () => viewContent(slug) }));
  }
}
function openReportModal(item) {
  const state = getState();
  if (!state.user) {
    toast('Sign in to report content.', 'info');
    navigate(`/login?next=${encodeURIComponent(`/p/${item.slug}`)}`);
    return;
  }
  const form = el('form', { class: 'form stack', id: 'report-form' },
    el('p', { class: 'muted', text: `Report "${item.title || 'this content'}" for review.` }),
    el('label', { class: 'field' },
      el('span', { class: 'field__label', text: 'Reason' }),
      el('select', { class: 'input select', name: 'reason', required: '' },
        el('option', { value: '', text: 'Select a reason' }),
        el('option', { value: 'spam', text: 'Spam or misleading' }),
        el('option', { value: 'abuse', text: 'Harassment or abuse' }),
        el('option', { value: 'inappropriate', text: 'Inappropriate content' }),
        el('option', { value: 'copyright', text: 'Copyright concern' }),
        el('option', { value: 'other', text: 'Other' })
      )
    ),
    el('label', { class: 'field' },
      el('span', { class: 'field__label', text: 'Details (optional)' }),
      el('textarea', { class: 'input textarea', name: 'details', rows: '4', maxlength: '2000', placeholder: 'Add any helpful context…' })
    ),
    el('div', { class: 'form-error' })
  );

  const m = modal({
    title: 'Report content',
    content: form,
    actions: [
      el('button', { class: 'btn btn--ghost', type: 'button', onclick: () => m.close() }, 'Cancel'),
      el('button', { class: 'btn btn--danger', type: 'submit', form: 'report-form' }, 'Submit report'),
    ],
  });
  // attach form id for submit button association
  form.id = 'report-form';
  handleForm(form, async (fd) => {
    const reason = String(fd.reason || '').trim();
    if (!reason) throw new Error('Please select a reason.');
    await reportContent({ content_id: item.id, reason, details: String(fd.details || '') });
    toast('Report submitted. Thank you.', 'success');
    m.close();
  });
}

async function viewPage(slug) {
  const mount = el('div', {});
  renderInto(mainEl(), pageWrap(container(mount)));
  setBusyLoading(mount, 1, 'article');
  try {
    const data = await getContentBySlug(slug);
    const item = data?.item;
    if (!item || item.type !== 'page') {
      setPageSeo({ title: 'Page not found', description: 'This page could not be found.', path: `/page/${slug}` });
      setDefaultJsonLd();
      renderInto(mount, emptyState({
        title: 'Page not found',
        description: 'The page you requested is unavailable.',
        iconName: 'alert',
        action: makeLink('/', { class: 'btn btn--primary' }, 'Go home')
      }));
      return;
    }
    setPageSeo({
      title: item.seo_title || item.title,
      description: item.seo_description || item.excerpt || truncate(item.body || '', 160),
      image: safeUrl(item.cover_url) || settings().og_image || '',
      type: 'website',
      path: `/page/${encodeURIComponent(item.slug)}`,
    });
    setDefaultJsonLd();
    renderInto(mount, el('article', { class: 'article article--page' },
      el('header', { class: 'article__header' },
        el('p', { class: 'eyebrow', text: 'Page' }),
        el('h1', { class: 'article__title', text: item.title || 'Page' }),
        item.excerpt ? el('p', { class: 'article__lead', text: item.excerpt }) : null
      ),
      safeUrl(item.cover_url) ? el('figure', { class: 'article__cover' }, el('img', { src: safeUrl(item.cover_url), alt: item.title || 'Page cover', loading: 'lazy' })) : null,
      el('div', { class: 'article__body prose', html: parseMarkdown(item.body || '') })
    ));
  } catch (err) {
    console.error(err);
    renderInto(mount, errorState({ message: formatError(err), onRetry: () => viewPage(slug) }));
  }
}
async function viewProfile() {
  if (!requireAuth('/profile')) return;
  const state = getState();
  const s = settings();
  setPageSeo({ title: 'Profile', description: 'Manage your Mannart profile and account.', path: '/profile' });
  setDefaultJsonLd();

  const mount = el('div', {});
  renderInto(mainEl(), pageWrap(container(mount)));
  setBusyLoading(mount, 2, 'card');

  await refreshAuth();
  const fresh = getState();
  const profile = fresh.profile || {};
  const user = fresh.user;

  const profileForm = el('form', { class: 'form stack', novalidate: '' },
    el('div', { class: 'form-grid' },
      el('label', { class: 'field' },
        el('span', { class: 'field__label', text: 'Display name' }),
        el('input', { class: 'input', name: 'display_name', type: 'text', required: '', maxlength: '80', value: profile.display_name || '' })
      ),
      el('label', { class: 'field' },
        el('span', { class: 'field__label', text: 'Username' }),
        el('input', { class: 'input', name: 'username', type: 'text', maxlength: '40', pattern: '[a-zA-Z0-9_]+', value: profile.username || '', placeholder: 'letters, numbers, underscores' })
      )
    ),
    el('label', { class: 'field' },
      el('span', { class: 'field__label', text: 'Bio' }),
      el('textarea', { class: 'input textarea', name: 'bio', rows: '4', maxlength: '500', placeholder: 'A short bio…' }, profile.bio || '')
    ),
    el('label', { class: 'field' },
      el('span', { class: 'field__label', text: 'Website' }),
      el('input', { class: 'input', name: 'website', type: 'url', maxlength: '200', value: profile.website || '', placeholder: 'https://…' })
    ),
    el('div', { class: 'form-error' }),
    el('div', { class: 'form-actions' },
      el('button', { class: 'btn btn--primary', type: 'submit', text: 'Save profile' })
    )
  );
  handleForm(profileForm, async (fd) => {
    const patch = {
      display_name: String(fd.display_name || '').trim(),
      username: String(fd.username || '').trim(),
      bio: String(fd.bio || '').trim(),
      website: String(fd.website || '').trim(),
    };
    if (!patch.display_name) throw new Error('Display name is required.');
    if (patch.username && !/^[a-zA-Z0-9_]{2,40}$/.test(patch.username)) throw new Error('Username must be 2–40 characters (letters, numbers, underscores).');
    if (patch.website && !safeUrl(patch.website)) throw new Error('Website must be a valid URL.');
    await updateProfile(patch);
    await refreshAuth();
    toast('Profile updated.', 'success');
    route();
  });

  const avatarInput = el('input', { class: 'sr-only', type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', id: 'avatar-input' });
  const avatarStatus = el('p', { class: 'muted small', text: 'JPG, PNG, WebP or GIF. Max 2 MB.' });
  avatarInput.addEventListener('change', async () => {
    const file = avatarInput.files?.[0];
    if (!file) return;
    avatarStatus.textContent = 'Uploading avatar…';
    try {
      await uploadAvatar(file);
      await refreshAuth();
      toast('Avatar updated.', 'success');
      route();
    } catch (err) {
      avatarStatus.textContent = formatError(err);
      toast(formatError(err), 'error');
    } finally {
      avatarInput.value = '';
    }
  });

  const passwordForm = el('form', { class: 'form stack', novalidate: '' },
    el('label', { class: 'field' },
      el('span', { class: 'field__label', text: 'New password' }),
      el('input', { class: 'input', name: 'password', type: 'password', required: '', minlength: '8', autocomplete: 'new-password', placeholder: 'At least 8 characters' }),
      el('span', { class: 'field__hint', text: 'Use 8+ characters with at least one letter and one number.' })
    ),
    el('label', { class: 'field' },
      el('span', { class: 'field__label', text: 'Confirm new password' }),
      el('input', { class: 'input', name: 'confirm_password', type: 'password', required: '', minlength: '8', autocomplete: 'new-password' })
    ),
    el('div', { class: 'form-error' }),
    el('div', { class: 'form-actions' }, el('button', { class: 'btn btn--primary', type: 'submit', text: 'Update password' }))
  );
  handleForm(passwordForm, async (fd, formEl) => {
    const p = String(fd.password || '');
    const c = String(fd.confirm_password || '');
    if (!validatePassword(p)) throw new Error('Password must be at least 8 characters and include a letter and a number.');
    if (p !== c) throw new Error('Passwords do not match.');
    await updatePassword(p);
    formEl.reset();
    toast('Password updated.', 'success');
  });

  const emailForm = el('form', { class: 'form stack', novalidate: '' },
    el('label', { class: 'field' },
      el('span', { class: 'field__label', text: 'New email address' }),
      el('input', { class: 'input', name: 'email', type: 'email', required: '', autocomplete: 'email', placeholder: 'you@example.com', value: user?.email || '' })
    ),
    el('div', { class: 'form-error' }),
    el('div', { class: 'form-actions' }, el('button', { class: 'btn btn--ghost', type: 'submit', text: 'Update email' }))
  );
  handleForm(emailForm, async (fd) => {
    const email = String(fd.email || '').trim();
    if (!validateEmail(email)) throw new Error('Enter a valid email address.');
    await updateEmail(email);
    toast('Email update requested. Check your inbox to confirm the change.', 'success', 7000);
  });

  // Tabs
  const tabPanels = {
    comments: el('div', { class: 'tab-panel' }, skeleton(2, 'card')),
    submissions: el('div', { class: 'tab-panel' }, skeleton(2, 'card')),
  };
  const tabButtons = {};
  let activeTab = 'comments';
  function showTab(name) {
    activeTab = name;
    for (const [k, btn] of Object.entries(tabButtons)) {
      btn.classList.toggle('is-active', k === name);
      btn.setAttribute('aria-selected', k === name ? 'true' : 'false');
    }
    for (const [k, panel] of Object.entries(tabPanels)) {
      panel.hidden = k !== name;
    }
  }

  tabButtons.comments = el('button', { class: 'tab-btn is-active', type: 'button', role: 'tab', 'aria-selected': 'true', onclick: () => showTab('comments') }, 'My comments');
  tabButtons.submissions = el('button', { class: 'tab-btn', type: 'button', role: 'tab', 'aria-selected': 'false', onclick: () => showTab('submissions') }, 'My submissions');

  async function loadMyComments() {
    try {
      const items = await getMyComments();
      if (!items?.length) {
        renderInto(tabPanels.comments, emptyState({ title: 'No comments yet', description: 'Your comments on stories will appear here.', iconName: 'comment' }));
        return;
      }
      renderInto(tabPanels.comments, el('div', { class: 'list-stack' }, ...items.map((c) => el('div', { class: 'list-item' },
        el('div', { class: 'list-item__body' },
          el('div', { class: 'list-item__meta' },
            badge(c.status || 'pending', c.status === 'approved' ? 'success' : c.status === 'rejected' ? 'danger' : 'warning'),
            el('span', { class: 'muted small', text: formatRelative(c.created_at) })
          ),
          el('p', { class: 'list-item__title', text: truncate(c.body, 160) }),
          c.content?.slug ? makeLink(`/p/${encodeURIComponent(c.content.slug)}`, { class: 'muted small link' }, `On: ${c.content.title || 'Story'}`) : el('span', { class: 'muted small', text: 'Content unavailable' })
        )
      ))));
    } catch (err) {
      renderInto(tabPanels.comments, errorState({ message: formatError(err), onRetry: loadMyComments }));
    }
  }

  async function loadMySubmissions() {
    try {
      const items = await getMySubmissions();
      if (!items?.length) {
        renderInto(tabPanels.submissions, emptyState({ title: 'No submissions yet', description: 'Messages you send through the submit form will appear here.', iconName: 'mail', action: makeLink('/submit', { class: 'btn btn--ghost btn--sm' }, 'Send a message') }));
        return;
      }
      renderInto(tabPanels.submissions, el('div', { class: 'list-stack' }, ...items.map((sItem) => el('div', { class: 'list-item' },
        el('div', { class: 'list-item__body' },
          el('div', { class: 'list-item__meta' },
            badge(sItem.status || 'new', sItem.status === 'resolved' ? 'success' : sItem.status === 'reviewing' ? 'warning' : 'default'),
            el('span', { class: 'muted small', text: formatDateTime(sItem.created_at) })
          ),
          el('p', { class: 'list-item__title', text: sItem.subject || '(No subject)' }),
          el('p', { class: 'muted small', text: truncate(sItem.message, 180) })
        )
      ))));
    } catch (err) {
      renderInto(tabPanels.submissions, errorState({ message: formatError(err), onRetry: loadMySubmissions }));
    }
  }

  const profileCard = el('section', { class: 'profile-card card' },
    el('div', { class: 'profile-card__top' },
      el('div', { class: 'profile-card__avatar-wrap' },
        avatar(profile, 'lg'),
        el('label', { class: 'btn btn--ghost btn--sm profile-card__avatar-btn', for: 'avatar-input' }, icon('upload', 14), el('span', { text: 'Change' })),
        avatarInput
      ),
      el('div', { class: 'profile-card__identity' },
        el('h1', { class: 'profile-card__name', text: profile.display_name || user?.email?.split('@')[0] || 'User' }),
        el('p', { class: 'muted', text: profile.username ? `@${profile.username}` : user?.email || '' }),
        el('div', { class: 'profile-card__badges' },
          badge(profile.role || 'member', profile.role === 'admin' ? 'accent' : profile.role === 'editor' ? 'warning' : 'default'),
          profile.is_active === false ? badge('Inactive', 'danger') : null
        )
      )
    ),
    profile.bio ? el('p', { class: 'profile-card__bio', text: profile.bio }) : el('p', { class: 'muted', text: 'No bio yet.' }),
    profile.website && safeUrl(profile.website) ? el('p', { class: 'profile-card__website' },
      icon('external', 14),
      el('a', { href: safeUrl(profile.website), target: '_blank', rel: 'noopener noreferrer', class: 'link', text: profile.website })
    ) : null,
    el('div', { class: 'profile-card__actions' },
      makeLink('/saved', { class: 'btn btn--ghost btn--sm' }, icon('bookmark', 14), el('span', { text: 'Saved items' })),
      el('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: handleSignOut }, icon('logout', 14), el('span', { text: 'Sign out' }))
    ),
    avatarStatus
  );

  renderInto(mount, el('div', { class: 'profile-layout' },
    el('div', { class: 'profile-layout__sidebar' }, profileCard),
    el('div', { class: 'profile-layout__main' },
      el('section', { class: 'card panel' },
        el('div', { class: 'panel__head' }, el('h2', { class: 'panel__title', text: 'Edit profile' }), el('p', { class: 'muted small', text: 'Update how you appear across the site.' })),
        el('div', { class: 'panel__body' }, profileForm)
      ),
      el('section', { class: 'card panel' },
        el('div', { class: 'panel__head' }, el('h2', { class: 'panel__title', text: 'Account security' }), el('p', { class: 'muted small', text: 'Manage your password and email address.' })),
        el('div', { class: 'panel__body stack-lg' },
          el('div', {}, el('h3', { class: 'panel__subtitle', text: 'Change password' }), passwordForm),
          el('hr', { class: 'divider' }),
          el('div', {}, el('h3', { class: 'panel__subtitle', text: 'Change email' }), emailForm)
        )
      ),
      el('section', { class: 'card panel' },
        el('div', { class: 'panel__head' }, el('h2', { class: 'panel__title', text: 'Your activity' })),
        el('div', { class: 'panel__body' },
          el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Profile activity' }, tabButtons.comments, tabButtons.submissions),
          tabPanels.comments,
          tabPanels.submissions
        )
      )
    )
  ));

  showTab('comments');
  loadMyComments();
  loadMySubmissions();
}
async function viewSaved() {
  if (!requireAuth('/saved')) return;
  const s = settings();
  setPageSeo({ title: 'Saved', description: `Your saved stories on ${s.site_name || 'Mannart'}.`, path: '/saved' });
  setDefaultJsonLd();

  const mount = el('div', {});
  renderInto(mainEl(), pageWrap(container(
    pageHeader({
      eyebrow: 'Library',
      title: 'Saved stories',
      description: 'Bookmarks you have saved for later.',
    }),
    mount
  )));
  setBusyLoading(mount, 3, 'card');

  async function load() {
    setBusyLoading(mount, 3, 'card');
    try {
      const items = await getBookmarks();
      const entries = (items || []).map((b) => ({ bookmark: b, content: b.content })).filter((x) => x.content && x.content.id);
      if (!entries.length) {
        renderInto(mount, emptyState({
          title: 'No saved stories yet',
          description: 'When you find something worth revisiting, tap Save and it will appear here.',
          iconName: 'bookmark',
          action: makeLink('/explore', { class: 'btn btn--primary' }, 'Explore stories')
        }));
        return;
      }
      renderInto(mount, el('div', { class: 'content-grid' }, ...entries.map(({ content }) => {
        const card = contentCard(content);
        // add remove action
        const footer = card.querySelector('.content-card__footer');
        if (footer) {
          const removeBtn = el('button', { class: 'btn btn--ghost btn--sm', type: 'button', title: 'Remove bookmark' }, icon('close', 14), el('span', { text: 'Remove' }));
          removeBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            removeBtn.disabled = true;
            try {
              await toggleBookmark(content.id);
              toast('Removed from saved.', 'success');
              await load();
            } catch (err) {
              toast(formatError(err), 'error');
              removeBtn.disabled = false;
            }
          });
          footer.appendChild(removeBtn);
        }
        return card;
      })));
    } catch (err) {
      console.error(err);
      renderInto(mount, errorState({ message: formatError(err), onRetry: load }));
    }
  }

  await load();
}

async function viewSubmit() {
  const s = settings();
  setPageSeo({ title: 'Submit', description: `Contact ${s.site_name || 'Mannart'} or submit an idea.`, path: '/submit' });
  setDefaultJsonLd();

  const state = getState();
  const profile = state.profile || {};
  const user = state.user;

  const form = el('form', { class: 'form stack', novalidate: '' },
    el('div', { class: 'form-grid' },
      el('label', { class: 'field' },
        el('span', { class: 'field__label', text: 'Name' }),
        el('input', { class: 'input', name: 'name', type: 'text', required: '', maxlength: '120', value: profile.display_name || '', placeholder: 'Your name' })
      ),
      el('label', { class: 'field' },
        el('span', { class: 'field__label', text: 'Email' }),
        el('input', { class: 'input', name: 'email', type: 'email', required: '', maxlength: '200', value: user?.email || '', placeholder: 'you@example.com' })
      )
    ),
    el('div', { class: 'form-grid' },
      el('label', { class: 'field' },
        el('span', { class: 'field__label', text: 'Subject' }),
        el('input', { class: 'input', name: 'subject', type: 'text', maxlength: '200', placeholder: 'What is this about?' })
      ),
      el('label', { class: 'field' },
        el('span', { class: 'field__label', text: 'Type' }),
        el('select', { class: 'input select', name: 'type' },
          el('option', { value: 'contact', text: 'General contact' }),
          el('option', { value: 'submission', text: 'Story submission' }),
          el('option', { value: 'feedback', text: 'Feedback' }),
          el('option', { value: 'pitch', text: 'Pitch / idea' })
        )
      )
    ),
    el('label', { class: 'field' },
      el('span', { class: 'field__label', text: 'Message' }),
      el('textarea', { class: 'input textarea', name: 'message', rows: '7', required: '', maxlength: '5000', placeholder: 'Write your message…' })
    ),
    el('div', { class: 'form-error' }),
    el('div', { class: 'form-actions' },
      el('button', { class: 'btn btn--primary', type: 'submit', text: 'Send message' })
    )
  );

  handleForm(form, async (fd, formEl) => {
    const name = String(fd.name || '').trim();
    const email = String(fd.email || '').trim();
    const message = String(fd.message || '').trim();
    if (!name || !email || !message) throw new Error('Name, email, and message are required.');
    if (!validateEmail(email)) throw new Error('Enter a valid email address.');
    await submitForm({
      name,
      email,
      subject: String(fd.subject || '').trim(),
      type: String(fd.type || 'contact'),
      message,
    });
    formEl.reset();
    // Refill known identity
    const p = getState().profile;
    const u = getState().user;
    if (p?.display_name) form.querySelector('[name="name"]').value = p.display_name;
    if (u?.email) form.querySelector('[name="email"]').value = u.email;
    toast('Message sent. Thank you.', 'success');
  });

  renderInto(mainEl(), pageWrap(container(
    pageHeader({
      eyebrow: 'Contact',
      title: 'Submit an idea or message',
      description: 'Share a story pitch, feedback, or a question. We read every message.',
    }),
    el('div', { class: 'split-layout' },
      el('section', { class: 'card panel' },
        el('div', { class: 'panel__body' }, form)
      ),
      el('aside', { class: 'card panel panel--muted' },
        el('div', { class: 'panel__body stack' },
          el('h2', { class: 'panel__title', text: 'Before you send' }),
          el('ul', { class: 'check-list' },
            el('li', { text: 'Be clear and specific about your idea or request.' }),
            el('li', { text: 'For pitches, include why it matters to readers.' }),
            el('li', { text: 'We may follow up by email if needed.' })
          ),
          s.contact_email ? el('div', { class: 'contact-block' },
            el('p', { class: 'muted small', text: 'Prefer email?' }),
            el('a', { class: 'link', href: safeUrl(`mailto:${s.contact_email}`) || '#', text: s.contact_email })
          ) : null,
          el('div', { class: 'contact-block' },
            el('p', { class: 'muted small', text: 'Looking for stories?' }),
            makeLink('/explore', { class: 'btn btn--ghost btn--sm' }, 'Explore the archive')
          )
        )
      )
    )
  )));
}
function redirectIfAuthed() {
  const state = getState();
  if (!state.user) return false;
  const next = normalizeNext(getQueryParams().next || '/');
  navigate(next, { replace: true });
  return true;
}

async function viewLogin() {
  const s = settings();
  if (redirectIfAuthed()) return;
  setPageSeo({ title: 'Sign in', description: `Sign in to ${s.site_name || 'Mannart'}.`, path: '/login' });
  setDefaultJsonLd();

  const form = el('form', { class: 'form stack', novalidate: '' },
    el('label', { class: 'field' },
      el('span', { class: 'field__label', text: 'Email' }),
      el('input', { class: 'input', name: 'email', type: 'email', required: '', autocomplete: 'email', placeholder: 'you@example.com' })
    ),
    el('label', { class: 'field' },
      el('span', { class: 'field__label', text: 'Password' }),
      el('input', { class: 'input', name: 'password', type: 'password', required: '', autocomplete: 'current-password', placeholder: 'Your password' })
    ),
    el('div', { class: 'form-row form-row--between' },
      makeLink('/forgot-password', { class: 'link small' }, 'Forgot password?')
    ),
    el('div', { class: 'form-error' }),
    el('button', { class: 'btn btn--primary btn--full', type: 'submit', text: 'Sign in' })
  );

  handleForm(form, async (fd) => {
    const email = String(fd.email || '').trim();
    const password = String(fd.password || '');
    if (!validateEmail(email)) throw new Error('Enter a valid email address.');
    if (!password) throw new Error('Password is required.');
    await login({ email, password });
    await refreshAuth();
    toast('Welcome back.', 'success');
    const next = normalizeNext(getQueryParams().next || '/');
    navigate(next, { replace: true });
  });

  renderInto(mainEl(), pageWrap(container(
    el('div', { class: 'auth-layout' },
      el('section', { class: 'auth-card' },
        el('p', { class: 'eyebrow', text: 'Welcome back' }),
        el('h1', { class: 'auth-card__title', text: 'Sign in' }),
        el('p', { class: 'muted', text: 'Access your profile, saved stories, and comments.' }),
        form,
        s.allow_registration !== false ? el('p', { class: 'muted auth-card__foot' },
          'New here? ',
          makeLink(`/register${location.search}`, { class: 'link' }, 'Create an account')
        ) : el('p', { class: 'muted auth-card__foot', text: 'Registration is currently closed.' })
      )
    )
  )));
}

async function viewRegister() {
  const s = settings();
  if (redirectIfAuthed()) return;
  setPageSeo({ title: 'Create account', description: `Join ${s.site_name || 'Mannart'}.`, path: '/register' });
  setDefaultJsonLd();

  if (s.allow_registration === false) {
    renderInto(mainEl(), pageWrap(container(
      el('div', { class: 'auth-layout' },
        el('section', { class: 'auth-card' },
          el('p', { class: 'eyebrow', text: 'Registration' }),
          el('h1', { class: 'auth-card__title', text: 'Registration is closed' }),
          el('p', { class: 'muted', text: 'New account sign-ups are currently disabled.' }),
          makeLink('/login', { class: 'btn btn--primary' }, 'Sign in')
        )
      )
    )));
    return;
  }

  const form = el('form', { class: 'form stack', novalidate: '' },
    el('label', { class: 'field' },
      el('span', { class: 'field__label', text: 'Display name' }),
      el('input', { class: 'input', name: 'displayName', type: 'text', required: '', maxlength: '80', autocomplete: 'name', placeholder: 'Your name' })
    ),
    el('label', { class: 'field' },
      el('span', { class: 'field__label', text: 'Email' }),
      el('input', { class: 'input', name: 'email', type: 'email', required: '', autocomplete: 'email', placeholder: 'you@example.com' })
    ),
    el('label', { class: 'field' },
      el('span', { class: 'field__label', text: 'Password' }),
      el('input', { class: 'input', name: 'password', type: 'password', required: '', minlength: '8', autocomplete: 'new-password', placeholder: 'At least 8 characters' }),
      el('span', { class: 'field__hint', text: 'Use 8+ characters with at least one letter and one number.' })
    ),
    el('label', { class: 'field' },
      el('span', { class: 'field__label', text: 'Confirm password' }),
      el('input', { class: 'input', name: 'confirm_password', type: 'password', required: '', minlength: '8', autocomplete: 'new-password', placeholder: 'Repeat your password' })
    ),
    el('div', { class: 'form-error' }),
    el('button', { class: 'btn btn--primary btn--full', type: 'submit', text: 'Create account' })
  );

  handleForm(form, async (fd) => {
    const displayName = String(fd.displayName || '').trim();
    const email = String(fd.email || '').trim();
    const password = String(fd.password || '');
    const confirm = String(fd.confirm_password || '');
    if (!displayName) throw new Error('Display name is required.');
    if (!validateEmail(email)) throw new Error('Enter a valid email address.');
    if (!validatePassword(password)) throw new Error('Password must be at least 8 characters and include a letter and a number.');
    if (password !== confirm) throw new Error('Passwords do not match.');
    const data = await register({ email, password, displayName });
    if (data?.session) {
      await refreshAuth();
      toast('Account created. Welcome to Mannart.', 'success');
      const next = normalizeNext(getQueryParams().next || '/');
      navigate(next, { replace: true });
      return;
    }
    // Email confirmation flow (no immediate session)
    renderInto(mainEl(), pageWrap(container(
      el('div', { class: 'auth-layout' },
        el('section', { class: 'auth-card' },
          el('p', { class: 'eyebrow', text: 'Almost there' }),
          el('h1', { class: 'auth-card__title', text: 'Check your inbox' }),
          el('div', { class: 'alert alert--success' },
            el('strong', { text: 'Account created.' }),
            el('p', { text: `We sent a confirmation link to ${email}. Confirm your email, then sign in.` })
          ),
          el('p', { class: 'muted small', text: 'If you do not see it, check spam. On Supabase free tier, email delivery can be limited until custom SMTP is configured.' }),
          makeLink('/login', { class: 'btn btn--primary' }, 'Go to sign in')
        )
      )
    )));
  });

  renderInto(mainEl(), pageWrap(container(
    el('div', { class: 'auth-layout' },
      el('section', { class: 'auth-card' },
        el('p', { class: 'eyebrow', text: 'Join the community' }),
        el('h1', { class: 'auth-card__title', text: 'Create your account' }),
        el('p', { class: 'muted', text: 'Save stories, join discussions, and personalize your profile.' }),
        form,
        el('p', { class: 'muted auth-card__foot' },
          'Already have an account? ',
          makeLink(`/login${location.search}`, { class: 'link' }, 'Sign in')
        )
      )
    )
  )));
}

async function viewForgotPassword() {
  const s = settings();
  if (redirectIfAuthed()) return;
  setPageSeo({ title: 'Forgot password', description: `Reset your ${s.site_name || 'Mannart'} password.`, path: '/forgot-password' });
  setDefaultJsonLd();

  const form = el('form', { class: 'form stack', novalidate: '' },
    el('label', { class: 'field' },
      el('span', { class: 'field__label', text: 'Email address' }),
      el('input', { class: 'input', name: 'email', type: 'email', required: '', autocomplete: 'email', placeholder: 'you@example.com' })
    ),
    el('div', { class: 'form-error' }),
    el('button', { class: 'btn btn--primary btn--full', type: 'submit', text: 'Send reset link' })
  );

  handleForm(form, async (fd, formEl) => {
    const email = String(fd.email || '').trim();
    if (!validateEmail(email)) throw new Error('Enter a valid email address.');
    try {
      await resetPassword(email);
    } catch (err) {
      // normalizeError already maps rate limits; rethrow with extra hint for rate limit
      if (err?.code === 'over_email_send_rate_limit') {
        throw err;
      }
      throw err;
    }
    formEl.reset();
    renderInto(mainEl(), pageWrap(container(
      el('div', { class: 'auth-layout' },
        el('section', { class: 'auth-card' },
          el('p', { class: 'eyebrow', text: 'Check your inbox' }),
          el('h1', { class: 'auth-card__title', text: 'Reset link sent' }),
          el('div', { class: 'alert alert--success' },
            el('strong', { text: 'If an account exists for that email, a reset link is on the way.' }),
            el('p', { text: 'Open the link to set a new password.' })
          ),
          el('p', { class: 'muted small', text: 'Didn’t get it? Check spam. Supabase free tier has email rate limits; custom SMTP removes this constraint (see docs/FREE_TIERS.md).' }),
          el('div', { class: 'form-actions' },
            makeLink('/login', { class: 'btn btn--primary' }, 'Back to sign in'),
            el('button', { class: 'btn btn--ghost', type: 'button', onclick: () => route() }, 'Try again')
          )
        )
      )
    )));
  });

  renderInto(mainEl(), pageWrap(container(
    el('div', { class: 'auth-layout' },
      el('section', { class: 'auth-card' },
        el('p', { class: 'eyebrow', text: 'Password recovery' }),
        el('h1', { class: 'auth-card__title', text: 'Forgot your password?' }),
        el('p', { class: 'muted', text: 'Enter your email and we’ll send you a reset link.' }),
        form,
        el('p', { class: 'muted auth-card__foot' }, makeLink('/login', { class: 'link' }, 'Back to sign in'))
      )
    )
  )));
}

async function viewNotFound() {
  setPageSeo({ title: 'Page not found', description: 'The page you requested could not be found.', path: currentPath() });
  setDefaultJsonLd();
  renderInto(mainEl(), pageWrap(container(
    el('div', { class: 'not-found' },
      el('p', { class: 'eyebrow', text: '404' }),
      el('h1', { class: 'page-title', text: 'Page not found' }),
      el('p', { class: 'page-lead', text: 'The page you’re looking for doesn’t exist or may have moved.' }),
      el('div', { class: 'form-actions' },
        makeLink('/', { class: 'btn btn--primary' }, 'Go home'),
        makeLink('/explore', { class: 'btn btn--ghost' }, 'Explore stories')
      )
    )
  )));
}
async function route() {
  const renderId = ++currentRender;
  closeMobileMenu();
  showProgress(true);

  const main = mainEl();
  if (main) {
    main.focus?.({ preventScroll: true });
  }
  window.scrollTo({ top: 0, left: 0, behavior: 'auto' });

  try {
    const match = routeMatch(currentPath());
    switch (match.name) {
      case 'home': await viewHome(); break;
      case 'explore': await viewExplore(); break;
      case 'categories': await viewCategories(); break;
      case 'category': await viewCategory(match.params.slug); break;
      case 'content': await viewContent(match.params.slug); break;
      case 'page': await viewPage(match.params.slug); break;
      case 'profile': await viewProfile(); break;
      case 'saved': await viewSaved(); break;
      case 'submit': await viewSubmit(); break;
      case 'login': await viewLogin(); break;
      case 'register': await viewRegister(); break;
      case 'forgot': await viewForgotPassword(); break;
      default: await viewNotFound(); break;
    }
  } catch (err) {
    console.error('Route render failed', err);
    if (renderId === currentRender) {
      renderInto(mainEl(), pageWrap(container(errorState({
        message: formatError(err),
        onRetry: () => route(),
      }))));
    }
  } finally {
    if (renderId === currentRender) {
      showProgress(false);
      renderNav();
      renderFooter();
    }
  }
}

function onDocumentClick(event) {
  if (event.defaultPrevented) return;
  if (event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

  const a = event.target.closest('a');
  if (!a) return;
  if (a.target && a.target !== '_self') return;
  if (a.hasAttribute('download')) return;

  const href = a.getAttribute('href');
  if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;

  let url;
  try {
    url = new URL(a.href, location.origin);
  } catch {
    return;
  }
  if (url.origin !== location.origin) return;

  // Allow admin/static files to navigate normally
  if (/\.(html|xml|txt|md|json|svg|png|jpg|jpeg|webp|gif|pdf)$/i.test(url.pathname) && url.pathname !== '/' && !url.pathname.startsWith('/p/') && !url.pathname.startsWith('/page/') && !url.pathname.startsWith('/category/')) {
    // admin.html and static docs/assets should be normal navigations
    if (url.pathname.endsWith('admin.html') || url.pathname.endsWith('reset.html') || url.pathname.startsWith('/docs/') || url.pathname.startsWith('/assets/')) {
      return;
    }
  }
  if (url.pathname.endsWith('/admin.html') || url.pathname.endsWith('/reset.html')) return;

  // Only intercept internal app routes (data-link or same-origin path links)
  const isInternal = a.hasAttribute('data-link') || href.startsWith('/');
  if (!isInternal) return;

  event.preventDefault();
  const next = url.pathname + url.search + url.hash;
  const now = location.pathname + location.search + location.hash;
  if (next === now) {
    if (url.hash) {
      const target = document.querySelector(url.hash);
      if (target) target.scrollIntoView({ behavior: 'smooth' });
    }
    return;
  }
  history.pushState({}, '', next);
  route();
}

function bindGlobalHandlers() {
  window.addEventListener('popstate', () => route());

  document.addEventListener('click', onDocumentClick);

  const menuBtn = document.getElementById('mobile-menu-btn');
  if (menuBtn) menuBtn.addEventListener('click', toggleMobileMenu);

  // Close mobile drawer on Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMobileMenu();
  });

  // Close drawer when resizing to desktop
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (window.innerWidth > 900) closeMobileMenu();
    }, 100);
  });

  // Global error reporting (only when configured & authenticated)
  window.addEventListener('error', (event) => {
    try {
      const state = getState();
      if (!state.configured || !state.user) return;
      logClientError({
        level: 'error',
        message: event?.message || 'Window error',
        stack: event?.error?.stack || '',
        url: location.href,
      });
    } catch { /* no-op */ }
  });

  window.addEventListener('unhandledrejection', (event) => {
    try {
      const state = getState();
      if (!state.configured || !state.user) return;
      const reason = event?.reason;
      logClientError({
        level: 'error',
        message: reason?.message || String(reason || 'Unhandled rejection'),
        stack: reason?.stack || '',
        url: location.href,
      });
    } catch { /* no-op */ }
  });
}

async function boot() {
  bindGlobalHandlers();

  // Initial shell
  renderBrand();
  renderNav();
  renderFooter();
  setupBanner();

  showProgress(true);
  try {
    await initApp({ withPublicData: true });
  } catch (err) {
    console.error('initApp failed', err);
  } finally {
    showProgress(false);
  }

  // Reflect loaded state
  renderBrand();
  renderNav();
  renderFooter();
  setupBanner();

  // Re-render shell on auth/settings changes
  subscribe(() => {
    renderBrand();
    renderNav();
    renderFooter();
    setupBanner();
  });

  // If the URL is /index.html, normalize to /
  if (currentPath() === '/index.html') {
    history.replaceState({}, '', '/' + location.search + location.hash);
  }

  await route();
}

boot();
