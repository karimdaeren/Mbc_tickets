import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { JSDOM } from 'jsdom';

import { isFree, journeyFromUrl, routesUrl } from '../src/config.ts';
import { DRIVER_JS } from '../src/flow/driver.ts';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => readFileSync(join(here, 'fixtures', name), 'utf8');

type Answer = { id: number; ok: boolean; value?: any; error?: string };

/**
 * Loads a page fragment, injects the real driver, and returns a `run` that resolves with
 * what the driver posts back. jsdom lays nothing out, so every box would measure zero and
 * the driver would call it invisible: give elements a size first.
 */
function page(html: string) {
  const dom = new JSDOM(`<body>${html}</body>`, { runScripts: 'outside-only', pretendToBeVisual: true });
  const win = dom.window as any;
  win.Element.prototype.getBoundingClientRect = () => ({ width: 120, height: 24, top: 0, left: 0, right: 120, bottom: 24 });

  const answers: Answer[] = [];
  const waiters = new Map<number, (a: Answer) => void>();
  win.ReactNativeWebView = {
    postMessage(raw: string) {
      const msg = JSON.parse(raw);
      if (msg.event) return;
      answers.push(msg);
      waiters.get(msg.id)?.(msg);
    },
  };
  win.eval(DRIVER_JS);

  let id = 0;
  const run = (cmd: Record<string, unknown>) =>
    new Promise<Answer>((resolve) => {
      const next = ++id;
      waiters.set(next, resolve);
      win.__mbc.run({ ...cmd, id: next, timeoutMs: cmd.timeoutMs ?? 400 });
    });

  return { win, run, answers };
}

test('clicks a button by the text a human reads', async () => {
  const { win, run } = page(fixture('login-form.html'));
  let clicked = false;
  win.document.getElementById('signInBtn').addEventListener('click', () => (clicked = true));

  const res = await run({ op: 'click', text: 'Se connecter' });

  assert.equal(res.ok, true);
  assert.equal(clicked, true);
});

test('fills a field found by its label', async () => {
  const { win, run } = page(fixture('login-form.html'));

  const res = await run({ op: 'fill', field: 'Email', value: 'someone@example.com' });

  assert.equal(res.ok, true);
  assert.equal(win.document.getElementById('loginEmail').value, 'someone@example.com');
});

test('fills a field found by its placeholder', async () => {
  const { win, run } = page(fixture('search-form.html'));

  const res = await run({ op: 'fill', field: 'Départ', value: 'Morges' });

  assert.equal(res.ok, true);
  assert.equal(win.document.getElementById('departureInput').value, 'Morges');
});

test('reports a missing control instead of hanging', async () => {
  const { run } = page(fixture('login-form.html'));

  const res = await run({ op: 'click', text: 'Acheter un billet' });

  assert.equal(res.ok, false);
  assert.equal(res.error, 'timeout');
});

test('waits for text that is already there', async () => {
  const { run } = page(fixture('login-form.html'));

  assert.equal((await run({ op: 'waitFor', text: 'Mot de passe' })).ok, true);
});

test('reads the amounts shown on the page', async () => {
  const { run } = page('<p>Carte journalière CHF 8.60</p><p>Total CHF 0.00</p>');

  const res = await run({ op: 'amounts' });

  assert.deepEqual(res.value, ['CHF 8.60', 'CHF 0.00']);
});

test('only calls a checkout free when the last amount is zero', () => {
  assert.equal(isFree(['CHF 8.60', 'CHF 0.00']), true);
  assert.equal(isFree(['CHF 0.00', 'CHF 8.60']), false);
  assert.equal(isFree([]), false);
});

test('a saved journey survives the round trip through a URL', () => {
  const journey = {
    origin: 'Morges, gare',
    originDidokId: '8501120',
    destination: 'Bière, gare',
    destinationDidokId: '8501121',
  };

  assert.deepEqual(journeyFromUrl(routesUrl(journey)), journey);
  assert.equal(journeyFromUrl('https://m.mbc.ch/account/tickets'), null);
  assert.equal(journeyFromUrl('https://m.mbc.ch/schedules/routes/?origin=Morges'), null);
});
