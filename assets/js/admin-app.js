/**
 * Mannart Administration Panel
 * Hash-routed, zero-build ES module. All data access goes through api.js
 * (Supabase RLS enforced) and is gated by a database-verified admin profile.
 */
import {
  login, logout, logClientError,
  adminGetStats, adminListContent, adminSaveContent, adminDeleteContent,
  adminListCategories, adminSaveCategory, adminDeleteCategory,
  adminListSections, adminSaveSection, adminDeleteSection,
  adminListNav, adminSaveNav, adminDeleteNav,
  adminListMedia, adminUploadMedia, adminSaveMediaMeta, adminDeleteMedia,
  adminListComments, adminUpdateComment, adminDeleteComment,
  adminListUsers, adminSetUserRole, adminSetUserActive,
  adminGetSettings, adminSaveSettings,
  adminListReports, adminUpdateReport,
  adminListSubmissions, adminUpdateSubmission,
  adminListLogs, adminListErrors, adminDeleteError,
  adminHealthCheck,
} from './api.js';
import { initApp, getState, subscribe, refreshAuth, applySettings, DEFAULT_SETTINGS } from './state.js';
import { CONFIG } from '../../config.js';
import { getSession, requireAdmin, isConfigured } from './supabase.js';
import {
  el, icon, toast, modal, confirmDialog, handleForm, renderInto,
  skeleton, emptyState, errorState, badge, avatar, formatError,
} from './ui.js';
import {
  safeUrl, slugify, formatDate, formatDateTime, formatRelative,
  formatBytes, formatNumber, truncate, debounce, validateEmail,
  copyToClipboard, downloadText, parseMarkdown,
} from './utils.js';

const $ = (id) => document.getElementById(id);
const PAGE_SIZE = 25;

const NAV_GROUPS = [
  {
    title: 'OVERVIEW',
    items: [
      { key: 'dashboard', hash: '#/dashboard', label: 'Dashboard', icon: 'chart' },
      { key: 'system', hash: '#/system', label: 'System Status', icon: 'activity' },
    ],
  },
  {
    title: 'CONTENT',
    items: [
      { key: 'content', hash: '#/content', label: 'Content', icon: 'book' },
      { key: 'categories', hash: '#/categories', label: 'Categories', icon: 'tag' },
      { key: 'sections', hash: '#/sections', label: 'Sections', icon: 'folder' },
      { key: 'nav', hash: '#/nav', label: 'Navigation', icon: 'grid' },
      { key: 'media', hash: '#/media', label: 'Media', icon: 'image' },
      { key: 'comments', hash: '#/comments', label: 'Comments', icon: 'comment' },
    ],
  },
  {
    title: 'PEOPLE',
    items: [
      { key: 'users', hash: '#/users', label: 'Users', icon: 'users' },
      { key: 'reports', hash: '#/reports', label: 'Reports', icon: 'flag' },
      { key: 'submissions', hash: '#/submissions', label: 'Submissions', icon: 'mail' },
    ],
  },
  {
    title: 'CONFIGURATION',
    items: [
      { key: 'settings', hash: '#/settings', label: 'Settings', icon: 'settings' },
      { key: 'logs', hash: '#/logs', label: 'Activity Logs', icon: 'log' },
      { key: 'errors', hash: '#/errors', label: 'Error Logs', icon: 'alert' },
    ],
  },
];

const BADGE_VARIANTS = {
  published: 'success', approved: 'success', resolved: 'success', responded: 'success',
  ok: 'success', active: 'success', admin: 'accent',
  draft: 'warning', pending: 'warning', open: 'warning', new: 'info',
  archived: 'muted', hidden: 'muted', dismissed: 'muted', read: 'info',
  reviewing: 'info', editor: 'info', info: 'info',
  spam: 'danger', error: 'danger', suspended: 'danger',
};

const filters = {
  content: { q: '', status: '', category: '', page: 1 },
  users: { q: '', role: '', page: 1 },
  comments: { status: '' },
  reports: { status: '' },
  submissions: { status: '' },
  logs: { q: '' },
  errors: { level: '' },
};

const contentCache = new Map();
let authSignature = '';
let autoOpenMediaUpload = false;

// ───────────────────────────── Shared UI helpers ─────────────────────────────

function btn(label, onclick, variant = 'ghost', iconName = null, size = 'sm') {
  const sizeClass = size && size !== 'md' ? ` btn--${size}` : '';
  return el('button', { type: 'button', class: `btn btn--${variant}${sizeClass}`, onclick },
    iconName ? icon(iconName, 15) : null, el('span', { text: label }));
}

function field(label, control, hint = '', { full = false } = {}) {
  return el('label', { class: `field${full ? ' full' : ''}` },
    el('span', { class: 'field__label', text: label }),
    control,
    hint ? el('span', { class: 'field__hint', text: hint }) : null);
}

function input(attrs = {}) { return el('input', { class: 'input', ...attrs }); }
function textarea(attrs = {}) { return el('textarea', { class: 'textarea', ...attrs }); }

function select(options, attrs = {}) {
  const { value, ...rest } = attrs;
  const node = el('select', { class: 'select', ...rest },
    ...options.map(([v, label]) => el('option', { value: v, text: label })));
  if (value !== undefined && value !== null) node.value = String(value);
  return node;
}

function checkbox(name, labelText, checked = false) {
  return el('label', { class: 'row' },
    el('input', { type: 'checkbox', name, checked: Boolean(checked) }),
    el('span', { text: labelText }));
}

function statusBadge(value) {
  const raw = String(value ?? '');
  return badge(raw.replace(/[_-]/g, ' '), BADGE_VARIANTS[raw] || 'muted');
}

function table(headers, rows) {
  return el('div', { class: 'table-wrap' },
    el('table', { class: 'data-table' },
      el('thead', null, el('tr', null, ...headers.map((h) => el('th', { text: h })))),
      el('tbody', null, ...rows)));
}

function panel(title, bodyNodes, actions = []) {
  return el('section', { class: 'admin-panel' },
    el('div', { class: 'admin-panel__head' },
      el('h3', { text: title }),
      actions.length ? el('div', { class: 'row' }, ...actions) : null),
    el('div', { class: 'admin-panel__body' },
      ...(Array.isArray(bodyNodes) ? bodyNodes : [bodyNodes])));
}

function kvList(entries) {
  return el('dl', { class: 'kv-list' }, ...entries.map(([key, value]) =>
    el('div', null, el('dt', { text: key }),
      el('dd', null, ...(Array.isArray(value) ? value : [value]).map((v) =>
        v instanceof Node ? v : document.createTextNode(String(v ?? '—')))))));
}

function viewHeader(title, subtitle = '', actions = []) {
  return el('div', { class: 'admin-toolbar' },
    el('div', { class: 'stack' },
      el('h2', { text: title }),
      subtitle ? el('p', { class: 'muted', text: subtitle }) : null),
    actions.length ? el('div', { class: 'row' }, ...actions) : null);
}

function pager(page, pageSize, total, onPage) {
  const pages = Math.ceil(Number(total) / pageSize);
  if (pages <= 1) return null;
  const start = Math.max(1, page - 2);
  const end = Math.min(pages, start + 4);
  const buttons = [];
  buttons.push(el('button', {
    type: 'button', class: page <= 1 ? 'is-disabled' : '',
    'aria-disabled': page <= 1 ? 'true' : null,
    onclick: () => { if (page > 1) onPage(page - 1); },
  }, 'Prev'));
  for (let i = start; i <= end; i += 1) {
    buttons.push(el('button', {
      type: 'button', class: i === page ? 'is-active' : null,
      'aria-current': i === page ? 'page' : null,
      onclick: () => onPage(i),
    }, String(i)));
  }
  buttons.push(el('button', {
    type: 'button', class: page >= pages ? 'is-disabled' : '',
    'aria-disabled': page >= pages ? 'true' : null,
    onclick: () => { if (page < pages) onPage(page + 1); },
  }, 'Next'));
  buttons.push(el('span', { class: 'muted', text: `Page ${page} of ${pages} · ${formatNumber(total)} total` }));
  return el('nav', { class: 'pagination', 'aria-label': 'Pagination' }, ...buttons);
}

function setAdminTitle(page = '') {
  document.title = page ? `${page} · Admin · Mannart` : 'Admin · Mannart';
}

function errorSummary(error, onRetry) {
  return errorState({ message: formatError(error), onRetry });
}

// ───────────────────────────── Security gate ────────────────────────────────

function authKeyOf(state) {
  return [state.configured, state.user?.id || '', state.isAdmin, state.profile?.is_active].join('|');
}

function installErrorLogging() {
  const report = (message, stack) => {
    if (!getState().user) return; // only logged-in users (never anonymous spam)
    logClientError({ level: 'error', message: String(message || 'Unhandled error'), stack: String(stack || ''), url: location.href });
  };
  window.addEventListener('error', (event) => {
    report(event.message || 'Unhandled error', event.error?.stack || `${event.filename || ''}:${event.lineno || 0}:${event.colno || 0}`);
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    report(formatError(reason), reason?.stack || '');
  });
}

async function guard() {
  const ctx = await requireAdmin();
  if (!ctx.isAdmin) {
    const error = new Error('Administrator access is required.');
    error.code = 'FORBIDDEN';
    throw error;
  }
  return ctx;
}

async function mutate(fn, success = '', { notifyError = true } = {}) {
  try {
    await guard();
    const result = await fn();
    if (success) toast(success, 'success');
    return result;
  } catch (error) {
    const message = formatError(error);
    if (notifyError) toast(message, 'error');
    if (error?.code === 'FORBIDDEN' || error?.code === 'AUTH_REQUIRED') {
      await refreshAuth();
      runGate();
    }
    throw error;
  }
}

