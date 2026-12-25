import { CONFIG } from '../../config.js';
import { createClient } from '../../vendor/supabase-js/supabase-js.module.js';

const PLACEHOLDERS = ['YOUR_PROJECT_REF', 'YOUR_PUBLIC_ANON_KEY', ''];

export function isConfigured() {
  return Boolean(
    CONFIG.SUPABASE_URL &&
    CONFIG.SUPABASE_ANON_KEY &&
    !PLACEHOLDERS.some((p) => CONFIG.SUPABASE_URL.includes(p) || CONFIG.SUPABASE_ANON_KEY.includes(p))
  );
}

const isAdminPage = /admin\.html(?:$|\?|#)/.test(location.pathname);

let client = isConfigured()
  ? createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
      auth: {
        flowType: 'implicit',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: !isAdminPage,
        redirectTo: new URL(CONFIG.AUTH_REDIRECT_TO || '/', CONFIG.SITE_URL || location.origin).href,
      },
      global: { headers: { 'X-Client-Info': 'mannart-web/1.0' } },
    })
  : null;

export const sb = client;

/** Test-only dependency injection; ignored outside /tests/. */
export function __setClientForTests(mock) {
  if (!location.pathname.includes('/tests/')) throw new Error('Test client injection is only allowed on /tests/');
  client = mock;
  return client;
}

export function getClient() { return client; }

export class AppError extends Error {
  constructor(message, code = 'UNKNOWN', status = 0) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
  }
}

export function assertConfigured() {
  if (!client) {
    throw new AppError(
      'Supabase is not configured yet. Open config.js in your GitHub repository and add your project URL and public anon key (see docs/SETUP.md).',
      'NOT_CONFIGURED'
    );
  }
  return client;
}

export async function getSession() {
  if (!client) return null;
  const { data, error } = await client.auth.getSession();
  if (error) throw new AppError(error.message, error.code);
  return data.session ?? null;
}

export function onAuthChange(callback) {
  if (!client) return { data: { subscription: { unsubscribe() {} } } };
  return client.auth.onAuthStateChange(callback);
}

/** Verifies the authenticated user's real role in the database (never trusts JWT metadata). */
export async function getAuthProfile() {
  const session = await getSession();
  if (!session?.user) return { user: null, profile: null, isAdmin: false, isEditor: false };
  const activeClient = assertConfigured();
  const { data, error } = await activeClient
    .from('profiles')
    .select('id, username, display_name, bio, avatar_url, website, role, is_active, created_at, updated_at')
    .eq('id', session.user.id)
    .maybeSingle();
  if (error) throw new AppError(error.message, error.code);
  const active = Boolean(data && data.is_active);
  const role = active ? data.role : 'member';
  return {
    user: session.user,
    profile: data,
    isAdmin: active && role === 'admin',
    isEditor: active && (role === 'editor' || role === 'admin'),
  };
}

export async function requireAdmin() {
  const ctx = await getAuthProfile();
  if (!ctx.user) throw new AppError('Please sign in to continue.', 'AUTH_REQUIRED', 401);
  if (!ctx.isAdmin) throw new AppError('Administrator access is required.', 'FORBIDDEN', 403);
  return ctx;
}
