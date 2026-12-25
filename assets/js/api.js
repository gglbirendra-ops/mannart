import { assertConfigured, getClient, AppError } from './supabase.js';

function db() { return assertConfigured(); }

export function normalizeError(error) {
  if (error instanceof AppError) return error;
  const code = error?.code || error?.error_code || 'UNKNOWN';
  let message = error?.message || error?.error_description || 'Request failed. Please try again.';
  if (code === '42501') message = 'You do not have permission for this action.';
  if (code === '23505') message = 'That record already exists. Choose a different value.';
  if (code === '23503') message = 'This item is linked to other records and cannot be deleted.';
  if (code === 'over_email_send_rate_limit') message = 'Email limit reached (2/hour on Supabase built-in mail). Try again later or configure free custom SMTP — see docs/FREE_TIERS.md.';
  if (code === 'email_address_not_authorized') message = 'This email must be a member of your Supabase project team until custom SMTP is configured — see docs/FREE_TIERS.md.';
  return new AppError(message, code, error?.status || 0);
}

async function run(promiseFactory) {
  try {
    return await promiseFactory();
  } catch (error) {
    throw normalizeError(error);
  }
}

function unwrap({ data, error }) {
  if (error) throw normalizeError(error);
  return data;
}

// ───────────────────────────── Public reads ─────────────────────────────

const PUBLIC_SETTING_KEYS = [
  'site_name', 'tagline', 'description', 'hero_title', 'hero_body', 'accent_color',
  'logo_url', 'og_image', 'contact_email', 'footer_text', 'social_links',
  'allow_registration', 'comments_enabled', 'maintenance_mode', 'items_per_page',
];

export async function getSettings() {
  const rows = unwrap(await db().from('site_settings').select('key, value').in('key', PUBLIC_SETTING_KEYS));
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function getCategories() {
  return unwrap(await db().from('categories').select('*').eq('is_visible', true).order('sort_order').order('name'));
}

export async function getSections() {
  return unwrap(await db().from('sections').select('*').eq('is_visible', true).order('sort_order').order('name'));
}

export async function getNavItems() {
  return unwrap(await db().from('nav_items').select('*').eq('is_visible', true).order('sort_order').order('label'));
}

export async function getPublicStats() {
  return unwrap(await db().rpc('get_public_stats'));
}

export async function searchContent(params = {}) {
  const {
    q = '', category = '', tag = '', sort = 'latest', page = 1,
    pageSize = 12, featured = null, type = null,
  } = params;
  const result = unwrap(await db().rpc('search_content', {
    p_q: q || null,
    p_category: category || null,
    p_tag: tag || null,
    p_sort: sort,
    p_page: Math.max(1, Number(page) || 1),
    p_page_size: Math.min(48, Math.max(1, Number(pageSize) || 12)),
    p_featured: featured,
    p_type: type,
  }));
  return { items: result || [], total: Number(result?.[0]?.total_count || 0) };
}

export async function getContentBySlug(slug) {
  const item = unwrap(await db()
    .from('content')
    .select('*, categories(name, slug), profiles(display_name, username, avatar_url)')
    .eq('slug', slug)
    .maybeSingle());
  if (!item) return null;
  const { data: comments, error: cErr } = await db()
    .from('comments')
    .select('*, profiles(display_name, username, avatar_url)')
    .eq('content_id', item.id)
    .eq('status', 'approved')
    .order('created_at', { ascending: true });
  if (cErr) throw normalizeError(cErr);
  const { data: related, error: rErr } = item.category_id
    ? await db().from('content')
        .select('id, slug, title, excerpt, cover_url, published_at, view_count')
        .eq('status', 'published').eq('visibility', 'public')
        .eq('category_id', item.category_id).neq('id', item.id).limit(3)
    : { data: [], error: null };
  if (rErr) throw normalizeError(rErr);
  return { item, comments: comments || [], related: related || [] };
}

export async function incrementViews(id) {
  return run(() => db().rpc('increment_content_views', { p_id: id }));
}

// ───────────────────────────── Auth & profiles ─────────────────────────────

export async function register({ email, password, displayName }) {
  const cleanName = String(displayName || '').trim() || String(email).split('@')[0];
  const { data, error } = await db().auth.signUp({
    email: String(email).trim().toLowerCase(),
    password,
    options: { data: { display_name: cleanName } },
  });
  if (error) throw normalizeError(error);
  return data;
}

export async function login({ email, password }) {
  const { data, error } = await db().auth.signInWithPassword({
    email: String(email).trim().toLowerCase(),
    password,
  });
  if (error) throw normalizeError(error);
  const { error: pErr } = await db()
    .from('profiles')
    .update({ last_seen_at: new Date().toISOString() })
    .eq('id', data.user.id);
  if (pErr) console.warn('Could not update last_seen_at', pErr);
  return data;
}

export async function logout() {
  const { error } = await db().auth.signOut();
  if (error) throw normalizeError(error);
}

export async function resetPassword(email) {
  const { error } = await db().auth.resetPasswordForEmail(String(email).trim().toLowerCase(), {
    redirectTo: new URL('/reset.html', location.origin).href,
  });
  if (error) throw normalizeError(error);
}

export async function updatePassword(password) {
  const { error } = await db().auth.updateUser({ password });
  if (error) throw normalizeError(error);
}

export async function updateEmail(email) {
  const { error } = await db().auth.updateUser({ email: String(email).trim().toLowerCase() });
  if (error) throw normalizeError(error);
}

export async function updateProfile(patch) {
  const { data: { session } = {} } = await db().auth.getSession();
  if (!session?.user) throw new AppError('Sign in to update your profile.', 'AUTH_REQUIRED', 401);
  const allowed = ['display_name', 'username', 'bio', 'website', 'avatar_url'];
  const forbidden = Object.keys(patch).filter((k) => !allowed.includes(k));
  if (forbidden.length) throw new AppError(`Cannot modify restricted profile fields: ${forbidden.join(', ')}`, 'FORBIDDEN', 403);
  const clean = Object.fromEntries(Object.entries(patch).filter(([k]) => allowed.includes(k)));
  return unwrap(await db().from('profiles').update(clean).eq('id', session.user.id).select().single());
}

export async function uploadAvatar(file) {
  const { data: { session } = {} } = await db().auth.getSession();
  if (!session?.user) throw new AppError('Sign in to upload an avatar.', 'AUTH_REQUIRED', 401);
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
    throw new AppError('Use a JPG, PNG, WebP or GIF image.', 'BAD_MIME');
  }
  if (file.size > 2 * 1024 * 1024) throw new AppError('Avatar must be smaller than 2 MB.', 'TOO_LARGE');
  const ext = file.type.split('/')[1].replace('jpeg', 'jpg');
  const path = `${session.user.id}/avatar-${Date.now()}.${ext}`;
  const { error } = await db().storage.from('avatars').upload(path, file, { contentType: file.type, upsert: true });
  if (error) throw normalizeError(error);
  const { data: url } = db().storage.from('avatars').getPublicUrl(path);
  await updateProfile({ avatar_url: url.publicUrl });
  return url.publicUrl;
}