function runGate() {
  const state = getState();
  const gate = $('admin-gate');
  const shell = $('admin-shell');
  const configured = state.configured && isConfigured();

  // Never render the shell until the database-verified admin check succeeds.
  shell.hidden = true;
  gate.hidden = false;

  if (!configured) { renderSetupGate(); return; }
  if (!state.user) { renderLoginGate(); return; }
  if (!state.isAdmin) { renderForbiddenGate(state); return; }

  gate.hidden = true;
  shell.hidden = false;
  renderRoute();
}

function renderSetupGate() {
  renderInto($('admin-gate'), el('div', { class: 'login-gate' },
    el('div', { class: 'card' },
      el('div', { class: 'row' }, icon('shield', 26), badge('Setup required', 'warning')),
      el('h1', { text: 'Supabase is not configured' }),
      el('p', { class: 'muted', text: 'Add your Supabase project URL and public anon key to config.js before using the admin console.' }),
      el('div', { class: 'stack' },
        el('p', { class: 'muted', text: '1. Create a Supabase project and run the SQL migrations in supabase/migrations/ in order.' }),
        el('p', { class: 'muted', text: '2. Set initial_admin_email in app_config and sign up with that email to become the first administrator.' }),
        el('p', { class: 'muted', text: '3. Open ' },
          el('code', { text: 'config.js' }),
          ' and replace YOUR_PROJECT_REF and YOUR_PUBLIC_ANON_KEY with your project values.'),
        el('p', { class: 'muted', text: '4. Reload this page and sign in with your administrator account.' })),
      el('div', { class: 'row' },
        el('a', { class: 'btn btn--primary', href: '/' }, icon('arrowLeft', 16), el('span', { text: 'Back to site' })),
        el('button', { class: 'btn btn--ghost', type: 'button', onclick: () => location.reload() }, icon('activity', 16), el('span', { text: 'Reload' }))))));
}

function renderLoginGate() {
  const errBox = el('div', { class: 'form-error' });
  const form = el('form', { class: 'form-grid' },
    field('Email', input({ type: 'email', name: 'email', autocomplete: 'username', required: true, placeholder: 'admin@example.com' }), '', { full: true }),
    field('Password', input({ type: 'password', name: 'password', autocomplete: 'current-password', required: true, placeholder: 'Your password' }), '', { full: true }),
    errBox,
    el('div', { class: 'full' },
      el('button', { class: 'btn btn--primary btn--block', type: 'submit' }, icon('shield', 17), el('span', { text: 'Sign in to Admin' }))));

  handleForm(form, async (data) => {
    if (!validateEmail(data.email)) throw new Error('Enter a valid email address.');
    if (!String(data.password || '')) throw new Error('Enter your password.');
    await login({ email: data.email, password: data.password });
    await refreshAuth();
    toast('Signed in successfully.', 'success');
    runGate();
  }, errBox);

  renderInto($('admin-gate'), el('div', { class: 'login-gate' },
    el('div', { class: 'card' },
      el('div', { class: 'row' }, icon('shield', 26), el('strong', { text: 'Mannart · Admin' })),
      el('h1', { text: 'Administrator sign in' }),
      el('p', { class: 'muted', text: 'Sign in with an account that has the admin role in your database profile.' }),
      form,
      el('div', { class: 'row', style: 'margin-top: 16px; justify-content: space-between;' },
        el('a', { class: 'muted', href: '/reset.html', text: 'Forgot password?' }),
        el('a', { href: '/', text: 'Back to site →' })))));
}

function renderForbiddenGate(state) {
  renderInto($('admin-gate'), el('div', { class: 'login-gate' },
    el('div', { class: 'card' },
      el('div', { class: 'row' }, icon('shield', 26), badge('403 · Forbidden', 'danger')),
      el('h1', { text: 'Administrator access required' }),
      el('p', { class: 'muted', text: 'Your account is signed in but does not have administrator privileges.' }),
      el('p', { text: state.user?.email || '' }),
      el('div', { class: 'row', style: 'margin-top: 20px;' },
        el('button', { class: 'btn btn--danger', type: 'button', onclick: signOut }, icon('logout', 16), el('span', { text: 'Sign out' })),
        el('a', { class: 'btn btn--ghost', href: '/' }, icon('arrowLeft', 16), el('span', { text: 'Back to site' }))))));
}

async function signOut() {
  try {
    await logout();
    await refreshAuth();
    toast('Signed out.', 'success');
    runGate();
  } catch (error) {
    toast(formatError(error), 'error');
  }
}

// ───────────────────────────── Shell & router ────────────────────────────────

function parseRoute() {
  const raw = (location.hash || '#/dashboard').replace(/^#\/?/, '');
  const [path = 'dashboard', arg = ''] = raw.split('/');
  return { path: path || 'dashboard', arg };
}

function pageTitle(route) {
  if (route.path === 'content' && route.arg === 'new') return 'New Content';
  if (route.path === 'content' && route.arg) return 'Edit Content';
  const match = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.key === route.path);
  return match?.label || 'Admin';
}

function navigate(hash) {
  if (location.hash === hash) renderRoute();
  else location.hash = hash;
}

function toggleSidebar(force) {
  const sidebar = $('admin-sidebar');
  const shell = $('admin-shell');
  const next = typeof force === 'boolean' ? force : sidebar.hidden;
  sidebar.hidden = !next;
  sidebar.classList.toggle('is-open', next);
  shell.classList.toggle('is-nav-open', next);
}

function renderSidebar(route) {
  const nav = el('nav', { class: 'admin-nav', 'aria-label': 'Administration' });
  for (const group of NAV_GROUPS) {
    nav.appendChild(el('div', { class: 'admin-nav__group' },
      el('div', { class: 'admin-nav__title', text: group.title }),
      ...group.items.map((item) => {
        const active = route.path === item.key;
        return el('a', {
          class: `admin-nav__link${active ? ' is-active' : ''}`,
          href: item.hash,
          'aria-current': active ? 'page' : null,
          onclick: (event) => {
            event.preventDefault();
            navigate(item.hash);
            if (window.innerWidth < 900) toggleSidebar(false);
          },
        }, icon(item.icon, 17), el('span', { text: item.label }));
      })));
  }

  renderInto($('admin-sidebar'),
    el('div', { class: 'row', style: 'justify-content: space-between;' },
      el('a', { class: 'brand', href: '/' }, icon('shield', 22), el('strong', { text: 'Mannart' }), badge('Admin', 'accent')),
      el('button', {
        class: 'icon-btn', type: 'button', 'aria-label': 'Collapse sidebar', title: 'Collapse sidebar',
        onclick: () => toggleSidebar(false),
      }, icon('close', 17))),
    nav,
    el('div', { class: 'stack', style: 'margin-top: auto;' },
      el('a', { class: 'admin-nav__link', href: '/' }, icon('external', 17), el('span', { text: 'View site' })),
      el('button', { class: 'admin-nav__link', type: 'button', onclick: signOut }, icon('logout', 17), el('span', { text: 'Sign out' }))));
}

function renderTopbar(route) {
  const state = getState();
  const email = state.user?.email || state.profile?.username || 'Administrator';
  renderInto($('admin-topbar'),
    el('div', { class: 'row' },
      el('button', {
        class: 'icon-btn', type: 'button', 'aria-label': 'Toggle navigation', title: 'Toggle navigation',
        onclick: () => toggleSidebar(),
      }, icon('menu', 18)),
      el('h1', { class: 'admin-topbar__title', text: pageTitle(route) })),
    el('div', { class: 'row' },
      btn('New content', () => navigate('#/content/new'), 'primary', 'plus'),
      el('button', {
        class: 'icon-btn', type: 'button', 'aria-label': 'Refresh view', title: 'Refresh view',
        onclick: () => renderRoute(),
      }, icon('activity', 18)),
      el('div', { class: 'row' },
        avatar(state.profile || { display_name: email }, 'sm'),
        el('span', { class: 'muted', text: email, style: 'font-size: 0.8125rem;' }))));
}

const VIEWS = {};

function renderRoute() {
  if (!getState().isAdmin) return;
  let route = parseRoute();
  if (!VIEWS[route.path]) {
    history.replaceState(null, '', '#/dashboard');
    route = parseRoute();
  }
  setAdminTitle(pageTitle(route));
  renderSidebar(route);
  renderTopbar(route);
  VIEWS[route.path](route);
}

function loadView({ title, subtitle = '', actions = [], hideHeader = false, skeletonCount = 5, skeletonVariant = 'list', fetcher, render, empty }) {
  const run = async () => {
    const body = el('div', { class: 'stack' }, skeleton(skeletonCount, skeletonVariant));
    renderInto($('admin-content'),
      hideHeader ? null : viewHeader(title, subtitle, actions),
      body);
    try {
      await guard();
      const data = await fetcher();
      const output = render(data);
      renderInto(body, output || emptyState(empty || { title: 'Nothing here yet', iconName: 'spark' }));
    } catch (error) {
      if (error?.code === 'FORBIDDEN' || error?.code === 'AUTH_REQUIRED') {
        toast(formatError(error), 'error');
        await refreshAuth();
        runGate();
        return;
      }
      renderInto(body, errorSummary(error, () => run()));
      toast(formatError(error), 'error');
    }
  };
  run();
}

// ───────────────────────────── Media picker ──────────────────────────────────

function openMediaPicker(onPick) {
  const grid = el('div', { class: 'media-grid' }, el('p', { class: 'muted', text: 'Loading media…' }));
  const instance = modal({ title: 'Choose from Media', content: grid, size: 'lg' });
  mutate(() => adminListMedia(), '', { notifyError: false })
    .then((items) => {
      const images = (items || []).filter((m) => String(m.mime_type || '').startsWith('image/'));
      if (!images.length) {
        renderInto(grid, emptyState({ title: 'No images available', description: 'Upload images in the Media section first.', iconName: 'image' }));
        return;
      }
      renderInto(grid, ...images.map((m) =>
        el('button', { class: 'media-card', type: 'button', onclick: () => { onPick(m.public_url); instance.close(); } },
          el('div', { class: 'media-card__thumb' }, el('img', { src: safeUrl(m.public_url), alt: m.alt_text || m.filename, loading: 'lazy' })),
          el('div', { class: 'media-card__meta' },
            el('strong', { text: truncate(m.filename, 40) }),
            el('span', { text: formatBytes(m.size_bytes) })))));
    })
    .catch((error) => {
      renderInto(grid, errorSummary(error, () => { instance.close(); openMediaPicker(onPick); }));
      toast(formatError(error), 'error');
    });
}

