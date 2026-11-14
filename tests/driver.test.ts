import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { JSDOM } from 'jsdom';

import { isFree, isRoutesUrl, isSwissPassPrompt, journeyFromUrl, routesUrl } from '../src/config.ts';
import { DRIVER_JS } from '../src/flow/driver.ts';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => readFileSync(join(here, 'fixtures', name), 'utf8');

type Answer = { id: number; ok: boolean; value?: any; error?: string };

/** The driver watches the address on an interval, which keeps a window alive until closed. */
const windows: { close(): void }[] = [];
after(() => windows.forEach((w) => w.close()));

/**
 * Loads a page fragment, injects the real driver, and returns a `run` that resolves with
 * what the driver posts back. jsdom lays nothing out, so every box would measure zero and
 * the driver would call it invisible: give elements a size first.
 */
function page(html: string) {
  const dom = new JSDOM(`<body>${html}</body>`, { runScripts: 'outside-only', pretendToBeVisual: true });
  const win = dom.window as any;
  windows.push(win);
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

test('never clicks the purchase link that every page repeats in its footer', async () => {
  const { win, run } = page('<main><p>Départ 22:55</p></main><footer><a href="/billets-et-abos">Acheter un billet ou abonnement</a></footer>');
  let clicked = false;
  win.document.querySelector('footer a').addEventListener('click', (e: Event) => {
    e.preventDefault();
    clicked = true;
  });

  const res = await run({ op: 'click', text: 'Acheter un billet' });

  assert.equal(res.ok, false);
  assert.equal(clicked, false);
});

test('clicks a timetable row, which has only times to match, by its class', async () => {
  const { win, run } = page(
    '<div class="route-block" role="button"><span>Départ</span><h6>23:04</h6></div>' +
      '<div class="route-block" role="button"><span>Départ</span><h6>23:24</h6></div>',
  );
  const clicked: string[] = [];
  win.document.querySelectorAll('.route-block').forEach((row: any) =>
    row.addEventListener('click', () => clicked.push(row.querySelector('h6').textContent)),
  );

  const res = await run({ op: 'click', selector: '.route-block' });

  assert.equal(res.ok, true);
  assert.deepEqual(clicked, ['23:04']);
});

/** The traveller screen of the checkout, as seen on the live site. */
const TRAVELLER_FORM = `
  <label for="fn">Prénom</label><input type="text" id="fn" name="travelers.0.firstName">
  <label for="ln">Nom</label><input type="text" id="ln" name="travelers.0.lastName">
  <label for="hf">Tarif</label><input type="checkbox" id="hf" name="travelers.0.halfFare"><label for="hf">Demi-tarif</label>
  <input type="radio" id="ow" name="oneWay" value="yes" checked><label for="ow">Aller simple</label>
  <input type="radio" id="day" name="oneWay" value="day"><label for="day">Carte Journalière</label>`;

test('sets the half-fare box without unticking one that is already ticked', async () => {
  const { win, run } = page(TRAVELLER_FORM);
  const box = win.document.getElementById('hf');

  assert.equal((await run({ op: 'check', field: 'halfFare', checked: true })).ok, true);
  assert.equal(box.checked, true);
  assert.equal((await run({ op: 'check', field: 'halfFare', checked: true })).ok, true);
  assert.equal(box.checked, true);
  assert.equal((await run({ op: 'check', field: 'halfFare', checked: false })).ok, true);
  assert.equal(box.checked, false);
});

test('picks the day pass radio by its label', async () => {
  const { win, run } = page(TRAVELLER_FORM);

  assert.equal((await run({ op: 'check', field: 'Carte Journalière' })).ok, true);
  assert.equal(win.document.getElementById('day').checked, true);
  assert.equal(win.document.getElementById('ow').checked, false);
});

test('fills first and last name into their own fields', async () => {
  const { win, run } = page(TRAVELLER_FORM);

  await run({ op: 'fill', field: 'firstName', value: 'Karim' });
  await run({ op: 'fill', field: 'lastName', value: 'Daeren' });

  assert.equal(win.document.getElementById('fn').value, 'Karim');
  assert.equal(win.document.getElementById('ln').value, 'Daeren');
});

test('reads prices written number first, and puts the payment Total last', async () => {
  const { run } = page(`
    <div class="payment-totals">
      <div class="payment-totals--row total-item"><span><h5>Total</h5></span><strong>0.00 CHF</strong></div>
      <div class="payment-totals--row"><span>Sous total</span><strong>9.80 CHF</strong></div>
      <div class="payment-totals--row"><span>Rabais code promo</span><strong>-9.80 CHF</strong></div>
    </div>`);

  const res = await run({ op: 'amounts' });

  assert.equal(res.ok, true);
  assert.equal(res.value[res.value.length - 1], '0.00 CHF');
  assert.equal(isFree(res.value), true);
});

test('takes the ticket QR, not the first image on the page', async () => {
  const { run } = page(`
    <img src="https://www.mbc.ch/logo.png" alt="MBC">
    <div class="ticket-qrcode"><div class="qr-code--image"><div class="qr-code--image">
      <img src="data:image/png;base64,iVBORw0KGgo=" alt="123456789" class="w-100">
    </div></div></div>`);

  const res = await run({ op: 'qr' });

  assert.equal(res.ok, true);
  assert.deepEqual(res.value, { kind: 'image', data: 'data:image/png;base64,iVBORw0KGgo=' });
});

test('on the tickets page, takes the valid day pass over a subscription and an old day pass', async () => {
  const card = (product: string, qr: string, extra = '') => `
    <div class="qr-ticket--item ${extra}">
      <div class="ticket-item--header collapsed"><div class="ticket-type"><span>Mobilis ${product}</span></div></div>
      <div class="ticket-item--contents"><div class="collapse ticket-collapse">
        <div class="ticket-qrcode"><div class="qr-code--image"><div class="qr-code--image">
          <img src="data:image/png;base64,${qr}" alt="id" class="w-100">
        </div></div></div>
      </div></div>
    </div>`;
  const { run } = page(
    card('Abonnement mensuel', 'SUBSCRIPTION') +
      card('Carte journalière', 'TODAY') +
      `<div class="collapse" id="collapseExpired">${card('Carte journalière', 'LAST_WEEK', 'expired')}</div>`,
  );

  const res = await run({ op: 'qr' });

  assert.deepEqual(res.value, { kind: 'image', data: 'data:image/png;base64,TODAY' });
});

test('follows "Mes voyages" once when the success page shows it instead of the ticket', async () => {
  const { win, run } = page('<h2>Paiement validé</h2><a href="#" id="trips">Mes voyages</a>');
  let clicks = 0;
  win.document.getElementById('trips').addEventListener('click', (e: Event) => {
    e.preventDefault();
    clicks++;
    win.document.body.innerHTML =
      '<div class="qr-ticket--item"><span>Mobilis Carte journalière</span>' +
      '<div class="ticket-qrcode"><img src="data:image/png;base64,BOUGHT"></div></div>';
  });

  const res = await run({ op: 'qr', text: 'Mes voyages', timeoutMs: 2000 });

  assert.equal(clicks, 1);
  assert.deepEqual(res.value, { kind: 'image', data: 'data:image/png;base64,BOUGHT' });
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
  assert.equal(isFree(['9.80 CHF', '0.00 CHF']), true);
  assert.equal(isFree(['9.80 CHF', '10.00 CHF']), false);
  assert.equal(isFree(['9.80 CHF']), false);
  assert.equal(isFree(['-9.80 CHF']), false);
});

/** Loads the driver on a given URL with a stubbed session endpoint, and returns what it posts. */
function sessionEvents(url: string, answer: unknown) {
  const dom = new JSDOM('<body></body>', { url, runScripts: 'outside-only' });
  const win = dom.window as any;
  const events: any[] = [];
  const asked: string[] = [];
  win.ReactNativeWebView = { postMessage: (raw: string) => events.push(JSON.parse(raw)) };
  win.fetch = async (path: string) => {
    asked.push(path);
    return { ok: true, json: async () => answer };
  };
  win.eval(DRIVER_JS);
  return new Promise<{ events: any[]; asked: string[] }>((resolve) =>
    setTimeout(() => {
      win.close();
      resolve({ events, asked });
    }, 20),
  );
}

test('tells the app when the mbc.ch session is logged in', async () => {
  const { events } = await sessionEvents('https://www.mbc.ch/', { user: { name: 'Karim' } });

  assert.deepEqual(events.find((e) => e.event === 'session'), { event: 'session', loggedIn: true, name: 'Karim' });
});

test('tells the app when the mbc.ch session is logged out', async () => {
  const { events } = await sessionEvents('https://www.mbc.ch/', null);

  assert.deepEqual(events.find((e) => e.event === 'session'), { event: 'session', loggedIn: false, name: '' });
});

test('does not ask for a session on the SwissPass pages', async () => {
  const { events, asked } = await sessionEvents('https://login.swisspass.ch/', null);

  assert.deepEqual(asked, []);
  assert.equal(events.some((e) => e.event === 'session'), false);
});

test('tells the app when the site changes the address without loading a page', async () => {
  const dom = new JSDOM('<body></body>', { url: 'https://www.mbc.ch/', runScripts: 'outside-only' });
  const win = dom.window as any;
  const events: any[] = [];
  win.ReactNativeWebView = { postMessage: (raw: string) => events.push(JSON.parse(raw)) };
  win.eval(DRIVER_JS);

  win.history.pushState({}, '', '/directions?origin=Morges');
  win.close();

  assert.deepEqual(events.find((e) => e.event === 'url'), {
    event: 'url',
    url: 'https://www.mbc.ch/directions?origin=Morges',
  });
});

test('signs back in through SwissPass with the CSRF token, like the site button', async () => {
  const dom = new JSDOM('<body></body>', { url: 'https://www.mbc.ch/', runScripts: 'outside-only' });
  const win = dom.window as any;
  windows.push(win);
  const answers: any[] = [];
  win.ReactNativeWebView = { postMessage: (raw: string) => answers.push(JSON.parse(raw)) };
  win.fetch = async (path: string) => ({
    ok: true,
    json: async () => (path === '/api/auth/csrf' ? { csrfToken: 'TOKEN' } : null),
  });
  let submitted: any = null;
  win.HTMLFormElement.prototype.submit = function () {
    submitted = this;
  };
  win.eval(DRIVER_JS);

  win.__mbc.run({ op: 'signIn', id: 1, timeoutMs: 400 });
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(answers.find((a) => a.id === 1)?.ok, true);
  assert.equal(submitted.method.toUpperCase(), 'POST');
  assert.equal(submitted.action, 'https://www.mbc.ch/api/auth/signin/swisspass');
  assert.equal(submitted.elements.csrfToken.value, 'TOKEN');
  assert.equal(submitted.elements.callbackUrl.value, 'https://www.mbc.ch/');
});

test('does not try to sign in from a page that is not mbc.ch', async () => {
  const { run } = page('<p>SwissPass</p>');

  const res = await run({ op: 'signIn' });

  assert.equal(res.ok, false);
});

test('a saved journey survives the round trip through a URL', () => {
  const journey = {
    origin: 'Morges, gare',
    originDidokId: '8501120',
    destination: 'Bière, gare',
    destinationDidokId: '8501121',
  };

  assert.deepEqual(journeyFromUrl(routesUrl(journey)), journey);
  assert.match(routesUrl(journey), /^https:\/\/www\.mbc\.ch\/directions\?/);
  assert.equal(journeyFromUrl('https://www.mbc.ch/account/tickets'), null);
  assert.equal(journeyFromUrl('https://www.mbc.ch/directions?origin=Morges'), null);
});

test('reads the journey from the address the search form really goes to', () => {
  const url =
    'https://www.mbc.ch/directions?origin=Morges%2C+gare&originDidokId=8501120&originLatitude=&originLongitude=' +
    '&destination=Bi%C3%A8re%2C+gare&destinationDidokId=8501121&destinationLatitude=&destinationLongitude=' +
    '&viaDidokId=&viaLatitude=&viaLongitude=&timeMode=LEAVE_NOW';

  assert.deepEqual(journeyFromUrl(url), {
    origin: 'Morges, gare',
    originDidokId: '8501120',
    destination: 'Bière, gare',
    destinationDidokId: '8501121',
  });
  assert.equal(isRoutesUrl('https://www.mbc.ch/directions?origin=Morges'), true);
  assert.equal(isRoutesUrl('https://www.mbc.ch/directions-info'), false);
});

test('isSwissPassPrompt: the steps that wait for the user, not the authorize page', () => {
  const flow = 'https://login.swisspass.ch/v3/oevlogin/ui/app/auth/flow/sp-login-pwless-rem-passkeys/';
  assert.ok(isSwissPassPrompt(flow + 'username'));
  assert.ok(isSwissPassPrompt(flow + 'fido'));
  assert.ok(isSwissPassPrompt(flow + 'email/otp'));
  assert.ok(!isSwissPassPrompt(
    'https://login.swisspass.ch/v3/oevlogin/ui/app/auth/oauth2/authorization-servers/mbc_pwa/authorize?response_type=code&__cf_chl_tk=x',
  ));
  assert.ok(!isSwissPassPrompt('https://www.mbc.ch/'));
});