// ───────────────────────────── User interactions ─────────────────────────────

export async function toggleBookmark(contentId) {
  const { data: { session } = {} } = await db().auth.getSession();
  if (!session?.user) throw new AppError('Sign in to save items.', 'AUTH_REQUIRED', 401);
  const existing = unwrap(await db().from('bookmarks').select('content_id')
    .eq('user_id', session.user.id).eq('content_id', contentId).maybeSingle());
  if (existing) {
    unwrap(await db().from('bookmarks').delete().eq('user_id', session.user.id).eq('content_id', contentId));
    return false;
  }
  unwrap(await db().from('bookmarks').insert({ user_id: session.user.id, content_id: contentId }));
  return true;
}

export async function getBookmarks() {
  return unwrap(await db().from('bookmarks')
    .select('created_at, content(id, slug, title, excerpt, cover_url, published_at, view_count, categories(name, slug))')
    .order('created_at', { ascending: false }));
}

export async function addComment({ content_id, body, parent_id = null }) {
  const text = String(body || '').trim();
  if (text.length < 2 || text.length > 4000) throw new AppError('Comment must be 2–4000 characters.', 'VALIDATION');
  return unwrap(await db().from('comments').insert({ content_id, body: text, parent_id }).select().single());
}

export async function getMyComments() {
  return unwrap(await db().from('comments')
    .select('id, body, status, created_at, content(id, title, slug)')
    .order('created_at', { ascending: false }).limit(50));
}

export async function submitForm(payload) {
  const clean = {
    name: String(payload.name || '').trim().slice(0, 120),
    email: String(payload.email || '').trim().slice(0, 200),
    subject: String(payload.subject || '').trim().slice(0, 200),
    message: String(payload.message || '').trim().slice(0, 5000),
    type: String(payload.type || 'contact').slice(0, 40),
  };
  if (!clean.name || !clean.email || !clean.message) throw new AppError('Name, email and message are required.', 'VALIDATION');
  return unwrap(await db().from('submissions').insert(clean).select().single());
}

