import * as api from '../assets/js/api.js';
import { __setClientForTests, requireAdmin, getAuthProfile } from '../assets/js/supabase.js';
import { describe, test, assert, assertEqual, assertThrows } from './runner.js';

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const MEMBER_ID = '22222222-2222-4222-8222-222222222222';
const CAT_ID = '33333333-3333-4333-8333-333333333333';
const ART_ID = '44444444-4444-4444-8444-444444444444';

function createMockSupabase() {
  const now = () => new Date().toISOString();
  const db = {
    profiles: [
      { id: ADMIN_ID, username: 'owner', display_name: 'Owner', bio: '', avatar_url: '', website: '', role: 'admin', is_active: true, last_seen_at: null, created_at: now(), updated_at: now() },
      { id: MEMBER_ID, username: 'member', display_name: 'Member', bio: '', avatar_url: '', website: '', role: 'member', is_active: true, last_seen_at: null, created_at: now(), updated_at: now() },
    ],
    categories: [{ id: CAT_ID, name: 'Design', slug: 'design', description: 'Visual craft', icon: '', color: '', sort_order: 1, is_visible: true, created_at: now(), updated_at: now() }],
    sections: [], nav_items: [],
    content: [{
      id: ART_ID, title: 'Dark Interfaces', slug: 'dark-interfaces', excerpt: 'A study in contrast',
      body: '## Hello\n\n**Bold** ideas.', cover_url: '', type: 'article', status: 'published',
      visibility: 'public', featured: true, allow_comments: true, category_id: CAT_ID,
      author_id: ADMIN_ID, tags: ['design', 'dark'], meta_title: '', meta_description: '',
      view_count: 7, published_at: now(), created_at: now(), updated_at: now(),
    }],
    comments: [], bookmarks: [], media: [],
    site_settings: [
      { key: 'site_name', value: 'Mannart', updated_at: now(), updated_by: ADMIN_ID },
      { key: 'allow_registration', value: true, updated_at: now(), updated_by: ADMIN_ID },
      { key: 'secret_internal', value: 'should-not-be-public', updated_at: now(), updated_by: ADMIN_ID },
    ],
    app_config: [{ key: 'initial_admin_email', value: 'owner@example.com', locked: true, updated_at: now() }],
    activity_logs: [], error_logs: [], reports: [], submissions: [],
  };
  let currentUser = null;
  const authListeners = new Set();
  const role = () => db.profiles.find((p) => p.id === currentUser?.id)?.role || 'member';
  const isAdmin = () => currentUser && role() === 'admin';

  const makeResult = (data, error = null, count = null) => ({ data, error, count });
  const err = (message, code = '42501') => ({ message, code });

  class Query {
    constructor(table) {
      this.table = table; this.filters = []; this.orderBy = []; this.limitN = null;
      this.rangeFrom = 0; this.rangeTo = null; this.mode = 'select'; this.payload = null;
      this.selectCols = null; this.wantSingle = false; this.wantMaybeSingle = false;
      this.wantCount = false; this.upsertConflict = null;
    }
    then(resolve, reject) { return Promise.resolve(this.execute()).then(resolve, reject); }
    select(cols, opts = {}) {
      this.selectCols = cols; // preserve write mode for insert().select() / update().select()
      if (opts?.count) this.wantCount = true;
      return this;
    }
    eq(col, val) { this.filters.push((r) => r[col] === val); return this; }
    neq(col, val) { this.filters.push((r) => r[col] !== val); return this; }
    in(col, vals) { this.filters.push((r) => vals.includes(r[col])); return this; }
    or(expr) {
      const parts = expr.split(',').map((p) => p.match(/^(\w+)\.ilike\.%(.+)%$/)).filter(Boolean);
      if (parts.length) this.filters.push((r) => parts.some(([, col, needle]) => String(r[col] || '').toLowerCase().includes(needle.toLowerCase())));
      return this;
    }
    order(col, opts = {}) { this.orderBy.push([col, opts.ascending !== false]); return this; }
    limit(n) { this.limitN = n; return this; }
    range(a, b) { this.rangeFrom = a; this.rangeTo = b; return this; }
    insert(payload) { this.mode = 'insert'; this.payload = payload; return this; }
    update(payload) { this.mode = 'update'; this.payload = payload; return this; }
    delete() { this.mode = 'delete'; return this; }
    upsert(payload, opts = {}) { this.mode = 'upsert'; this.payload = payload; this.upsertConflict = opts?.onConflict; return this; }
    single() { this.wantSingle = true; return this; }
    maybeSingle() { this.wantMaybeSingle = true; return this; }

    rows() {
      let list = [...(db[this.table] || [])];
      // RLS-equivalent read rules (real enforcement lives in PostgreSQL RLS)
      if (this.table === 'content' && !isAdmin()) {
        list = list.filter((r) => r.status === 'published' && r.visibility === 'public');
      }
      if (['categories', 'sections', 'nav_items'].includes(this.table) && !isAdmin() && !currentUser) {
        list = list.filter((r) => r.is_visible !== false);
      }
      if (this.table === 'site_settings') {
        const allow = ['site_name', 'tagline', 'description', 'hero_title', 'hero_body', 'accent_color',
          'logo_url', 'og_image', 'contact_email', 'footer_text', 'social_links',
          'allow_registration', 'comments_enabled', 'maintenance_mode', 'items_per_page'];
        list = list.filter((r) => isAdmin() || allow.includes(r.key));
      }
      if (['profiles', 'activity_logs', 'error_logs', 'app_config'].includes(this.table) && !isAdmin()) {
        if (this.table === 'profiles') list = list.filter((r) => r.id === currentUser?.id);
        else if (this.table === 'error_logs') list = list.filter((r) => r.user_id === currentUser?.id);
        else list = [];
      }
      for (const f of this.filters) list = list.filter(f);
      for (const [col, asc] of [...this.orderBy].reverse()) {
        list.sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (asc ? 1 : -1));
      }
      const total = list.length;
      if (this.rangeTo !== null) list = list.slice(this.rangeFrom, this.rangeTo + 1);
      if (this.limitN !== null) list = list.slice(0, this.limitN);
      return { list, total };
    }

    execute() {
      const { list, total } = this.rows();
      if (this.mode === 'select') {
        if (this.wantSingle) return makeResult(list[0] || null, list.length === 1 ? null : err('Row not found', 'PGRST116'));
        if (this.wantMaybeSingle) return makeResult(list[0] || null, null);
        return makeResult(list, null, this.wantCount ? total : null);
      }
      // All writes in the mock require admin except explicitly public user tables
      const publicWrite = ['bookmarks', 'comments', 'reports', 'submissions', 'error_logs'].includes(this.table);
      const ownWrite = this.table === 'profiles';
      if (!isAdmin() && !publicWrite && !ownWrite) return makeResult(null, err('RLS policy violation', '42501'));
      if (publicWrite && !currentUser && !['reports', 'submissions'].includes(this.table)) {
        return makeResult(null, err('Authentication required', '42501'));
      }

      if (this.mode === 'insert') {
        const defaults = {
          reports: { status: 'open', details: '', resolution_note: '' },
          submissions: { status: 'new', type: 'contact', name: '', email: '', subject: '', admin_note: '' },
          comments: { status: 'approved', parent_id: null },
          content: { status: 'draft', visibility: 'public', type: 'article', view_count: 0, tags: [] },
          bookmarks: {}, error_logs: { level: 'error', stack: '', url: '', user_agent: '' },
        };
        const payloads = Array.isArray(this.payload) ? this.payload : [this.payload];
        const created = payloads.map((p) => {
          const row = { id: crypto.randomUUID(), created_at: now(), updated_at: now(), ...(defaults[this.table] || {}), ...p };
          if (this.table === 'error_logs' && !isAdmin()) row.user_id = currentUser.id;
          if (this.table === 'comments' && !isAdmin()) row.author_id = currentUser.id;
          if (this.table === 'bookmarks' && !isAdmin() && currentUser) row.user_id = currentUser.id;
          if (this.table === 'reports' && !isAdmin() && currentUser) row.reporter_id = currentUser.id;
          if (this.table === 'submissions' && !isAdmin() && currentUser) row.submitter_id = currentUser.id;
          db[this.table].push(row);
          return row;
        });
        return makeResult(this.wantSingle ? created[0] : created);
      }
      if (this.mode === 'update') {
        let changed = 0;
        const updated = [];
        for (let i = 0; i < db[this.table].length; i++) {
          const row = db[this.table][i];
          if (this.filters.every((f) => f(row))) {
            if (ownWrite && !isAdmin() && ('role' in this.payload || 'is_active' in this.payload)) {
              return makeResult(null, err('Cannot escalate role', '42501'));
            }
            db[this.table][i] = { ...row, ...this.payload, updated_at: now() };
            updated.push(db[this.table][i]);
            changed += 1;
          }
        }
        return makeResult(this.wantSingle ? updated[0] || null : null, changed ? null : err('Row not found', 'PGRST116'));
      }
      if (this.mode === 'delete') {
        db[this.table] = db[this.table].filter((row) => !this.filters.every((f) => f(row)));
        return makeResult(null);
      }
      if (this.mode === 'upsert') {
        const payloads = Array.isArray(this.payload) ? this.payload : [this.payload];
        const out = payloads.map((p) => {
          const key = this.upsertConflict || 'id';
          const idx = db[this.table].findIndex((r) => r[key] === p[key]);
          if (idx >= 0) { db[this.table][idx] = { ...db[this.table][idx], ...p, updated_at: now() }; return db[this.table][idx]; }
          const row = { id: crypto.randomUUID(), created_at: now(), updated_at: now(), ...p };
          db[this.table].push(row);
          return row;
        });
        return makeResult(this.wantSingle ? out[0] : out);
      }
      return makeResult(null, err('Unsupported mode'));
    }
  }

  const requireRoleAdmin = () => (isAdmin() ? null : err('Administrator access required', '42501'));

  const rpc = async (name, args = {}) => {
    if (name === 'get_public_stats' || name === 'increment_content_views' || name === 'search_content') {
      if (name === 'increment_content_views') {
        const item = db.content.find((r) => r.id === args.p_id && r.status === 'published');
        if (item) item.view_count += 1;
        return makeResult(null);
      }
      if (name === 'get_public_stats') {
        return makeResult({
          content_count: db.content.filter((r) => r.status === 'published').length,
          category_count: db.categories.length,
          member_count: db.profiles.filter((r) => r.is_active).length,
          total_views: db.content.reduce((s, r) => s + (r.view_count || 0), 0),
        });
      }
      if (name === 'search_content') {
        let items = db.content.filter((r) => r.status === 'published' && r.visibility === 'public');
        if (args.p_q) items = items.filter((r) => (r.title + ' ' + r.excerpt + ' ' + r.body).toLowerCase().includes(args.p_q.toLowerCase()));
        if (args.p_category) items = items.filter((r) => db.categories.some((c) => c.id === r.category_id && (c.slug === args.p_category || c.id === args.p_category)));
        if (args.p_tag) items = items.filter((r) => (r.tags || []).includes(args.p_tag));
        if (args.p_featured !== null && args.p_featured !== undefined) items = items.filter((r) => r.featured === args.p_featured);
        if (args.p_sort === 'popular') items.sort((a, b) => b.view_count - a.view_count);
        else items.sort((a, b) => b.published_at.localeCompare(a.published_at));
        const total = items.length;
        const page = args.p_page || 1, size = args.p_page_size || 12;
        return makeResult(items.slice((page - 1) * size, page * size).map((r) => ({ ...r, total_count: total })));
      }
    }
    const denied = requireRoleAdmin();
    if (denied) return makeResult(null, denied);
    if (name === 'admin_get_stats') {
      return makeResult({
        content_total: db.content.length, published: db.content.filter((r) => r.status === 'published').length,
        drafts: db.content.filter((r) => r.status === 'draft').length, archived: 0,
        categories: db.categories.length, users: db.profiles.length,
        active_users: db.profiles.filter((r) => r.is_active).length,
        admins: db.profiles.filter((r) => r.role === 'admin' && r.is_active).length,
        open_reports: db.reports.filter((r) => r.status === 'open').length,
        new_submissions: db.submissions.filter((r) => r.status === 'new').length,
        approved_comments: db.comments.filter((r) => r.status === 'approved').length,
        pending_comments: 0, errors_24h: db.error_logs.length,
        total_views: db.content.reduce((s, r) => s + (r.view_count || 0), 0),
        media_files: db.media.length, storage_bytes: 0,
      });
    }
    if (name === 'admin_set_user_role') {
      const p = db.profiles.find((r) => r.id === args.p_user_id);
      if (p) p.role = args.p_role;
      return makeResult(null);
    }
    if (name === 'admin_set_user_active') {
      const p = db.profiles.find((r) => r.id === args.p_user_id);
      if (p) p.is_active = args.p_active;
      return makeResult(null);
    }
    return makeResult(null, err('Unknown RPC', 'PGRST202'));
  };

  const auth = {
    async getSession() { return makeResult({ session: currentUser ? { user: currentUser, access_token: 'mock-token' } : null }); },
    onAuthStateChange(cb) { authListeners.add(cb); return { data: { subscription: { unsubscribe: () => authListeners.delete(cb) } } }; },
    async signUp({ email, password, options }) {
      const user = { id: crypto.randomUUID(), email, role: 'member' };
      db.profiles.push({ id: user.id, username: email.split('@')[0], display_name: options?.data?.display_name || '', bio: '', avatar_url: '', website: '', role: 'member', is_active: true, created_at: now(), updated_at: now() });
      return makeResult({ user, session: null });
    },
    async signInWithPassword({ email, password }) {
      const profile = db.profiles.find((p) => p.id === (email === 'owner@example.com' ? ADMIN_ID : MEMBER_ID));
      if (!profile || !password) return makeResult(null, err('Invalid login credentials', '400'));
      currentUser = { id: profile.id, email };
      for (const cb of authListeners) cb('SIGNED_IN', { user: currentUser });
      return makeResult({ user: currentUser, session: { user: currentUser, access_token: 'mock-token' } });
    },
    async signOut() { currentUser = null; return makeResult(null); },
    async resetPasswordForEmail() { return makeResult(null); },
    async updateUser(patch) { if (currentUser) Object.assign(currentUser, patch); return makeResult({ user: currentUser }); },
  };

  const storage = {
    listBuckets: async () => makeResult([{ name: 'media' }, { name: 'avatars' }]),
    from: (bucket) => ({
      upload: async (path) => {
        if (!isAdmin() && bucket === 'media') return makeResult(null, err('Storage RLS violation', '42501'));
        db.media.push({ id: crypto.randomUUID(), filename: path, path, public_url: `https://mock.supabase.co/storage/v1/object/public/${bucket}/${path}`, size_bytes: 100, mime_type: 'image/png', alt_text: '' });
        return makeResult({ path });
      },
      getPublicUrl: (path) => ({ data: { publicUrl: `https://mock.supabase.co/storage/v1/object/public/${bucket}/${path}` } }),
      remove: async () => makeResult([]),
    }),
  };

  return { from: (t) => new Query(t), rpc, auth, storage, __db: db };
}

