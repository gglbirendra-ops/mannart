import {
  escapeHtml, safeUrl, slugify, formatBytes, formatNumber, truncate,
  validateEmail, validatePassword, isValidUuid, parseMarkdown, getQueryParams, initials,
} from '../assets/js/utils.js';
import { el, icon, emptyState, errorState, badge, formatError, toast } from '../assets/js/ui.js';
import { describe, test, assert, assertEqual, assertDeep } from './runner.js';

export function runUnitTests() {
  describe('Security: escaping & URL sanitization', () => {
    test('escapeHtml neutralizes script injection', () => {
      assertEqual(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    });
    test('safeUrl blocks javascript:, data:, and protocol-relative URLs', () => {
      assertEqual(safeUrl('javascript:alert(1)'), '');
      assertEqual(safeUrl('data:text/html,<script>'), '');
      assertEqual(safeUrl('//evil.example.com'), '');
      assertEqual(safeUrl('https://example.com/path'), 'https://example.com/path');
      assertEqual(safeUrl('/p/my-post'), '/p/my-post');
    });
    test('parseMarkdown escapes raw HTML and blocks dangerous links', () => {
      const md = parseMarkdown('<img src=x onerror=alert(1)>\n\n[click](javascript:alert(1))\n\n**bold** and `code`');
      assert(!md.includes('<img src=x'), 'raw HTML must be escaped');
      assert(!md.includes('javascript:'), 'javascript link must be stripped');
      assert(md.includes('<strong>bold</strong>'), 'bold should render');
      assert(md.includes('<code>code</code>'), 'inline code should render');
    });
    test('parseMarkdown renders headings, lists, quotes and fenced code', () => {
      const md = parseMarkdown('## Title\n\n- One\n- Two\n\n> Quote\n\n```\nconst x = 1 < 2;\n```');
      assert(md.includes('<h3>Title</h3>'));
      assert(md.includes('<ul><li>One</li><li>Two</li></ul>'));
      assert(md.includes('<blockquote>'));
      assert(md.includes('1 &lt; 2'));
    });
    test('el() inserts text safely, never HTML', () => {
      const node = el('p', { text: '<img src=x onerror=alert(1)>' });
      assertEqual(node.textContent, '<img src=x onerror=alert(1)>');
      assertEqual(node.querySelector('img'), null);
    });
  });

  describe('Utilities & formatting', () => {
    test('slugify produces clean URL slugs', () => {
      assertEqual(slugify('  Hello, World! 2026 — Édition '), 'hello-world-2026-edition');
      assertEqual(slugify('!!!'), 'item');
    });
    test('validateEmail and validatePassword', () => {
      assert(validateEmail('admin@example.com'));
      assert(!validateEmail('bad@'));
      assert(validatePassword('StrongPass1'));
      assert(!validatePassword('short'));
      assert(!validatePassword('nodigitshere'));
    });
    test('formatBytes, formatNumber, truncate, initials', () => {
      assertEqual(formatBytes(1536), '1.5 KB');
      assertEqual(formatNumber(12345), '12,345');
      assertEqual(truncate('abcdefghij', 6), 'abcde…');
      assertEqual(initials('Ada Lovelace'), 'AL');
    });
    test('isValidUuid validates RFC4122 ids', () => {
      assert(isValidUuid('123e4567-e89b-42d3-a456-426614174000'));
      assert(!isValidUuid('not-a-uuid'));
    });
    test('getQueryParams parses URL state', () => {
      assertDeep(getQueryParams('?q=dark&page=2'), { q: 'dark', page: '2' });
    });
  });

  describe('UI primitives', () => {
    test('icon, badge, emptyState, errorState and formatError work', () => {
      const svg = icon('shield');
      assert(svg.querySelector('svg'));
      assertEqual(badge('Published', 'success').textContent, 'Published');
      assert(emptyState({ title: 'No items' }).textContent.includes('No items'));
      assert(errorState({ message: 'Network down' }).textContent.includes('Network down'));
      assertEqual(formatError({ message: 'Denied' }), 'Denied');
    });
    test('toast renders into toast host and can be dismissed', () => {
      document.body.insertAdjacentHTML('beforeend', '<div id="toast-host"></div>');
      const item = toast('Saved', 'success', 0);
      assertEqual(item.textContent.includes('Saved'), true);
      item.remove();
    });
  });
}