export async function getMySubmissions() {
  return unwrap(await db().from('submissions').select('*').order('created_at', { ascending: false }).limit(50));
}

export async function reportContent({ content_id, reason, details = '' }) {
  return unwrap(await db().from('reports').insert({
    content_id, reason: String(reason).slice(0, 100), details: String(details).trim().slice(0, 2000),
  }).select().single());
}

export async function logClientError({ level = 'error', message, stack = '', url = '' }) {
  if (!getClient()) return;
  try {
    const { data } = await db().auth.getSession();
    if (!data?.session?.user) return; // avoid anonymous spam
    await db().from('error_logs').insert({
      level, message: String(message).slice(0, 1000),
      stack: String(stack).slice(0, 4000), url: String(url || location.href).slice(0, 1000),
      user_agent: navigator.userAgent.slice(0, 500),
    });
  } catch { /* never break the page because of telemetry */ }
}

// ───────────────────────────── Admin: dashboard & content ─────────────────────────────

export async function adminGetStats() {
  return unwrap(await db().rpc('admin_get_stats'));
}

export async function adminListContent({ q = '', status = '', category = '', page = 1, pageSize = 25 } = {}) {
  let query = db().from('content')
    .select('*, categories(name, slug), profiles(display_name, username)', { count: 'exact' })
    .order('updated_at', { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (q) query = query.or(`title.ilike.%${q}%,slug.ilike.%${q}%`);
  if (status) query = query.eq('status', status);
  if (category) query = query.eq('category_id', category);
  const { data, error, count } = await query;
  if (error) throw normalizeError(error);
  return { items: data || [], total: count || 0 };
}

export async function adminSaveContent(record) {
  const payload = { ...record, updated_at: new Date().toISOString() };
  if (payload.status === 'published' && !payload.published_at) payload.published_at = new Date().toISOString();
  if (payload.id) {
    return unwrap(await db().from('content').update(payload).eq('id', payload.id).select().single());
  }
  const { data: { session } = {} } = await db().auth.getSession();
  if (session?.user) payload.author_id = session.user.id;
  return unwrap(await db().from('content').insert(payload).select().single());
}

export async function adminDeleteContent(id) {
  unwrap(await db().from('content').delete().eq('id', id));
}

// ───────────────────────────── Admin: taxonomy & navigation ─────────────────────────────

export async function adminListCategories() {
  return unwrap(await db().from('categories').select('*').order('sort_order').order('name'));
}

export async function adminSaveCategory(record) {
  return unwrap(await db().from('categories').upsert(record).select().single());
}

export async function adminDeleteCategory(id) {
  unwrap(await db().from('categories').delete().eq('id', id));
}

export async function adminListSections() {
  return unwrap(await db().from('sections').select('*').order('sort_order').order('name'));
}

export async function adminSaveSection(record) {
  return unwrap(await db().from('sections').upsert(record).select().single());
}

export async function adminDeleteSection(id) {
  unwrap(await db().from('sections').delete().eq('id', id));
}

export async function adminListNav() {
  return unwrap(await db().from('nav_items').select('*').order('sort_order').order('label'));
}

export async function adminSaveNav(record) {
  return unwrap(await db().from('nav_items').upsert(record).select().single());
}

export async function adminDeleteNav(id) {
  unwrap(await db().from('nav_items').delete().eq('id', id));
}

// ───────────────────────────── Admin: media ─────────────────────────────

export async function adminListMedia() {
  return unwrap(await db().from('media').select('*').order('created_at', { ascending: false }));
}

export async function adminUploadMedia(file, { alt_text = '', onProgress = null } = {}) {
  const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml', 'application/pdf'];
  if (!allowed.includes(file.type)) throw new AppError('Unsupported file type. Use JPG, PNG, WebP, GIF, SVG or PDF.', 'BAD_MIME');
  if (file.size > 10 * 1024 * 1024) throw new AppError('File must be smaller than 10 MB (Supabase free storage limit is 50 MB per file).', 'TOO_LARGE');
  const { data: { session } = {} } = await db().auth.getSession();
  const clean = file.name.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 100);
  const path = `${Date.now()}-${clean}`;
  const { error } = await db().storage.from('media').upload(path, file, {
    contentType: file.type,
    cacheControl: '31536000',
  });
  if (error) throw normalizeError(error);
  const { data: url } = db().storage.from('media').getPublicUrl(path);
  const record = unwrap(await db().from('media').insert({
    filename: file.name.slice(0, 200),
    path,
    public_url: url.publicUrl,
    mime_type: file.type,
    size_bytes: file.size,
    alt_text: alt_text || file.name.replace(/\.[^.]+$/, ''),
    uploaded_by: session?.user?.id || null,
  }).select().single());
  onProgress?.(100);
  return record;
}

export async function adminSaveMediaMeta(id, patch) {
  return unwrap(await db().from('media').update(patch).eq('id', id).select().single());
}

export async function adminDeleteMedia(record) {
  const { error } = await db().storage.from('media').remove([record.path]);
  if (error) throw normalizeError(error);
  unwrap(await db().from('media').delete().eq('id', record.id));
}

// ───────────────────────────── Admin: users ─────────────────────────────

export async function adminListUsers({ q = '', role = '', page = 1, pageSize = 25 } = {}) {
  let query = db().from('profiles')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (q) query = query.or(`display_name.ilike.%${q}%,username.ilike.%${q}%`);
  if (role) query = query.eq('role', role);
  const { data, error, count } = await query;
  if (error) throw normalizeError(error);
  return { items: data || [], total: count || 0 };
}

export async function adminSetUserRole(userId, role) {
  return unwrap(await db().rpc('admin_set_user_role', { p_user_id: userId, p_role: role }));
}

export async function adminSetUserActive(userId, isActive) {
  return unwrap(await db().rpc('admin_set_user_active', { p_user_id: userId, p_active: isActive }));
}

// ───────────────────────────── Admin: settings ─────────────────────────────

export async function adminGetSettings() {
  return unwrap(await db().from('site_settings').select('key, value, updated_at'));
}

export async function adminSaveSettings(patch) {
  const { data: { session } = {} } = await db().auth.getSession();
  const rows = Object.entries(patch).map(([key, value]) => ({
    key, value, updated_at: new Date().toISOString(), updated_by: session?.user?.id || null,
  }));
  unwrap(await db().from('site_settings').upsert(rows, { onConflict: 'key' }));
}

// ───────────────────────────── Admin: moderation & logs ─────────────────────────────

export async function adminListReports(status = '') {
  let query = db().from('reports')
    .select('*, content(id, title, slug), profiles(display_name, username)')
    .order('created_at', { ascending: false }).limit(200);
  if (status) query = query.eq('status', status);
  return unwrap(await query);
}

export async function adminUpdateReport(id, patch) {
  const { data: { session } = {} } = await db().auth.getSession();
  return unwrap(await db().from('reports').update({
    ...patch, handled_by: session?.user?.id || null, updated_at: new Date().toISOString(),
  }).eq('id', id).select().single());
}

export async function adminListSubmissions(status = '') {
  let query = db().from('submissions').select('*').order('created_at', { ascending: false }).limit(200);
  if (status) query = query.eq('status', status);
  return unwrap(await query);
}

export async function adminUpdateSubmission(id, patch) {
  const { data: { session } = {} } = await db().auth.getSession();
  return unwrap(await db().from('submissions').update({
    ...patch, handled_by: session?.user?.id || null, updated_at: new Date().toISOString(),
  }).eq('id', id).select().single());
}

export async function adminListComments(status = '') {
  let query = db().from('comments')
    .select('*, content(id, title, slug), profiles(display_name, username)')
    .order('created_at', { ascending: false }).limit(200);
  if (status) query = query.eq('status', status);
  return unwrap(await query);
}

export async function adminUpdateComment(id, patch) {
  return unwrap(await db().from('comments').update(patch).eq('id', id).select().single());
}

export async function adminDeleteComment(id) {
  unwrap(await db().from('comments').delete().eq('id', id));
}

export async function adminListLogs(limit = 100) {
  return unwrap(await db().from('activity_logs').select('*').order('created_at', { ascending: false }).limit(limit));
}

export async function adminListErrors(limit = 100) {
  return unwrap(await db().from('error_logs').select('*').order('created_at', { ascending: false }).limit(limit));
}

export async function adminDeleteError(id) {
  unwrap(await db().from('error_logs').delete().eq('id', id));
}

export async function adminHealthCheck() {
  const started = performance.now();
  const { error } = await db().from('site_settings').select('key').limit(1);
  const latency = Math.round(performance.now() - started);
  const { data: buckets, error: bErr } = await db().storage.listBuckets();
  return {
    database: error ? 'error' : 'ok',
    databaseLatencyMs: latency,
    databaseMessage: error?.message || 'Connected',
    storage: bErr ? 'error' : 'ok',
    buckets: (buckets || []).map((b) => b.name),
    checkedAt: new Date().toISOString(),
    origin: location.origin,
  };
}
