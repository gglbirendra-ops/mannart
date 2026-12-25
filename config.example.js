/**
 * Public runtime configuration template.
 * Copy to config.js and fill in your Supabase project URL and PUBLIC anon key.
 *
 * SECURITY: Only the anon (publishable) key belongs here. It is public by design
 * and is protected by PostgreSQL Row Level Security. NEVER put a service_role /
 * secret key in this file or anywhere in the frontend.
 */
export const CONFIG = {
  SUPABASE_URL: 'https://YOUR_PROJECT_REF.supabase.co',
  SUPABASE_ANON_KEY: 'YOUR_PUBLIC_ANON_KEY',
  SITE_URL: '', // Optional: full origin e.g. https://my-site.pages.dev (blank = auto)
  AUTH_REDIRECT_TO: '/',
  DEBUG: false,
};
