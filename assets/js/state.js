import { getAuthProfile, onAuthChange } from './supabase.js';
import { getSettings, getCategories, getSections, getNavItems } from './api.js';

export const DEFAULT_SETTINGS = {
  site_name: 'Mannart',
  tagline: 'Art, boldly seen.',
  description: 'Mannart is a dark, curated home for visual art, artists, exhibitions and creative stories.',
  hero_title: 'Where art takes shape.',
  hero_body: 'Discover striking works, artist stories and exhibitions — and share your own creative voice.',
  accent_color: '#8b5cf6',
  logo_url: '',
  og_image: '',
  contact_email: '',
  footer_text: '',
  social_links: {},
  allow_registration: true,
  comments_enabled: true,
  maintenance_mode: false,
  items_per_page: 12,
};

const listeners = new Set();
let store = {
  ready: false,
  configured: false,
  settings: { ...DEFAULT_SETTINGS },
  categories: [],
  sections: [],
  navItems: [],
  user: null,
  profile: null,
  isAdmin: false,
  isEditor: false,
  error: null,
};

export function getState() { return store; }

export function setState(patch) {
  store = { ...store, ...patch };
  for (const fn of listeners) {
    try { fn(store); } catch (err) { console.error('State listener failed', err); }
  }
  return store;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function applySettings(settings = {}) {
  const merged = { ...DEFAULT_SETTINGS, ...settings };
  if (/^#[0-9a-fA-F]{6}$/.test(String(merged.accent_color || ''))) {
    document.documentElement.style.setProperty('--accent', merged.accent_color);
    document.documentElement.style.setProperty('--accent-soft', `${merged.accent_color}26`);
    document.documentElement.style.setProperty('--accent-glow', `${merged.accent_color}55`);
  }
  document.title = merged.site_name;
  const desc = document.querySelector('meta[name="description"]');
  if (desc) desc.setAttribute('content', merged.description || merged.tagline || '');
  setState({ settings: merged });
  return merged;
}

export async function refreshAuth() {
  try {
    const ctx = await getAuthProfile();
    setState({ user: ctx.user, profile: ctx.profile, isAdmin: ctx.isAdmin, isEditor: ctx.isEditor });
    document.body.classList.toggle('is-admin', ctx.isAdmin);
    return ctx;
  } catch (error) {
    console.error('Failed to load auth profile', error);
    return { user: null, profile: null, isAdmin: false, isEditor: false };
  }
}

let initialized = false;
export async function initApp({ withPublicData = true } = {}) {
  if (initialized) return getState();
  initialized = true;
  const { isConfigured } = await import('./supabase.js');
  const configured = isConfigured();
  setState({ configured });

  onAuthChange(() => { refreshAuth(); });

  if (!configured) {
    setState({ ready: true });
    return getState();
  }

  await refreshAuth();

  try {
    const [settings, categories, sections, navItems] = await Promise.all([
      getSettings(),
      withPublicData ? getCategories() : Promise.resolve([]),
      withPublicData ? getSections() : Promise.resolve([]),
      withPublicData ? getNavItems() : Promise.resolve([]),
    ]);
    applySettings(settings);
    setState({ categories, sections, navItems, error: null });
  } catch (error) {
    console.error('Failed to load public configuration', error);
    setState({ error: error.message });
  }

  setState({ ready: true });
  return getState();
}