// ───────────────────────────── Dashboard ─────────────────────────────────────

VIEWS.dashboard = function viewDashboard() {
  loadView({
    title: 'Dashboard',
    subtitle: 'Content, community and system health at a glance.',
    actions: [
      btn('System status', () => navigate('#/system'), 'ghost', 'activity'),
      btn('New content', () => navigate('#/content/new'), 'primary', 'plus'),
    ],
    skeletonCount: 8,
    skeletonVariant: 'card',
    fetcher: async () => {
      const [stats, logs, errors] = await Promise.all([
        adminGetStats(), adminListLogs(8), adminListErrors(5),
      ]);
      return { stats: stats || {}, logs: logs || [], errors: errors || [] };
    },
    render: ({ stats, logs, errors }) => {
      const cards = [
        ['Total content', stats.content_total, 'book'],
        ['Published', stats.published, 'check'],
        ['Drafts', stats.drafts, 'edit'],
        ['Users', stats.users, 'users'],
        ['Open reports', stats.open_reports, 'flag'],
        ['New submissions', stats.new_submissions, 'mail'],
        ['Errors (24h)', stats.errors_24h, 'alert'],
        ['Total views', stats.total_views, 'eye'],
      ].map(([label, value, iconName]) => el('div', { class: 'stat-card' },
        el('div', { class: 'stat-card__label' }, icon(iconName, 14), el('span', { text: label })),
        el('div', { class: 'stat-card__value', text: formatNumber(value || 0) })));

      const dist = [
        ['Published', Number(stats.published) || 0, 'Published'],
        ['Draft', Number(stats.drafts) || 0, 'Draft'],
        ['Archived', Number(stats.archived) || 0, 'Archived'],
      ];
      const max = Math.max(1, ...dist.map(([, v]) => v));
      const chart = el('div', { class: 'chart', role: 'img', 'aria-label': 'Content status distribution' },
        ...dist.map(([label, value]) => el('div', {
          class: 'chart__bar',
          style: `--h: ${Math.max(3, Math.round((value / max) * 100))}%`,
          title: `${label}: ${formatNumber(value)}`,
        })));
      const legend = el('div', { class: 'row' },
        ...dist.map(([label, value]) => el('span', { class: 'chip', text: `${label}: ${formatNumber(value)}` })));

      const quick = el('div', { class: 'row' },
        btn('New content', () => navigate('#/content/new'), 'primary', 'plus', 'md'),
        btn('Upload media', () => { autoOpenMediaUpload = true; navigate('#/media'); }, 'secondary', 'upload', 'md'),
        btn('Settings', () => navigate('#/settings'), 'ghost', 'settings', 'md'),
        btn('System status', () => navigate('#/system'), 'ghost', 'activity', 'md'));

      const recentActivity = logs.length
        ? table(['Actor', 'Action', 'Entity', 'When'], logs.map((row) => el('tr', null,
          el('td', { text: row.actor_email || 'System' }),
          el('td', null, statusBadge(row.action)),
          el('td', { text: row.entity_type ? `${row.entity_type} ${truncate(row.entity_id || '', 12)}` : '—' }),
          el('td', { text: formatRelative(row.created_at) }))))
        : emptyState({ title: 'No activity yet', description: 'Admin actions will be audited here.', iconName: 'log' });

      const recentErrors = errors.length
        ? table(['Level', 'Message', 'When'], errors.map((row) => el('tr', null,
          el('td', null, statusBadge(row.level || 'error')),
          el('td', { text: truncate(row.message, 120) }),
          el('td', { text: formatRelative(row.created_at) }))))
        : emptyState({ title: 'No recent errors', description: 'Client errors are recorded here.', iconName: 'check' });

      return el('div', { class: 'stack' },
        el('div', { class: 'stat-grid' }, ...cards),
        panel('Content status distribution', [chart, legend]),
        panel('Quick actions', quick),
        el('div', { class: 'split-2' },
          panel('Recent activity', recentActivity, [btn('All logs', () => navigate('#/logs'), 'ghost', 'arrowRight')]),
          panel('Recent errors', recentErrors, [btn('All errors', () => navigate('#/errors'), 'ghost', 'arrowRight')])));
    },
  });
};

// ───────────────────────────── Content list ──────────────────────────────────

function viewContentList() {
  const f = filters.content;
  const search = debounce((value) => { f.q = value; f.page = 1; viewContentList(); }, 300);

  loadView({
    title: 'Content',
    subtitle: 'Create, publish and organize articles, pages and announcements.',
    actions: [btn('New content', () => navigate('#/content/new'), 'primary', 'plus')],
    skeletonCount: 6,
    fetcher: async () => {
      const [result, categories] = await Promise.all([
        adminListContent({ q: f.q.replace(/[,()%]/g, ' ').trim(), status: f.status, category: f.category, page: f.page, pageSize: PAGE_SIZE }),
        adminListCategories(),
      ]);
      return { result, categories };
    },
    render: ({ result, categories }) => {
      for (const item of result.items) contentCache.set(item.id, item);
      const toolbar = el('div', { class: 'admin-toolbar' },
        input({ type: 'search', placeholder: 'Search title or slug…', value: f.q, oninput: (e) => search(e.target.value) }),
        select([['', 'All statuses'], ['published', 'Published'], ['draft', 'Draft'], ['archived', 'Archived']], {
          value: f.status, 'aria-label': 'Filter by status',
          onchange: (e) => { f.status = e.target.value; f.page = 1; viewContentList(); },
        }),
        select([['', 'All categories'], ...categories.map((c) => [c.id, c.name])], {
          value: f.category, 'aria-label': 'Filter by category',
          onchange: (e) => { f.category = e.target.value; f.page = 1; viewContentList(); },
        }),
        (f.q || f.status || f.category)
          ? btn('Clear filters', () => { filters.content = { q: '', status: '', category: '', page: 1 }; viewContentList(); }, 'ghost', 'close')
          : null);

      if (!result.items.length) {
        return [toolbar, emptyState({
          title: 'No content found',
          description: 'Try another search or create a new item.',
          iconName: 'book',
          action: btn('New content', () => navigate('#/content/new'), 'primary', 'plus', 'md'),
        })];
      }

      const rows = result.items.map((item) => {
        const nextStatus = item.status === 'published' ? 'draft' : 'published';
        return el('tr', null,
          el('td', null,
            el('a', { href: `#/content/${item.id}`, onclick: (e) => { e.preventDefault(); navigate(`#/content/${item.id}`); } },
              el('strong', { text: truncate(item.title, 70) })),
            el('div', { class: 'dim', style: 'font-size: 0.75rem;', text: `${item.slug} · ${item.type}` })),
          el('td', null, statusBadge(item.status)),
          el('td', { text: item.categories?.name || '—' }),
          el('td', { text: item.profiles?.display_name || item.profiles?.username || '—' }),
          el('td', { text: formatNumber(item.view_count) }),
          el('td', { text: formatRelative(item.updated_at) }),
          el('td', null,
            el('div', { class: 'admin-table-actions' },
              btn('Edit', () => navigate(`#/content/${item.id}`), 'ghost', 'edit'),
              btn(nextStatus === 'published' ? 'Publish' : 'Unpublish', async () => {
                await mutate(() => adminSaveContent({ id: item.id, status: nextStatus }),
                  nextStatus === 'published' ? 'Content published.' : 'Content moved to drafts.');
                viewContentList();
              }, nextStatus === 'published' ? 'primary' : 'ghost'),
              btn('Duplicate', async () => {
                const copy = {
                  title: `${item.title} (Copy)`,
                  slug: slugify(`${item.slug}-copy`),
                  excerpt: item.excerpt || '', body: item.body || '',
                  cover_url: item.cover_url || '', type: item.type || 'article',
                  status: 'draft', visibility: item.visibility || 'public',
                  featured: false, allow_comments: item.allow_comments ?? true,
                  category_id: item.category_id || null,
                  tags: Array.isArray(item.tags) ? item.tags : [],
                  meta_title: item.meta_title || '', meta_description: item.meta_description || '',
                };
                await mutate(() => adminSaveContent(copy), 'Content duplicated.');
                viewContentList();
              }, 'ghost', 'copy'),
              btn('Delete', async () => {
                const ok = await confirmDialog({
                  title: 'Delete content?',
                  message: `Delete "${item.title}"? This also removes its comments and cannot be undone.`,
                  confirmLabel: 'Delete',
                });
                if (!ok) return;
                await mutate(() => adminDeleteContent(item.id), 'Content deleted.');
                contentCache.delete(item.id);
                viewContentList();
              }, 'danger', 'trash'))));
      });
      return [toolbar, table(['Title', 'Status', 'Category', 'Author', 'Views', 'Updated', 'Actions'], rows),
        pager(f.page, PAGE_SIZE, result.total, (page) => { f.page = page; viewContentList(); })];
    },
  });
}

// ───────────────────────────── Content editor ────────────────────────────────

async function loadContentById(id) {
  if (contentCache.has(id)) return contentCache.get(id);
  const { items } = await adminListContent({ page: 1, pageSize: 500 });
  for (const item of items) contentCache.set(item.id, item);
  return contentCache.get(id) || null;
}