export function runIntegrationTests() {
  const mock = createMockSupabase();
  __setClientForTests(mock);

  describe('Public API & content flows', () => {
    test('getSettings returns public keys only (allowlist)', async () => {
      const settings = await api.getSettings();
      assertEqual(settings.site_name, 'Mannart');
      assertEqual(settings.secret_internal, undefined);
    });
    test('searchContent filters, sorts and reports total', async () => {
      const r = await api.searchContent({ q: 'dark', category: 'design', tag: 'dark' });
      assertEqual(r.total, 1);
      assertEqual(r.items[0].slug, 'dark-interfaces');
      const none = await api.searchContent({ q: 'nonexistent' });
      assertEqual(none.total, 0);
    });
    test('getPublicStats and incrementViews work for published content', async () => {
      const before = await api.getPublicStats();
      await api.incrementViews(ART_ID);
      const after = await api.getPublicStats();
      assertEqual(after.total_views, before.total_views + 1);
    });
    test('contact submission and report insert successfully', async () => {
      const sub = await api.submitForm({ name: 'Visitor', email: 'v@example.com', message: 'Hello there' });
      assertEqual(sub.status, 'new');
      const rep = await api.reportContent({ content_id: ART_ID, reason: 'Spam' });
      assertEqual(rep.status, 'open');
    });
  });

  describe('Authentication & role-based access control', () => {
    test('unauthenticated user cannot call requireAdmin or admin stats', async () => {
      await assertThrows(() => requireAdmin(), 'guest must not pass requireAdmin');
      await assertThrows(() => api.adminGetStats(), 'guest must not read admin stats');
    });
    test('ordinary member cannot access admin functions', async () => {
      await api.login({ email: 'member@example.com', password: 'pass' });
      const ctx = await getAuthProfile();
      assertEqual(ctx.isAdmin, false);
      assertEqual(ctx.profile.role, 'member');
      await assertThrows(() => requireAdmin(), 'member must not pass requireAdmin');
      await assertThrows(() => api.adminGetStats(), 'member must not read admin stats');
      await assertThrows(() => api.adminSaveContent({ title: 'Hack', slug: 'hack', body: 'x' }), 'member must not create content');
      await assertThrows(() => api.adminSetUserRole(ADMIN_ID, 'member'), 'member must not change roles');
      assertEqual((await api.adminGetSettings()).secret_internal, undefined, 'member must not see non-public settings');
      await assertThrows(() => api.adminSaveSettings({ site_name: 'Hacked' }), 'member must not write settings');
    });
    test('member can bookmark, comment and edit own non-role profile fields', async () => {
      const saved = await api.toggleBookmark(ART_ID);
      assertEqual(saved, true);
      const comment = await api.addComment({ content_id: ART_ID, body: 'Great article!' });
      assertEqual(comment.body, 'Great article!');
      await assertThrows(() => api.updateProfile({ role: 'admin' }), 'must reject role escalation');
      const updated = await api.updateProfile({ display_name: 'Renamed Member' });
      assertEqual(updated.display_name, 'Renamed Member');
      await api.logClientError({ message: 'Test client error' });
      assertEqual(mock.__db.error_logs.length, 1);
    });
    test('designated admin passes requireAdmin and full CRUD works', async () => {
      await api.login({ email: 'owner@example.com', password: 'StrongPass1' });
      const ctx = await requireAdmin();
      assertEqual(ctx.isAdmin, true);
      const stats = await api.adminGetStats();
      assert(stats.content_total >= 1);
      const created = await api.adminSaveContent({ title: 'New Piece', slug: 'new-piece', body: '# Hi', status: 'published', visibility: 'public' });
      assert(created.id);
      const detail = await api.getContentBySlug('new-piece');
      assertEqual(detail.item.title, 'New Piece');
      assertEqual((await api.getContentBySlug('dark-interfaces')).comments.length, 1);
      const cat = await api.adminSaveCategory({ name: 'Code', slug: 'code', sort_order: 2, is_visible: true });
      assert(cat.id);
      await api.adminSaveSettings({ hero_title: 'Welcome to Mannart' });
      assertEqual((await api.getSettings()).hero_title, 'Welcome to Mannart');
      await api.adminSetUserRole(MEMBER_ID, 'editor');
      assertEqual(mock.__db.profiles.find((p) => p.id === MEMBER_ID).role, 'editor');
      const health = await api.adminHealthCheck();
      assertEqual(health.database, 'ok');
      assertEqual(health.storage, 'ok');
      await api.adminDeleteContent(created.id);
      assertEqual(await api.getContentBySlug('new-piece'), null);
    });
    test('logout clears session and blocks admin again', async () => {
      await api.logout();
      await assertThrows(() => requireAdmin(), 'after logout admin gate must deny');
    });
  });

  describe('API surface contract', () => {
    test('all required data functions are exported', () => {
      const required = ['getSettings', 'getCategories', 'searchContent', 'getContentBySlug', 'incrementViews',
        'register', 'login', 'logout', 'resetPassword', 'updatePassword', 'updateProfile', 'uploadAvatar',
        'toggleBookmark', 'getBookmarks', 'addComment', 'submitForm', 'reportContent', 'adminGetStats',
        'adminSaveContent', 'adminDeleteContent', 'adminListCategories', 'adminListMedia', 'adminUploadMedia',
        'adminListUsers', 'adminSetUserRole', 'adminSetUserActive', 'adminGetSettings', 'adminSaveSettings',
        'adminListLogs', 'adminListErrors', 'adminListReports', 'adminListSubmissions', 'adminHealthCheck'];
      for (const fn of required) assertEqual(typeof api[fn], 'function', `missing ${fn}`);
    });
  });
}
