import { escapeHtml, safeUrl } from './utils.js';

/** Builds an element safely: text content by default, no HTML injection. */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class' || key === 'className') node.className = String(value);
    else if (key === 'text') node.textContent = String(value);
    else if (key === 'html') node.innerHTML = String(value); // caller must pass sanitized HTML only
    else if (key === 'dataset' && typeof value === 'object') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'value' && 'value' in node) node.value = String(value);
    else if (key === 'checked' || key === 'disabled' || key === 'required' || key === 'selected' || key === 'multiple') {
      if (value) node[key] = true;
    } else node.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="m20 6-11 11-5-5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0"/><path d="M16 5a3.5 3.5 0 0 1 0 7M18 20a6 6 0 0 0 4-5"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19a2 2 0 0 1 2-2h13"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M4.9 4.9l2.1 2.1m10 10 2.1 2.1M2 12h3m14 0h3M4.9 19.1 7 17m10-10 2.1-2.1"/>',
  shield: '<path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z"/>',
  chart: '<path d="M4 20V10m6 10V4m6 16v-7m4 7V7"/>',
  flag: '<path d="M5 21V4m0 1h13l-2 4 2 4H5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  log: '<path d="M8 3h8a2 2 0 0 1 2 2v16l-6-3-6 3V5a2 2 0 0 1 2-2z"/><path d="M9 9h6M9 13h4"/>',
  alert: '<path d="M12 3 2 20h20z"/><path d="M12 9v5m0 3h.01"/>',
  activity: '<path d="M2 12h4l3-8 4 16 3-8h6"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  arrowRight: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  arrowLeft: '<path d="M19 12H5m6 6-6-6 6-6"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  tag: '<path d="M3 11V4h7l11 11-7 7z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
  grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 17v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  spark: '<path d="m12 2 2 7 7 3-7 2-2 8-2-8-7-2 7-3z"/>',
  comment: '<path d="M21 12a8 8 0 0 1-8 8H7l-4 3V12a8 8 0 0 1 16 0z"/>',
  download: '<path d="M12 3v13m-5-5 5 5 5-5M4 20h16"/>',
};

export function icon(name, size = 18) {
  const span = document.createElement('span');
  span.className = 'icon';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ICONS.spark}</svg>`;
  return span;
}

let toastHost;
export function toast(message, type = 'info', duration = 4500) {
  toastHost ||= document.getElementById('toast-host') || document.body.appendChild(el('div', { id: 'toast-host', class: 'toast-host', role: 'status', 'aria-live': 'polite' }));
  const item = el('div', { class: `toast toast--${type}` },
    icon(type === 'error' ? 'alert' : type === 'success' ? 'check' : 'spark', 16),
    el('span', { text: message }),
    el('button', { class: 'toast__close', type: 'button', 'aria-label': 'Dismiss', onclick: () => item.remove() }, icon('close', 14))
  );
  toastHost.appendChild(item);
  if (duration > 0) setTimeout(() => item.remove(), duration);
  return item;
}

export function skeleton(count = 3, variant = 'card') {
  return el('div', { class: `skeleton-grid skeleton-grid--${variant}`, 'aria-hidden': 'true' },
    ...Array.from({ length: count }, () => el('div', { class: `skeleton skeleton--${variant}` }))
  );
}

export function emptyState({ title = 'Nothing here yet', description = '', action = null, iconName = 'spark' } = {}) {
  return el('div', { class: 'empty-state' },
    el('div', { class: 'empty-state__icon' }, icon(iconName, 28)),
    el('h3', { text: title }),
    description ? el('p', { text: description }) : null,
    action
  );
}

export function errorState({ message = 'Something went wrong.', onRetry = null } = {}) {
  return el('div', { class: 'error-state', role: 'alert' },
    el('div', { class: 'error-state__icon' }, icon('alert', 26)),
    el('h3', { text: 'Could not load this section' }),
    el('p', { text: message }),
    onRetry ? el('button', { class: 'btn btn--primary', type: 'button', onclick: onRetry }, 'Try again') : null
  );
}

export function renderInto(target, nodes) {
  if (!target) return;
  target.replaceChildren();
  const list = Array.isArray(nodes) ? nodes : [nodes];
  for (const node of list) {
    if (node === null || node === undefined) continue;
    target.appendChild(node instanceof Node ? node : document.createTextNode(String(node)));
  }
}

let modalHost;
export function modal({ title, content, actions = [], size = 'md', onClose = null } = {}) {
  modalHost ||= document.getElementById('modal-host') || document.body.appendChild(el('div', { id: 'modal-host' }));
  const close = () => {
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
    onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const backdrop = el('div', { class: 'modal-backdrop', onclick: (e) => { if (e.target === backdrop) close(); } },
    el('div', { class: `modal modal--${size}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' },
      el('div', { class: 'modal__head' },
        el('h2', { class: 'modal__title', text: title || '' }),
        el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: close }, icon('close', 18))
      ),
      el('div', { class: 'modal__body' }, content),
      actions.length ? el('div', { class: 'modal__foot' }, ...actions) : null
    )
  );
  modalHost.appendChild(backdrop);
  document.addEventListener('keydown', onKey);
  return { close, element: backdrop };
}