VIEWS.content = function viewContent(route) {
  if (route.arg === 'new' || route.arg) viewContentEditor(route.arg === 'new' ? null : route.arg);
  else viewContentList();
};

function viewContentEditor(id) {
  const isNew = !id;
  loadView({
    title: isNew ? 'New content' : 'Edit content',
    subtitle: isNew ? 'Write and publish a new item.' : 'Update content, metadata and publishing state.',
    actions: [btn('Back to content', () => navigate('#/content'), 'ghost', 'arrowLeft')],
    skeletonCount: 4,
    fetcher: async () => (isNew
      ? { record: null, categories: await adminListCategories() }
      : { record: await loadContentById(id), categories: await adminListCategories() }),
    render: ({ record, categories }) => {
      if (!isNew && !record) {
        return errorState({ message: 'That content item could not be found.', onRetry: () => viewContentEditor(id) });
      }
      const r = record || {};
      const errBox = el('div', { class: 'form-error' });
      let slugTouched = Boolean(r.slug);

      const titleInput = input({ name: 'title', value: r.title || '', required: true, placeholder: 'A compelling title' });
      const slugInput = input({ name: 'slug', value: r.slug || '', required: true, placeholder: 'url-friendly-slug' });
      slugInput.addEventListener('input', () => { slugTouched = true; });
      titleInput.addEventListener('input', () => { if (!slugTouched) slugInput.value = slugify(titleInput.value); });

      const bodyInput = textarea({ name: 'body', rows: 14, placeholder: 'Write your content in Markdown…' }, r.body || '');
      const preview = el('div', { class: 'preview-pane', hidden: true });
      const syncPreview = debounce(() => {
        if (!preview.hidden) renderInto(preview, el('div', { class: 'markdown-body', html: parseMarkdown(bodyInput.value) }));
      }, 200);
      bodyInput.addEventListener('input', syncPreview);
      const previewBtn = btn('Preview', () => {
        preview.hidden = !preview.hidden;
        previewBtn.querySelector('span').textContent = preview.hidden ? 'Preview' : 'Hide preview';
        if (!preview.hidden) renderInto(preview, el('div', { class: 'markdown-body', html: parseMarkdown(bodyInput.value) }));
      }, 'ghost', 'eye');

      const coverInput = input({ name: 'cover_url', value: r.cover_url || '', placeholder: 'https://… or /path', style: 'flex: 1 1 220px;' });
      const coverControl = el('div', { class: 'row' }, coverInput,
        btn('Choose from Media', () => openMediaPicker((url) => { coverInput.value = url; }), 'ghost', 'image'));

      const form = el('form', { class: 'form-grid' },
        field('Title', titleInput, '', { full: true }),
        field('Slug', slugInput, 'Auto-generated from the title until you edit it.'),
        field('Category', select([['', 'No category'], ...categories.map((c) => [c.id, c.name])], { name: 'category', value: r.category_id || '' })),
        field('Excerpt', textarea({ name: 'excerpt', rows: 3, placeholder: 'Short summary…' }, r.excerpt || ''), '', { full: true }),
        field('Type', select([['article', 'Article'], ['page', 'Page'], ['listing', 'Listing'], ['announcement', 'Announcement']], { name: 'type', value: r.type || 'article' })),
        field('Status', select([['draft', 'Draft'], ['published', 'Published'], ['archived', 'Archived']], { name: 'status', value: r.status || 'draft' })),
        field('Visibility', select([['public', 'Public'], ['members', 'Members'], ['private', 'Private']], { name: 'visibility', value: r.visibility || 'public' })),
        field('Tags', input({ name: 'tags', value: Array.isArray(r.tags) ? r.tags.join(', ') : '', placeholder: 'design, notes, release' }), 'Comma-separated.'),
        field('Cover URL', coverControl, '', { full: true }),
        el('div', { class: 'full row', style: 'justify-content: space-between;' },
          el('span', { class: 'field__label', text: 'Body (Markdown)' }), previewBtn),
        field('Body', bodyInput, '', { full: true }),
        el('div', { class: 'full' }, preview),
        el('div', { class: 'full row' },
          checkbox('featured', 'Featured', Boolean(r.featured)),
          checkbox('allow_comments', 'Allow comments', r.allow_comments !== false)),
        field('Meta title', input({ name: 'meta_title', value: r.meta_title || '' })),
        field('Meta description', textarea({ name: 'meta_description', rows: 3 }, r.meta_description || ''), '', { full: true }),
        errBox,
        el('div', { class: 'full row' },
          el('button', { class: 'btn btn--primary', type: 'submit' }, icon('check', 16), el('span', { text: isNew ? 'Create content' : 'Save changes' })),
          btn('Cancel', () => navigate('#/content'), 'ghost')));

      handleForm(form, async (data) => {
        const title = String(data.title || '').trim();
        const slug = String(data.slug || '').trim();
        if (!title) throw new Error('Title is required.');
        if (!slug) throw new Error('Slug is required.');
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
          throw new Error('Slug may contain only lowercase letters, numbers and single hyphens.');
        }
        const payload = {
          ...(r.id ? { id: r.id } : {}),
          title, slug,
          excerpt: String(data.excerpt || '').trim(),
          body: String(data.body || ''),
          type: data.type, status: data.status, visibility: data.visibility,
          featured: Boolean(data.featured), allow_comments: Boolean(data.allow_comments),
          category_id: data.category || null,
          tags: String(data.tags || '').split(',').map((t) => t.trim()).filter(Boolean),
          cover_url: safeUrl(data.cover_url),
          meta_title: String(data.meta_title || '').trim(),
          meta_description: String(data.meta_description || '').trim(),
        };
        const saved = await mutate(() => adminSaveContent(payload), isNew ? 'Content created.' : 'Content saved.', { notifyError: false });
        if (saved?.id) contentCache.set(saved.id, saved);
        navigate('#/content');
      }, errBox);

      return el('div', { class: 'admin-panel' },
        el('div', { class: 'admin-panel__head' }, el('h3', { text: isNew ? 'Content details' : `Editing: ${r.title}` })),
        el('div', { class: 'admin-panel__body' }, form));
    },
  });
}

// ───────────────────────── Generic CRUD (Categories / Sections / Nav) ────────

function simpleCrudView(cfg) {
  const openForm = (record = null) => {
    const errBox = el('div', { class: 'form-error' });
    const fields = cfg.fields(record);
    const form = el('form', { class: 'form-grid' },
      ...fields,
      errBox,
      el('div', { class: 'full row' },
        el('button', { class: 'btn btn--primary', type: 'submit' }, icon('check', 16), el('span', { text: record ? 'Save changes' : `Add ${cfg.singular}` })),
        btn('Cancel', () => instance.close(), 'ghost')));
    const onSaved = () => { instance.close(); simpleCrudView(cfg); };
    handleForm(form, async (data) => {
      const payload = cfg.toRecord(data, record);
      await mutate(() => cfg.save(payload), record ? `${cfg.singular} updated.` : `${cfg.singular} created.`, { notifyError: false });
      onSaved();
    }, errBox);
    const instance = modal({ title: record ? `Edit ${cfg.singular}` : `New ${cfg.singular}`, content: form, size: 'md' });
  };

  loadView({
    title: cfg.title,
    subtitle: cfg.subtitle,
    actions: [btn(`New ${cfg.singular}`, () => openForm(null), 'primary', 'plus')],
    skeletonCount: 5,
    fetcher: cfg.fetcher,
    render: (items) => {
      if (!items?.length) {
        return emptyState({
          title: `No ${cfg.title.toLowerCase()} yet`,
          description: cfg.emptyDescription,
          iconName: cfg.iconName || 'spark',
          action: btn(`New ${cfg.singular}`, () => openForm(null), 'primary', 'plus', 'md'),
        });
      }
      const rows = items.map((item) => el('tr', null,
        ...cfg.cells(item),
        el('td', null, el('div', { class: 'admin-table-actions' },
          btn('Edit', () => openForm(item), 'ghost', 'edit'),
          btn('Delete', async () => {
            const ok = await confirmDialog({
              title: `Delete ${cfg.singular}?`,
              message: `Delete "${item.name || item.label || item.id}"? This cannot be undone.`,
              confirmLabel: 'Delete',
            });
            if (!ok) return;
            await mutate(() => cfg.remove(item.id), `${cfg.singular} deleted.`);
            simpleCrudView(cfg);
          }, 'danger', 'trash')))));
      return table(cfg.columns, rows);
    },
  });
}

function autoSlugFields(record, extraFields = []) {
  let touched = Boolean(record?.slug);
  const nameInput = input({ name: 'name', value: record?.name || '', required: true, placeholder: 'Display name' });
  const slugInput = input({ name: 'slug', value: record?.slug || '', required: true, placeholder: 'url-slug' });
  nameInput.addEventListener('input', () => { if (!touched) slugInput.value = slugify(nameInput.value); });
  slugInput.addEventListener('input', () => { touched = true; });
  return [field('Name', nameInput), field('Slug', slugInput, 'Lowercase letters, numbers and hyphens.'), ...extraFields];
}

