/**
 * The in-page agent. This string is injected into the WebView on every page load and
 * exposes `window.__mbc.run(command)`. It answers on `window.ReactNativeWebView.postMessage`.
 *
 * It matches elements by the text a human sees, never by CSS class: mbc.ch is a Next.js
 * build whose class names are hashed and change on every deploy, while the French labels
 * are stable.
 */
export const DRIVER_JS = `
(function () {
  if (window.__mbc) { return; }

  var POLL_MS = 200;

  function post(msg) {
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify(msg));
    }
  }

  function norm(s) {
    return (s || '')
      .normalize('NFD')
      .replace(/[\\u0300-\\u036f]/g, '')
      .replace(/\\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function visible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    var r = el.getBoundingClientRect();
    if (!r.width && !r.height) return false;
    var s = window.getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none';
  }

  function textOf(el) {
    return norm(el.innerText || el.textContent || '');
  }

  /**
   * The site's menu and footer repeat purchase words on every page: the footer's "Acheter un
   * billet ou abonnement" goes to a generic info page. Steps never target them.
   */
  var CHROME = 'header, nav, footer, [role="navigation"], [role="contentinfo"], [role="banner"]';
  function inChrome(el) {
    return !!(el.closest && el.closest(CHROME));
  }

  var CLICKABLE = 'button, a, [role="button"], [role="link"], input[type="submit"], input[type="radio"], input[type="checkbox"], label, summary';

  /** Smallest visible clickable element whose text contains the wanted text. */
  function findClickable(want) {
    var w = norm(want);
    if (!w) return null;
    var hits = [];
    var nodes = document.querySelectorAll(CLICKABLE);
    for (var i = 0; i < nodes.length; i++) {
      if (visible(nodes[i]) && !inChrome(nodes[i]) && textOf(nodes[i]).indexOf(w) !== -1) hits.push(nodes[i]);
    }
    hits.sort(function (a, b) { return textOf(a).length - textOf(b).length; });
    return hits[0] || null;
  }

  /**
   * First visible match for a CSS selector. Only for controls with no text to match on, like
   * the timetable rows, whose text is just times. Their BEM class names are not hashed.
   */
  function findSelector(selector) {
    var nodes = document.querySelectorAll(selector);
    for (var i = 0; i < nodes.length; i++) {
      if (visible(nodes[i]) && !inChrome(nodes[i])) return nodes[i];
    }
    return null;
  }

  /** Deepest visible element carrying the wanted text, used for "is this page here yet". */
  function findText(want) {
    var w = norm(want);
    if (!w) return null;
    var nodes = document.querySelectorAll('body *');
    var best = null;
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!visible(el) || inChrome(el)) continue;
      if (textOf(el).indexOf(w) === -1) continue;
      if (!best || textOf(el).length < textOf(best).length) best = el;
    }
    return best;
  }

  /** True when the field's label, placeholder, aria-label, name or id contains the wanted text. */
  function fieldMatches(f, w) {
    var names = [f.getAttribute('placeholder'), f.getAttribute('aria-label'), f.getAttribute('name'), f.id];
    if (f.labels) {
      for (var k = 0; k < f.labels.length; k++) names.push(f.labels[k].innerText || f.labels[k].textContent);
    }
    for (var j = 0; j < names.length; j++) {
      if (names[j] && norm(names[j]).indexOf(w) !== -1) return true;
    }
    return false;
  }

  /** Text input matched on its label, placeholder, aria-label, name or id. */
  function findField(want) {
    var w = norm(want);
    var fields = document.querySelectorAll('input, textarea, select');
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      if (!visible(f) || f.type === 'checkbox' || f.type === 'radio') continue;
      if (fieldMatches(f, w)) return f;
    }
    return null;
  }

  /**
   * Checkbox or radio matched like a field. Not required to be visible: the checkout styles
   * them as hidden inputs behind their labels, and clicking the input still reaches React.
   */
  function findToggle(want) {
    var w = norm(want);
    var fields = document.querySelectorAll('input[type="checkbox"], input[type="radio"]');
    for (var i = 0; i < fields.length; i++) {
      if (!inChrome(fields[i]) && fieldMatches(fields[i], w)) return fields[i];
    }
    return null;
  }

  /** React ignores el.value = x, so go through the prototype setter and fire the events. */
  function setValue(el, value) {
    var proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    var desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) { desc.set.call(el, value); } else { el.value = value; }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /** A price either way round: "CHF 9.80" or "9.80 CHF", the order the checkout uses. */
  var PRICE = /(?:chf|fr\\.)\\s*-?[0-9]+[.,][0-9]{2}|-?[0-9]+[.,][0-9]{2}\\s*(?:chf|fr\\.)/gi;

  function pricesIn(el) {
    var text = el ? (el.innerText || el.textContent || '') : '';
    return (text.match(PRICE) || []).map(function (s) { return s.replace(/\\s+/g, ' ').trim(); });
  }

  /**
   * Amounts shown on the page, so the caller can refuse to pay when the promo did not apply.
   * The payment page's "Total" row is added last, so it is the one the caller checks.
   */
  function amounts() {
    var found = pricesIn(document.body);
    var total = pricesIn(document.querySelector('.payment-totals--row.total-item'));
    if (total.length) found.push(total[total.length - 1]);
    return found;
  }

  /** The ticket QR, as something that can be shown again with no network. */
  function qr() {
    // /account/tickets lists every valid ticket as a .qr-ticket--item card, a subscription
    // included, each with a base64 PNG in .ticket-qrcode (present even while folded). Take a
    // day pass that has not expired; any ticket QR only when no card says what it is.
    var cards = document.querySelectorAll('.qr-ticket--item');
    var fallback = null;
    for (var k = 0; k < cards.length; k++) {
      var card = cards[k];
      if (card.classList.contains('expired') || card.closest('#collapseExpired')) continue;
      var img = card.querySelector('.ticket-qrcode img');
      if (!img || img.src.indexOf('data:') !== 0) continue;
      if (textOf(card).indexOf('carte journaliere') !== -1) return { kind: 'image', data: img.src };
      if (!fallback) fallback = img.src;
    }
    if (fallback) return { kind: 'image', data: fallback };
    var ticketImg = document.querySelector('.ticket-qrcode img');
    if (ticketImg && ticketImg.src.indexOf('data:') === 0) return { kind: 'image', data: ticketImg.src };
    // A QR is square. Without that check a banner photo on any mbc.ch page passes for a ticket.
    function square(w, h) { return w > 40 && h > 40 && Math.abs(w - h) <= 0.1 * Math.max(w, h); }
    var canvas = document.querySelector('canvas');
    if (canvas && square(canvas.width, canvas.height)) {
      try { return { kind: 'image', data: canvas.toDataURL('image/png') }; } catch (e) { /* tainted */ }
    }
    var svg = document.querySelector('svg[class*="qr" i], svg[id*="qr" i], [class*="qr" i] svg');
    if (svg) {
      var xml = new XMLSerializer().serializeToString(svg);
      return { kind: 'svg', data: xml };
    }
    var imgs = document.querySelectorAll('img');
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      var hint = norm((img.getAttribute('alt') || '') + ' ' + (img.getAttribute('src') || '') + ' ' + (img.className || ''));
      if (!square(img.naturalWidth, img.naturalHeight)) continue;
      if (hint.indexOf('qr') === -1 && img.naturalWidth < 120) continue;
      if (img.src.indexOf('data:') === 0) return { kind: 'image', data: img.src };
      try {
        var c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        return { kind: 'image', data: c.toDataURL('image/png') };
      } catch (e) {
        return { kind: 'url', data: img.src };
      }
    }
    return null;
  }

  function onMbc() {
    return /(^|\\.)mbc\\.ch$/.test(location.hostname) && !!window.fetch;
  }

  /**
   * NextAuth answers null when logged out and { user } when logged in. Only asked on mbc.ch
   * itself: the SwissPass pages load this driver too, and have no such endpoint.
   */
  function checkSession() {
    if (!onMbc()) return;
    fetch('/api/auth/session', { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); })
      .then(function (s) {
        var user = s && s.user;
        post({ event: 'session', loggedIn: !!user, name: (user && user.name) || '' });
      })
      .catch(function () { /* unknown is not logged out: say nothing */ });
  }

  /**
   * Starts the SwissPass login the way the site's own button does: a POST with the CSRF token.
   * When SwissPass still has a session it answers straight back to mbc.ch, no password asked.
   */
  function signIn(done) {
    if (!onMbc()) return done({ ok: false, error: 'pas sur mbc.ch' });
    fetch('/api/auth/csrf', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var form = document.createElement('form');
        form.method = 'POST';
        form.action = '/api/auth/signin/swisspass';
        [['csrfToken', j.csrfToken], ['callbackUrl', location.origin + '/']].forEach(function (pair) {
          var input = document.createElement('input');
          input.type = 'hidden';
          input.name = pair[0];
          input.value = pair[1];
          form.appendChild(input);
        });
        document.body.appendChild(form);
        done({ ok: true });
        form.submit();
      })
      .catch(function (e) { done({ ok: false, error: String(e) }); });
  }

  /** Retry a lookup until it returns something truthy or the step times out. */
  function poll(fn, timeoutMs, done) {
    var deadline = Date.now() + (timeoutMs || 8000);
    (function attempt() {
      var hit = null;
      try { hit = fn(); } catch (e) { return done({ ok: false, error: String(e) }); }
      if (hit) return done({ ok: true, hit: hit });
      if (Date.now() > deadline) return done({ ok: false, error: 'timeout' });
      setTimeout(attempt, POLL_MS);
    })();
  }

  var ops = {
    waitFor: function (c, done) {
      poll(function () { return findText(c.text); }, c.timeoutMs, function (r) {
        done(r.ok ? { ok: true } : r);
      });
    },
    click: function (c, done) {
      poll(function () { return c.selector ? findSelector(c.selector) : findClickable(c.text); }, c.timeoutMs, function (r) {
        if (!r.ok) return done(r);
        if (r.hit.scrollIntoView) r.hit.scrollIntoView({ block: 'center' });
        r.hit.click();
        done({ ok: true });
      });
    },
    fill: function (c, done) {
      poll(function () { return findField(c.field); }, c.timeoutMs, function (r) {
        if (!r.ok) return done(r);
        setValue(r.hit, c.value);
        done({ ok: true });
      });
    },
    /** Sets a checkbox or radio to c.checked (default true). Clicks only when it differs. */
    check: function (c, done) {
      poll(function () { return findToggle(c.field); }, c.timeoutMs, function (r) {
        if (!r.ok) return done(r);
        var want = c.checked !== false;
        if (r.hit.checked !== want) r.hit.click();
        done(r.hit.checked === want ? { ok: true } : { ok: false, error: 'la case ne change pas' });
      });
    },
    /** Asks again whether mbc.ch is logged in. The answer comes as a session event. */
    session: function (c, done) {
      checkSession();
      done({ ok: true });
    },
    signIn: function (c, done) {
      signIn(done);
    },
    exists: function (c, done) {
      done({ ok: true, value: !!(findText(c.text) || findClickable(c.text)) });
    },
    amounts: function (c, done) {
      done({ ok: true, value: amounts() });
    },
    /**
     * Waits for a ticket QR. With c.text, a link on the way to the ticket (the success page's
     * "Mes voyages") is followed once, the moment it shows, and the wait goes on.
     */
    qr: function (c, done) {
      var followed = false;
      poll(function () {
        var hit = qr();
        if (!hit && c.text && !followed) {
          var link = findClickable(c.text);
          if (link) { followed = true; link.click(); }
        }
        return hit;
      }, c.timeoutMs, function (r) {
        done(r.ok ? { ok: true, value: r.hit } : r);
      });
    },
    page: function (c, done) {
      done({ ok: true, value: { url: location.href, text: (document.body ? document.body.innerText : '').slice(0, 4000) } });
    },
  };

  window.__mbc = {
    run: function (cmd) {
      var op = ops[cmd.op];
      if (!op) return post({ id: cmd.id, ok: false, error: 'unknown op ' + cmd.op });
      try {
        op(cmd, function (res) { post({ id: cmd.id, ok: res.ok, value: res.value, error: res.error }); });
      } catch (e) {
        post({ id: cmd.id, ok: false, error: String(e) });
      }
    },
  };

  post({ event: 'ready', url: location.href });

  /**
   * Next.js changes the address with history.pushState, without a page load, and iOS does
   * not report that to onNavigationStateChange. So the page says it itself. The interval
   * catches a router that kept its own reference to pushState.
   */
  var lastUrl = location.href;
  function urlChanged() {
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    post({ event: 'url', url: lastUrl });
  }
  ['pushState', 'replaceState'].forEach(function (k) {
    var original = history[k];
    history[k] = function () {
      var result = original.apply(this, arguments);
      urlChanged();
      return result;
    };
  });
  window.addEventListener('popstate', urlChanged);
  setInterval(urlChanged, 500);

  checkSession();
})();
true;
`;