export function confirmDialog({ title = 'Are you sure?', message = '', confirmLabel = 'Confirm', danger = true } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value, instance) => { if (!settled) { settled = true; resolve(value); } instance.close(); };
    const instance = modal({
      title,
      content: el('p', { class: 'muted', text: message }),
      actions: [
        el('button', { class: 'btn btn--ghost', type: 'button', onclick: () => finish(false, instance) }, 'Cancel'),
        el('button', { class: `btn ${danger ? 'btn--danger' : 'btn--primary'}`, type: 'button', onclick: () => finish(true, instance) }, confirmLabel),
      ],
      onClose: () => { if (!settled) { settled = true; resolve(false); } },
    });
  });
}

/** Form helper: submits via async handler, shows button loading & inline error. */
export function handleForm(form, handler, errorTarget = null) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    const errBox = errorTarget || form.querySelector('.form-error');
    if (errBox) errBox.replaceChildren();
    if (submit) { submit.disabled = true; submit.dataset.originalText ||= submit.textContent; submit.textContent = 'Working…'; }
    try {
      const data = Object.fromEntries(new FormData(form).entries());
      await handler(data, form);
    } catch (error) {
      const message = error?.message || 'Request failed. Please try again.';
      if (errBox) { errBox.replaceChildren(el('div', { class: 'alert alert--error', role: 'alert', text: message })); }
      else toast(message, 'error');
    } finally {
      if (submit) { submit.disabled = false; submit.textContent = submit.dataset.originalText; }
    }
  });
}

export function setSeo({ title, description, image = '', type = 'website', url = '' } = {}) {
  const siteName = document.querySelector('meta[name="application-name"]')?.content || '';
  document.title = title && title.toLowerCase() !== siteName.toLowerCase() ? `${title} · ${siteName}` : siteName;
  const setMeta = (selector, attr, key, value) => {
    let tag = document.querySelector(selector);
    if (!tag) { tag = document.createElement('meta'); tag.setAttribute(key, value === undefined ? '' : value); document.head.appendChild(tag); }
    if (value) tag.setAttribute('content', value); else tag.remove();
  };
  setMeta('meta[name="description"]', 'name', 'description', description);
  setMeta('meta[property="og:title"]', 'property', 'og:title', title || siteName);
  setMeta('meta[property="og:description"]', 'property', 'og:description', description);
  setMeta('meta[property="og:type"]', 'property', 'og:type', type);
  setMeta('meta[property="og:url"]', 'property', 'og:url', url || location.href.split('#')[0]);
  setMeta('meta[property="og:image"]', 'property', 'og:image', safeUrl(image) || '');
  let canonical = document.querySelector('link[rel="canonical"]');
  if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.appendChild(canonical); }
  canonical.href = url || location.href.split('#')[0];
}

export function setJsonLd(data) {
  let tag = document.getElementById('json-ld');
  if (!tag) { tag = el('script', { id: 'json-ld', type: 'application/ld+json' }); document.head.appendChild(tag); }
  tag.textContent = JSON.stringify(data);
}

export function badge(text, variant = 'default') {
  return el('span', { class: `badge badge--${variant}`, text });
}

export function avatar(profile, size = 'md') {
  const url = safeUrl(profile?.avatar_url);
  if (url) return el('img', { class: `avatar avatar--${size}`, src: url, alt: profile?.display_name || 'User avatar', loading: 'lazy' });
  const text = (profile?.display_name || profile?.username || '?').trim().slice(0, 2).toUpperCase();
  return el('span', { class: `avatar avatar--${size} avatar--fallback`, text, 'aria-hidden': 'true' });
}

export function formatError(error) {
  if (!error) return 'Unknown error';
  if (typeof error === 'string') return error;
  return error.message || error.error_description || error.code || 'Request failed';
}