VIEWS.categories = function viewCategories() {
  simpleCrudView({
    title: 'Categories', singular: 'category', iconName: 'tag',
    subtitle: 'Organize content into browsable categories.',
    emptyDescription: 'Create a category to group related content.',
    fetcher: adminListCategories,
    save: adminSaveCategory,
    remove: adminDeleteCategory,
    columns: ['Name', 'Slug', 'Description', 'Icon', 'Color', 'Order', 'Visible', 'Actions'],
    cells: (c) => [
      el('td', null, el('strong', { text: c.name })),
      el('td', { text: c.slug }),
      el('td', { text: truncate(c.description || '—', 60) }),
      el('td', { text: c.icon || '—' }),
      el('td', null, /^#[0-9a-fA-F]{6}$/.test(c.color || '')
        ? el('span', { class: 'status-dot', style: `background:${c.color};`, title: c.color })
        : el('span', { text: '—' })),
      el('td', { text: String(c.sort_order ?? 0) }),
      el('td', null, statusBadge(c.is_visible ? 'active' : 'hidden')),
    ],
    fields: (record) => autoSlugFields(record, [
      field('Description', textarea({ name: 'description', rows: 3 }, record?.description || ''), '', { full: true }),
      field('Icon', input({ name: 'icon', value: record?.icon || '', placeholder: 'e.g. spark or tag' })),
      field('Color', input({ type: 'color', name: 'color', value: /^#[0-9a-fA-F]{6}$/.test(record?.color || '') ? record.color : '#8b5cf6' })),
      field('Sort order', input({ type: 'number', name: 'sort_order', value: record?.sort_order ?? 0, min: -999, max: 9999 })),
      field('Visibility', checkbox('is_visible', 'Visible to visitors', record ? record.is_visible !== false : true)),
    ]),
    toRecord: (data, record) => ({
      ...(record?.id ? { id: record.id } : {}),
      name: String(data.name || '').trim(),
      slug: slugify(data.slug || data.name),
      description: String(data.description || '').trim(),
      icon: String(data.icon || '').trim(),
      color: /^#[0-9a-fA-F]{6}$/.test(String(data.color || '')) ? data.color : '',
      sort_order: Number(data.sort_order) || 0,
      is_visible: Boolean(data.is_visible),
    }),
  });
};

VIEWS.sections = function viewSections() {
  simpleCrudView({
    title: 'Sections', singular: 'section', iconName: 'folder',
    subtitle: 'Group categories and navigation items into sections.',
    emptyDescription: 'Create a section to structure your site navigation.',
    fetcher: adminListSections,
    save: adminSaveSection,
    remove: adminDeleteSection,
    columns: ['Name', 'Slug', 'Description', 'Order', 'Visible', 'Actions'],
    cells: (s) => [
      el('td', null, el('strong', { text: s.name })),
      el('td', { text: s.slug }),
      el('td', { text: truncate(s.description || '—', 70) }),
      el('td', { text: String(s.sort_order ?? 0) }),
      el('td', null, statusBadge(s.is_visible ? 'active' : 'hidden')),
    ],
    fields: (record) => autoSlugFields(record, [
      field('Description', textarea({ name: 'description', rows: 3 }, record?.description || ''), '', { full: true }),
      field('Sort order', input({ type: 'number', name: 'sort_order', value: record?.sort_order ?? 0, min: -999, max: 9999 })),
      field('Visibility', checkbox('is_visible', 'Visible to visitors', record ? record.is_visible !== false : true)),
    ]),
    toRecord: (data, record) => ({
      ...(record?.id ? { id: record.id } : {}),
      name: String(data.name || '').trim(),
      slug: slugify(data.slug || data.name),
      description: String(data.description || '').trim(),
      sort_order: Number(data.sort_order) || 0,
      is_visible: Boolean(data.is_visible),
    }),
  });
};

VIEWS.nav = function viewNav() {
  loadView({
    title: 'Navigation',
    subtitle: 'Manage header and footer navigation links.',
    hideHeader: true,
    skeletonCount: 5,
    fetcher: async () => {
      const [items, sections] = await Promise.all([adminListNav(), adminListSections()]);
      return { items, sections };
    },
    render: ({ items, sections }) => {
      const openForm = (record = null) => {
        const errBox = el('div', { class: 'form-error' });
        const form = el('form', { class: 'form-grid' },
          field('Label', input({ name: 'label', value: record?.label || '', required: true, placeholder: 'Explore' })),
          field('Href', input({ name: 'href', value: record?.href || '', required: true, placeholder: '/explore' })),
          field('Section', select([['', 'No section'], ...sections.map((s) => [s.id, s.name])], { name: 'section_id', value: record?.section_id || '' })),
          field('Target', select([['_self', 'Same tab (_self)'], ['_blank', 'New tab (_blank)']], { name: 'target', value: record?.target || '_self' })),
          field('Sort order', input({ type: 'number', name: 'sort_order', value: record?.sort_order ?? 0, min: -999, max: 9999 })),
          field('Visibility', checkbox('is_visible', 'Visible to visitors', record ? record.is_visible !== false : true)),
          errBox,
          el('div', { class: 'full row' },
            el('button', { class: 'btn btn--primary', type: 'submit' }, icon('check', 16), el('span', { text: record ? 'Save changes' : 'Add link' })),
            btn('Cancel', () => instance.close(), 'ghost')));
        handleForm(form, async (data) => {
          const href = safeUrl(data.href);
          if (!String(data.label || '').trim() || !href) {
            throw new Error('Label and a valid http(s) or relative href are required.');
          }
          const payload = {
            ...(record?.id ? { id: record.id } : {}),
            label: String(data.label || '').trim(),
            href,
            section_id: data.section_id || null,
            sort_order: Number(data.sort_order) || 0,
            is_visible: Boolean(data.is_visible),
            target: data.target === '_blank' ? '_blank' : '_self',
          };
          await mutate(() => adminSaveNav(payload), record ? 'Navigation link updated.' : 'Navigation link created.', { notifyError: false });
          instance.close();
          VIEWS.nav();
        }, errBox);
        const instance = modal({ title: record ? 'Edit navigation link' : 'New navigation link', content: form });
      };

      const actions = [btn('New link', () => openForm(null), 'primary', 'plus')];
      if (!items.length) {
        return [viewHeader('Navigation', 'Manage header and footer navigation links.', actions),
          emptyState({ title: 'No navigation links', description: 'Add links to help visitors explore your site.', iconName: 'grid', action: btn('New link', () => openForm(null), 'primary', 'plus', 'md') })];
      }
      const sectionNames = new Map(sections.map((s) => [s.id, s.name]));
      const rows = items.map((item) => el('tr', null,
        el('td', null, el('strong', { text: item.label })),
        el('td', { text: item.href }),
        el('td', { text: item.section_id ? sectionNames.get(item.section_id) || '—' : '—' }),
        el('td', { text: String(item.sort_order ?? 0) }),
        el('td', null, statusBadge(item.is_visible ? 'active' : 'hidden')),
        el('td', { text: item.target || '_self' }),
        el('td', null, el('div', { class: 'admin-table-actions' },
          btn('Edit', () => openForm(item), 'ghost', 'edit'),
          btn('Delete', async () => {
            const ok = await confirmDialog({ title: 'Delete link?', message: `Delete "${item.label}" from navigation?`, confirmLabel: 'Delete' });
            if (!ok) return;
            await mutate(() => adminDeleteNav(item.id), 'Navigation link deleted.');
            VIEWS.nav();
          }, 'danger', 'trash')))));
      return [viewHeader('Navigation', 'Manage header and footer navigation links.', actions),
        table(['Label', 'Href', 'Section', 'Order', 'Visible', 'Target', 'Actions'], rows)];
    },
  });
};

// ───────────────────────────── Media ─────────────────────────────────────────

VIEWS.media = function viewMedia() {
  loadView({
    title: 'Media',
    subtitle: 'Upload files to Supabase Storage and manage their metadata.',
    hideHeader: true,
    skeletonCount: 6,
    skeletonVariant: 'card',
    fetcher: adminListMedia,
    render: (items) => {
      const uploadHost = el('div', { class: 'stack' });
      const fileInput = el('input', {
        type: 'file', multiple: true, hidden: true,
        accept: 'image/jpeg,image/png,image/webp,image/gif,image/svg+xml,application/pdf',
        onchange: (e) => { uploadFiles([...e.target.files]); e.target.value = ''; },
        onclick: (e) => e.stopPropagation(),
      });
      const zone = el('div', {
        class: 'admin-panel',
        style: 'cursor: pointer; border-style: dashed;',
        onclick: () => fileInput.click(),
        ondragover: (e) => { e.preventDefault(); zone.classList.add('is-dragover'); },
        ondragleave: () => zone.classList.remove('is-dragover'),
        ondrop: (e) => { e.preventDefault(); zone.classList.remove('is-dragover'); uploadFiles([...e.dataTransfer.files]); },
      },
      el('div', { class: 'admin-panel__body', style: 'align-items: center; text-align: center;' },
        icon('upload', 28),
        el('strong', { text: 'Drag & drop files here, or click to browse' }),
        el('span', { class: 'muted', text: 'JPG, PNG, WebP, GIF, SVG or PDF · up to 10 MB per file' })));

      const uploadFiles = async (files) => {
        if (!files.length) return;
        const bar = el('div', { class: 'progress', style: '--progress: 0%' });
        const status = el('div', { class: 'stack' },
          el('span', { class: 'muted', text: `Uploading 0 / ${files.length}…` }), bar);
        renderInto(uploadHost, status);
        let ok = 0; let failed = 0;
        for (let i = 0; i < files.length; i += 1) {
          const file = files[i];
          const setPct = (p) => bar.style.setProperty('--progress', `${Math.round(((i + p / 100) / files.length) * 100)}%`);
          try {
            await mutate(() => adminUploadMedia(file, { onProgress: setPct }), '', { notifyError: false });
            ok += 1;
            toast(`${file.name} uploaded.`, 'success');
          } catch (error) {
            failed += 1;
            toast(`${file.name}: ${formatError(error)}`, 'error');
          }
          setPct(100);
          status.firstChild.textContent = `Uploading ${i + 1} / ${files.length}…`;
        }
        toast(`${ok} file${ok === 1 ? '' : 's'} uploaded${failed ? `, ${failed} failed` : ''}.`, failed ? 'info' : 'success');
        viewMedia();
      };

      if (autoOpenMediaUpload) {
        autoOpenMediaUpload = false;
        setTimeout(() => fileInput.click(), 0);
      }

      const editAlt = (record) => {
        const errBox = el('div', { class: 'form-error' });
        const altInput = textarea({ name: 'alt_text', rows: 3 }, record.alt_text || '');
        const form = el('form', { class: 'form-grid' },
          field('Alt text', altInput, 'Describes the image for accessibility and search.', { full: true }),
          errBox,
          el('div', { class: 'full row' },
            el('button', { class: 'btn btn--primary', type: 'submit' }, icon('check', 16), el('span', { text: 'Save alt text' })),
            btn('Cancel', () => instance.close(), 'ghost')));
        handleForm(form, async (data) => {
          await mutate(() => adminSaveMediaMeta(record.id, { alt_text: String(data.alt_text || '').trim() }), 'Alt text updated.', { notifyError: false });
          instance.close();
          viewMedia();
        }, errBox);
        const instance = modal({ title: 'Edit alt text', content: form });
      };

      const grid = items.length
        ? el('div', { class: 'media-grid' }, ...items.map((m) => {
          const isImage = String(m.mime_type || '').startsWith('image/');
          const url = safeUrl(m.public_url);
          return el('div', { class: 'media-card' },
            el('div', { class: 'media-card__thumb' },
              isImage && url
                ? el('img', { src: url, alt: m.alt_text || m.filename, loading: 'lazy' })
                : el('div', { class: 'empty-state__icon' }, icon('book', 26))),
            el('div', { class: 'media-card__meta' },
              el('strong', { text: truncate(m.filename, 42) }),
              el('span', { text: `${formatBytes(m.size_bytes)} · ${formatDate(m.created_at)}` }),
              el('span', { class: 'dim', text: truncate(m.alt_text || 'No alt text', 80) }),
              el('div', { class: 'row', style: 'margin-top: 6px;' },
                btn('Copy URL', async () => {
                  const ok = await copyToClipboard(m.public_url);
                  toast(ok ? 'Media URL copied.' : 'Could not copy URL.', ok ? 'success' : 'error');
                }, 'ghost', 'copy'),
                btn('Edit alt', () => editAlt(m), 'ghost', 'edit'),
                btn('Delete', async () => {
                  const ok = await confirmDialog({ title: 'Delete file?', message: `Permanently delete "${m.filename}" from storage?`, confirmLabel: 'Delete' });
                  if (!ok) return;
                  await mutate(() => adminDeleteMedia(m), 'File deleted.');
                  viewMedia();
                }, 'danger', 'trash'))));
        }))
        : emptyState({ title: 'No media uploaded', description: 'Drop files above or use the upload button.', iconName: 'image' });

      return [viewHeader('Media', 'Upload files to Supabase Storage and manage their metadata.',
        [btn('Upload files', () => fileInput.click(), 'primary', 'upload')]),
        uploadHost, fileInput, zone,
        el('div', { class: 'row', style: 'justify-content: space-between;' },
          el('strong', { text: `${formatNumber(items.length)} file${items.length === 1 ? '' : 's'}` }),
          btn('Refresh', () => viewMedia(), 'ghost', 'activity')),
        grid];
    },
  });
};

// ───────────────────────────── Comments ──────────────────────────────────────

VIEWS.comments = function viewComments() {
  const f = filters.comments;
  loadView({
    title: 'Comments',
    subtitle: 'Moderate community discussion.',
    actions: [btn('Refresh', () => viewComments(), 'ghost', 'activity')],
    skeletonCount: 5,
    fetcher: () => adminListComments(f.status),
    render: (items) => {
      const toolbar = el('div', { class: 'admin-toolbar' },
        select([['', 'All statuses'], ['pending', 'Pending'], ['approved', 'Approved'], ['hidden', 'Hidden'], ['spam', 'Spam']], {
          value: f.status, 'aria-label': 'Filter comments by status',
          onchange: (e) => { f.status = e.target.value; viewComments(); },
        }));
      if (!items?.length) return [toolbar, emptyState({ title: 'No comments found', iconName: 'comment' })];
      const rows = items.map((c) => el('tr', null,
        el('td', null, c.content
          ? el('a', { href: `#/content/${c.content.id}`, onclick: (e) => { e.preventDefault(); navigate(`#/content/${c.content.id}`); } }, el('strong', { text: truncate(c.content.title || 'Content', 55) }))
          : '—'),
        el('td', { text: c.profiles?.display_name || c.profiles?.username || 'Anonymous' }),
        el('td', { text: truncate(c.body, 130) }),
        el('td', null, select([['pending', 'Pending'], ['approved', 'Approved'], ['hidden', 'Hidden'], ['spam', 'Spam']], {
          value: c.status, 'aria-label': 'Comment status',
          onchange: async (e) => {
            const next = e.target.value;
            try {
              await mutate(() => adminUpdateComment(c.id, { status: next }), 'Comment status updated.');
              viewComments();
            } catch { e.target.value = c.status; }
          },
        })),
        el('td', { text: formatDateTime(c.created_at) }),
        el('td', null, el('div', { class: 'admin-table-actions' },
          btn('Delete', async () => {
            const ok = await confirmDialog({ title: 'Delete comment?', message: 'This permanently removes the comment.', confirmLabel: 'Delete' });
            if (!ok) return;
            await mutate(() => adminDeleteComment(c.id), 'Comment deleted.');
            viewComments();
          }, 'danger', 'trash')))));
      return [toolbar, table(['Content', 'Author', 'Body', 'Status', 'Created', 'Actions'], rows)];
    },
  });
};

// ───────────────────────────── Users ─────────────────────────────────────────

VIEWS.users = function viewUsers() {
  const f = filters.users;
  const search = debounce((value) => { f.q = value; f.page = 1; viewUsers(); }, 300);
  loadView({
    title: 'Users',
    subtitle: 'Manage member roles and account status.',
    actions: [btn('Refresh', () => viewUsers(), 'ghost', 'activity')],
    skeletonCount: 6,
    fetcher: () => adminListUsers({ q: f.q.replace(/[,()%]/g, ' ').trim(), role: f.role, page: f.page, pageSize: PAGE_SIZE }),
    render: ({ items, total }) => {
      const toolbar = el('div', { class: 'admin-toolbar' },
        input({ type: 'search', placeholder: 'Search name or username…', value: f.q, oninput: (e) => search(e.target.value) }),
        select([['', 'All roles'], ['admin', 'Admin'], ['editor', 'Editor'], ['member', 'Member']], {
          value: f.role, 'aria-label': 'Filter by role',
          onchange: (e) => { f.role = e.target.value; f.page = 1; viewUsers(); },
        }));
      if (!items.length) return [toolbar, emptyState({ title: 'No users found', iconName: 'users' })];
      const rows = items.map((u) => el('tr', null,
        el('td', null, el('div', { class: 'row' },
          avatar(u, 'sm'),
          el('div', { class: 'stack' },
            el('strong', { text: u.display_name || u.username || 'Unnamed' }),
            el('span', { class: 'dim', text: `@${u.username || 'unknown'}` })))),
        el('td', null, select([['member', 'Member'], ['editor', 'Editor'], ['admin', 'Admin']], {
          value: u.role, 'aria-label': `Role for ${u.username}`,
          onchange: async (e) => {
            const next = e.target.value;
            try {
              await mutate(() => adminSetUserRole(u.id, next), 'User role updated.');
              viewUsers();
            } catch { e.target.value = u.role; }
          },
        })),
        el('td', null, statusBadge(u.is_active ? 'active' : 'suspended')),
        el('td', { text: u.last_seen_at ? formatRelative(u.last_seen_at) : 'Never' }),
        el('td', { text: formatDate(u.created_at) }),
        el('td', null, el('div', { class: 'admin-table-actions' },
          btn(u.is_active ? 'Suspend' : 'Activate', async () => {
            const ok = u.is_active
              ? await confirmDialog({ title: 'Suspend user?', message: `Suspend @${u.username || u.id}? They will lose access until reactivated.`, confirmLabel: 'Suspend' })
              : true;
            if (!ok) return;
            await mutate(() => adminSetUserActive(u.id, !u.is_active), u.is_active ? 'User suspended.' : 'User activated.');
            viewUsers();
          }, u.is_active ? 'danger' : 'primary')))));
      return [toolbar, table(['User', 'Role', 'Status', 'Last seen', 'Created', 'Actions'], rows),
        pager(f.page, PAGE_SIZE, total, (page) => { f.page = page; viewUsers(); })];
    },
  });
};

// ───────────────────────────── Reports & submissions ─────────────────────────

function publicContentLink(content) {
  if (!content?.slug) return null;
  const path = content.type === 'page' ? `/page/${content.slug}` : `/p/${content.slug}`;
  return safeUrl(path);
}

VIEWS.reports = function viewReports() {
  const f = filters.reports;
  loadView({
    title: 'Reports',
    subtitle: 'Review and resolve content reports from the community.',
    actions: [btn('Refresh', () => viewReports(), 'ghost', 'activity')],
    skeletonCount: 5,
    fetcher: () => adminListReports(f.status),
    render: (items) => {
      const toolbar = el('div', { class: 'admin-toolbar' },
        select([['', 'All statuses'], ['open', 'Open'], ['reviewing', 'Reviewing'], ['resolved', 'Resolved'], ['dismissed', 'Dismissed']], {
          value: f.status, 'aria-label': 'Filter reports by status',
          onchange: (e) => { f.status = e.target.value; viewReports(); },
        }));
      if (!items?.length) return [toolbar, emptyState({ title: 'No reports found', iconName: 'flag' })];

      const openDetail = (r) => {
        const errBox = el('div', { class: 'form-error' });
        const statusSelect = select([['open', 'Open'], ['reviewing', 'Reviewing'], ['resolved', 'Resolved'], ['dismissed', 'Dismissed']], { name: 'status', value: r.status || 'open' });
        const noteInput = textarea({ name: 'resolution_note', rows: 4, placeholder: 'Internal resolution note…' }, r.resolution_note || '');
        const contentUrl = publicContentLink(r.content);
        const form = el('form', { class: 'form-grid' },
          kvList([
            ['Reason', r.reason || '—'],
            ['Reporter', r.profiles?.display_name || r.profiles?.username || 'Anonymous'],
            ['Reported content', r.content?.title || 'Removed / unavailable'],
            ['Created', formatDateTime(r.created_at)],
          ]),
          r.details ? el('div', { class: 'full' }, el('span', { class: 'field__label', text: 'Details' }), el('p', { class: 'muted', text: r.details })) : null,
          contentUrl ? el('div', { class: 'full row' },
            el('a', { class: 'btn btn--ghost btn--sm', href: contentUrl, target: '_blank', rel: 'noopener noreferrer' }, icon('external', 14), el('span', { text: 'View reported content' })),
            btn('Edit content', () => { instance.close(); navigate(`#/content/${r.content.id}`); }, 'ghost', 'edit')) : null,
          field('Status', statusSelect),
          field('Resolution note', noteInput, '', { full: true }),
          errBox,
          el('div', { class: 'full row' },
            el('button', { class: 'btn btn--primary', type: 'submit' }, icon('check', 15), el('span', { text: 'Save report' })),
            btn('Cancel', () => instance.close(), 'ghost')));
        handleForm(form, async (data) => {
          await mutate(() => adminUpdateReport(r.id, { status: data.status, resolution_note: String(data.resolution_note || '').trim() }), 'Report updated.', { notifyError: false });
          instance.close();
          viewReports();
        }, errBox);
        const instance = modal({ title: 'Report details', content: form, size: 'lg' });
      };

      const rows = items.map((r) => el('tr', null,
        el('td', null, el('strong', { text: r.reason })),
        el('td', null, r.content
          ? el('a', { href: `#/content/${r.content.id}`, onclick: (e) => { e.preventDefault(); navigate(`#/content/${r.content.id}`); } }, el('span', { text: truncate(r.content.title, 50) }))
          : '—'),
        el('td', { text: r.profiles?.display_name || r.profiles?.username || 'Anonymous' }),
        el('td', null, statusBadge(r.status)),
        el('td', { text: formatRelative(r.created_at) }),
        el('td', null, el('div', { class: 'admin-table-actions' }, btn('Review', () => openDetail(r), 'ghost', 'eye')))));
      return [toolbar, table(['Reason', 'Content', 'Reporter', 'Status', 'Created', 'Actions'], rows)];
    },
  });
};

VIEWS.submissions = function viewSubmissions() {
  const f = filters.submissions;
  loadView({
    title: 'Submissions',
    subtitle: 'Read contact forms, guest post pitches and feedback.',
    actions: [btn('Refresh', () => viewSubmissions(), 'ghost', 'activity')],
    skeletonCount: 5,
    fetcher: () => adminListSubmissions(f.status),
    render: (items) => {
      const toolbar = el('div', { class: 'admin-toolbar' },
        select([['', 'All statuses'], ['new', 'New'], ['read', 'Read'], ['responded', 'Responded'], ['archived', 'Archived']], {
          value: f.status, 'aria-label': 'Filter submissions by status',
          onchange: (e) => { f.status = e.target.value; viewSubmissions(); },
        }));
      if (!items?.length) return [toolbar, emptyState({ title: 'No submissions found', iconName: 'mail' })];

      const openDetail = (s) => {
        const errBox = el('div', { class: 'form-error' });
        const statusSelect = select([['new', 'New'], ['read', 'Read'], ['responded', 'Responded'], ['archived', 'Archived']], { name: 'status', value: s.status || 'new' });
        const noteInput = textarea({ name: 'admin_note', rows: 4, placeholder: 'Private admin note…' }, s.admin_note || '');
        const form = el('form', { class: 'form-grid' },
          kvList([
            ['Name', s.name || '—'],
            ['Email', s.email ? el('a', { href: safeUrl(`mailto:${s.email}`) || '#', text: s.email }) : '—'],
            ['Type', s.type || 'contact'],
            ['Subject', s.subject || '—'],
            ['Received', formatDateTime(s.created_at)],
          ]),
          el('div', { class: 'full' }, el('span', { class: 'field__label', text: 'Message' }),
            el('p', { class: 'muted', style: 'white-space: pre-wrap;', text: s.message })),
          field('Status', statusSelect),
          field('Admin note', noteInput, '', { full: true }),
          errBox,
          el('div', { class: 'full row' },
            el('button', { class: 'btn btn--primary', type: 'submit' }, icon('check', 15), el('span', { text: 'Save submission' })),
            btn('Cancel', () => instance.close(), 'ghost')));
        handleForm(form, async (data) => {
          await mutate(() => adminUpdateSubmission(s.id, { status: data.status, admin_note: String(data.admin_note || '').trim() }), 'Submission updated.', { notifyError: false });
          instance.close();
          viewSubmissions();
        }, errBox);
        const instance = modal({ title: s.subject || 'Submission details', content: form, size: 'lg' });
      };

      const rows = items.map((s) => el('tr', null,
        el('td', null, el('div', { class: 'stack' }, el('strong', { text: s.name || 'Anonymous' }), el('span', { class: 'dim', text: s.email || '' }))),
        el('td', null, el('div', { class: 'stack' }, el('span', { text: s.subject || '(No subject)' }), el('span', { class: 'dim', text: s.type }))),
        el('td', { text: truncate(s.message, 100) }),
        el('td', null, statusBadge(s.status)),
        el('td', { text: formatRelative(s.created_at) }),
        el('td', null, el('div', { class: 'admin-table-actions' }, btn('Open', () => openDetail(s), 'ghost', 'eye')))));
      return [toolbar, table(['From', 'Subject', 'Message', 'Status', 'Received', 'Actions'], rows)];
    },
  });
};

// ───────────────────────────── Settings ──────────────────────────────────────

VIEWS.settings = function viewSettings() {
  loadView({
    title: 'Settings',
    subtitle: 'Site identity, appearance, features and SEO defaults.',
    actions: [btn('Refresh', () => viewSettings(), 'ghost', 'activity')],
    skeletonCount: 4,
    fetcher: async () => {
      const rows = await adminGetSettings();
      return Object.fromEntries(rows.map((r) => [r.key, r.value]));
    },
    render: (saved) => {
      const s = { ...DEFAULT_SETTINGS, ...saved };
      const errBox = el('div', { class: 'form-error' });
      const logoInput = input({ name: 'logo_url', value: s.logo_url || '', placeholder: 'https://…', style: 'flex: 1 1 220px;' });
      const ogInput = input({ name: 'og_image', value: s.og_image || '', placeholder: 'https://…', style: 'flex: 1 1 220px;' });

      const form = el('form', { class: 'form-grid' },
        field('Site name', input({ name: 'site_name', value: s.site_name || '', required: true })),
        field('Tagline', input({ name: 'tagline', value: s.tagline || '' })),
        field('Description', textarea({ name: 'description', rows: 3 }, s.description || ''), 'Used for meta descriptions.', { full: true }),
        field('Hero title', input({ name: 'hero_title', value: s.hero_title || '' }), '', { full: true }),
        field('Hero body', textarea({ name: 'hero_body', rows: 3 }, s.hero_body || ''), '', { full: true }),
        field('Accent color', input({ type: 'color', name: 'accent_color', value: /^#[0-9a-fA-F]{6}$/.test(s.accent_color || '') ? s.accent_color : '#8b5cf6' })),
        field('Contact email', input({ type: 'email', name: 'contact_email', value: s.contact_email || '' })),
        field('Logo URL', el('div', { class: 'row' }, logoInput,
          btn('Choose from Media', () => openMediaPicker((url) => { logoInput.value = url; }), 'ghost', 'image')), '', { full: true }),
        field('Open Graph image', el('div', { class: 'row' }, ogInput,
          btn('Choose from Media', () => openMediaPicker((url) => { ogInput.value = url; }), 'ghost', 'image')), 'Shown when links are shared.', { full: true }),
        field('Footer text', textarea({ name: 'footer_text', rows: 3 }, s.footer_text || ''), '', { full: true }),
        field('Social links (JSON)', textarea({ name: 'social_links', rows: 5, placeholder: '{"github": "https://github.com/…"}' },
          typeof s.social_links === 'string' ? s.social_links : JSON.stringify(s.social_links || {}, null, 2)),
          'Must be a valid JSON object mapping labels to URLs.', { full: true }),
        el('div', { class: 'full row' },
          checkbox('allow_registration', 'Allow registration', s.allow_registration !== false),
          checkbox('comments_enabled', 'Enable comments', s.comments_enabled !== false),
          checkbox('maintenance_mode', 'Maintenance mode', Boolean(s.maintenance_mode))),
        field('Items per page', input({ type: 'number', name: 'items_per_page', value: s.items_per_page ?? 12, min: 1, max: 48, required: true }), 'Between 1 and 48.'),
        errBox,
        el('div', { class: 'full row' },
          el('button', { class: 'btn btn--primary', type: 'submit' }, icon('check', 16), el('span', { text: 'Save settings' })),
          btn('Cancel', () => viewSettings(), 'ghost')));

      handleForm(form, async (data) => {
        let socialLinks;
        try {
          socialLinks = JSON.parse(String(data.social_links || '{}'));
          if (!socialLinks || typeof socialLinks !== 'object' || Array.isArray(socialLinks)) {
            throw new Error('Object expected');
          }
        } catch {
          throw new Error('Social links must be a valid JSON object, e.g. {"github": "https://github.com/…"}.');
        }
        const perPage = Number(data.items_per_page);
        if (!Number.isInteger(perPage) || perPage < 1 || perPage > 48) {
          throw new Error('Items per page must be a whole number between 1 and 48.');
        }
        const patch = {
          site_name: String(data.site_name || '').trim() || DEFAULT_SETTINGS.site_name,
          tagline: String(data.tagline || '').trim(),
          description: String(data.description || '').trim(),
          hero_title: String(data.hero_title || '').trim(),
          hero_body: String(data.hero_body || '').trim(),
          accent_color: /^#[0-9a-fA-F]{6}$/.test(String(data.accent_color || '')) ? data.accent_color : DEFAULT_SETTINGS.accent_color,
          logo_url: safeUrl(data.logo_url),
          og_image: safeUrl(data.og_image),
          contact_email: String(data.contact_email || '').trim(),
          footer_text: String(data.footer_text || '').trim(),
          social_links: socialLinks,
          allow_registration: Boolean(data.allow_registration),
          comments_enabled: Boolean(data.comments_enabled),
          maintenance_mode: Boolean(data.maintenance_mode),
          items_per_page: perPage,
        };
        await mutate(() => adminSaveSettings(patch), 'Settings saved. Live site updated.', { notifyError: false });
        applySettings(patch);
        setAdminTitle('Settings');
        viewSettings();
      }, errBox);

      return el('div', { class: 'admin-panel' },
        el('div', { class: 'admin-panel__head' }, el('h3', { text: 'All settings' })),
        el('div', { class: 'admin-panel__body' }, form));
    },
  });
};

// ───────────────────────────── Activity & error logs ─────────────────────────

VIEWS.logs = function viewLogs() {
  const f = filters.logs;
  const search = debounce((value) => { f.q = value; viewLogs(); }, 250);
  loadView({
    title: 'Activity Logs',
    subtitle: 'Append-only audit trail of administrative and content changes.',
    actions: [btn('Refresh', () => viewLogs(), 'ghost', 'activity')],
    skeletonCount: 6,
    fetcher: () => adminListLogs(100),
    render: (items) => {
      const q = f.q.trim().toLowerCase();
      const rowsList = q
        ? items.filter((r) => [r.actor_email, r.action, r.entity_type, r.entity_id]
          .some((v) => String(v || '').toLowerCase().includes(q)))
        : items;
      const toolbar = el('div', { class: 'admin-toolbar' },
        input({ type: 'search', placeholder: 'Filter by actor, action or entity…', value: f.q, oninput: (e) => search(e.target.value) }));
      if (!rowsList.length) return [toolbar, emptyState({ title: 'No activity logs', iconName: 'log' })];
      const rows = rowsList.map((r) => el('tr', null,
        el('td', { text: r.actor_email || (r.actor_id ? truncate(r.actor_id, 12) : 'System') }),
        el('td', null, statusBadge(r.action)),
        el('td', { text: r.entity_type ? `${r.entity_type}${r.entity_id ? ` · ${truncate(r.entity_id, 12)}` : ''}` : '—' }),
        el('td', null, el('code', { text: truncate(JSON.stringify(r.detail ?? {}), 140) })),
        el('td', { text: formatDateTime(r.created_at) })));
      return [toolbar, table(['Actor', 'Action', 'Entity', 'Detail', 'Timestamp'], rows)];
    },
  });
};

VIEWS.errors = function viewErrors() {
  const f = filters.errors;
  loadView({
    title: 'Error Logs',
    subtitle: 'Client-side errors reported by signed-in sessions.',
    actions: [btn('Refresh', () => viewErrors(), 'ghost', 'activity')],
    skeletonCount: 6,
    fetcher: () => adminListErrors(100),
    render: (items) => {
      const list = f.level ? items.filter((r) => (r.level || 'error') === f.level) : items;
      const toolbar = el('div', { class: 'admin-toolbar' },
        select([['', 'All levels'], ['error', 'Error'], ['warn', 'Warning'], ['info', 'Info']], {
          value: f.level, 'aria-label': 'Filter by level',
          onchange: (e) => { f.level = e.target.value; viewErrors(); },
        }));
      if (!list.length) return [toolbar, emptyState({ title: 'No error logs', iconName: 'check' })];
      const showStack = (r) => modal({
        title: 'Error details',
        size: 'lg',
        content: el('div', { class: 'stack' },
          kvList([['Level', r.level || 'error'], ['URL', r.url || '—'], ['Timestamp', formatDateTime(r.created_at)]]),
          el('p', { text: r.message || '' }),
          el('pre', { class: 'code-block', text: r.stack || 'No stack trace available.' })),
      });
      const rows = list.map((r) => el('tr', null,
        el('td', null, statusBadge(r.level || 'error')),
        el('td', { text: truncate(r.message, 120) }),
        el('td', { text: truncate(r.url || '—', 60) }),
        el('td', { text: r.stack ? truncate(r.stack, 80) : '—' }),
        el('td', { text: formatDateTime(r.created_at) }),
        el('td', null, el('div', { class: 'admin-table-actions' },
          btn('Details', () => showStack(r), 'ghost', 'eye'),
          btn('Delete', async () => {
            const ok = await confirmDialog({ title: 'Delete error log?', message: 'Remove this error entry permanently?', confirmLabel: 'Delete' });
            if (!ok) return;
            await mutate(() => adminDeleteError(r.id), 'Error log deleted.');
            viewErrors();
          }, 'danger', 'trash')))));
      return [toolbar, table(['Level', 'Message', 'URL', 'Stack', 'Timestamp', 'Actions'], rows)];
    },
  });
};

// ───────────────────────────── System status ─────────────────────────────────

function supabaseDashboardUrl() {
  try {
    const host = new URL(CONFIG.SUPABASE_URL).hostname;
    const ref = host.split('.')[0];
    return ref && ref !== 'YOUR_PROJECT_REF'
      ? `https://supabase.com/dashboard/project/${encodeURIComponent(ref)}`
      : '';
  } catch { return ''; }
}

VIEWS.system = function viewSystem() {
  loadView({
    title: 'System Status',
    subtitle: 'Live database and storage health, counts and diagnostics.',
    actions: [btn('Refresh', () => viewSystem(), 'ghost', 'activity')],
    skeletonCount: 4,
    fetcher: async () => Promise.all([adminHealthCheck(), adminGetStats()]),
    render: ([health, rawStats]) => {
      const stats = rawStats || {};
      const dbOk = health.database === 'ok';
      const storageOk = health.storage === 'ok';
      const withDot = (ok, detail) => [
        el('span', { class: `status-dot ${ok ? 'status-dot--ok' : 'status-dot--error'}` }),
        el('span', { text: detail }),
      ];

      const diagnostics = {
        generatedAt: new Date().toISOString(),
        origin: health.origin,
        database: health.database,
        databaseLatencyMs: health.databaseLatencyMs,
        storage: health.storage,
        buckets: health.buckets,
        stats,
      };
      const dashboardUrl = supabaseDashboardUrl();

      return el('div', { class: 'stack' },
        panel('Service health', [
          kvList([
            ['Database', withDot(dbOk, `${health.databaseMessage || 'Connected'} · ${health.databaseLatencyMs} ms`)],
            ['Storage', withDot(storageOk, storageOk
              ? `OK · buckets: ${health.buckets.join(', ') || 'none'}`
              : 'Storage bucket check failed')],
            ['Checked at', true, formatDateTime(health.checkedAt)],
            ['Origin', true, health.origin],
          ]),
          el('div', { class: 'row' },
            btn('Export diagnostics', () => {
              downloadText('noir-diagnostics.json', JSON.stringify(diagnostics, null, 2), 'application/json');
              toast('Diagnostics exported (no secrets included).', 'success');
            }, 'primary', 'download', 'md'),
            dashboardUrl ? el('a', {
              class: 'btn btn--ghost', href: dashboardUrl, target: '_blank', rel: 'noopener noreferrer',
            }, icon('external', 15), el('span', { text: 'Supabase Dashboard' })) : null),
        ]),
        panel('Counts', el('div', { class: 'stat-grid' },
          ...[
            ['Content', stats.content_total],
            ['Published', stats.published],
            ['Users', stats.users],
            ['Media files', stats.media_files],
            ['Storage used', formatBytes(stats.storage_bytes)],
            ['Errors (24h)', stats.errors_24h],
          ].map(([label, value]) => el('div', { class: 'stat-card' },
            el('div', { class: 'stat-card__label', text: label }),
            el('div', { class: 'stat-card__value', text: typeof value === 'number' ? formatNumber(value) : value }))))),
        panel('Troubleshooting notes', el('div', { class: 'stack' },
          el('p', { class: 'muted', text: '• Confirm config.js contains the real Supabase URL and anon key, then reload.' }),
          el('p', { class: 'muted', text: '• Run all SQL migrations in supabase/migrations/ in order, plus setup_admin.sql and RLS policies.' }),
          el('p', { class: 'muted', text: '• Verify storage buckets "media" and "avatars" exist and are public.' }),
          el('p', { class: 'muted', text: '• Check that your profile has role = admin and is_active = true in public.profiles.' }),
          el('p', { class: 'muted', text: '• If writes fail with permission errors, inspect the RLS policies and browser console.' }),
          el('p', { class: 'muted', text: '• Diagnostics exports contain only public counters and health checks — never API keys or tokens.' }))));
    },
  });
};

// ───────────────────────────── Boot ──────────────────────────────────────────

async function boot() {
  installErrorLogging();
  await initApp({ withPublicData: false });
  const session = await getSession();
  if (!session && getState().user) await refreshAuth();
  await refreshAuth();
  authSignature = authKeyOf(getState());

  subscribe((state) => {
    const next = authKeyOf(state);
    if (next !== authSignature) {
      authSignature = next;
      runGate();
    }
  });
  window.addEventListener('hashchange', () => { if (getState().isAdmin) renderRoute(); });

  if (!location.hash) history.replaceState(null, '', '#/dashboard');
  runGate();
}

boot().catch((error) => {
  console.error('Admin boot failed', error);
  renderInto($('admin-gate'), el('div', { class: 'login-gate' },
    el('div', { class: 'card' },
      errorSummary(error, () => location.reload()))));
});
