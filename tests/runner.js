import { runUnitTests } from './unit.test.js';
import { runIntegrationTests } from './integration.test.js';

const suites = [];
let currentSuite = null;

export function describe(name, fn) {
  currentSuite = { name, tests: [] };
  suites.push(currentSuite);
  fn();
  currentSuite = null;
}

export function test(name, fn) {
  currentSuite.tests.push({ name, fn });
}

export function assert(condition, message = 'Assertion failed') {
  if (!condition) throw new Error(message);
}

export function assertEqual(actual, expected, message = '') {
  if (actual !== expected) throw new Error(`${message ? `${message}: ` : ''}expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

export function assertDeep(actual, expected, message = '') {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message ? `${message}: ` : ''}expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

export async function assertThrows(fn, message = 'Expected an error') {
  try { await fn(); } catch { return; }
  throw new Error(message);
}

const summaryEl = document.getElementById('test-summary');
const resultsEl = document.getElementById('test-results');

runUnitTests();
runIntegrationTests();

let passed = 0;
const failures = [];

for (const suite of suites) {
  const section = document.createElement('section');
  section.className = 'card';
  section.style.padding = '18px';
  const heading = document.createElement('h2');
  heading.textContent = suite.name;
  section.appendChild(heading);
  const list = document.createElement('div');
  list.className = 'stack';
  section.appendChild(list);

  for (const t of suite.tests) {
    const row = document.createElement('div');
    row.className = 'row';
    row.style.justifyContent = 'space-between';
    row.style.gap = '12px';
    row.style.padding = '8px 0';
    row.style.borderTop = '1px solid var(--border)';
    try {
      await t.fn();
      passed += 1;
      row.innerHTML = `<span>${t.name.replace(/[<>&]/g, '')}</span><span class="badge badge--success">PASS</span>`;
    } catch (error) {
      failures.push(`${suite.name} › ${t.name}: ${error.message}`);
      row.innerHTML = `<span>${t.name.replace(/[<>&]/g, '')}</span><span class="badge badge--danger">FAIL</span>`;
      const detail = document.createElement('pre');
      detail.className = 'code-block';
      detail.textContent = error.stack || error.message;
      row.appendChild(detail);
    }
    list.appendChild(row);
  }
  resultsEl.appendChild(section);
}

const total = passed + failures.length;
summaryEl.innerHTML = `<strong>${passed}/${total} passed</strong> · ${failures.length ? `${failures.length} failed` : 'All green'}`;
window.__TEST_RESULTS__ = { passed, total, failed: failures.length, failures };
