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

  var CLICKABLE = 'button, a, [role="button"], [role="link"], input[type="submit"], input[type="radio"], input[type="checkbox"], label, summary';

  /** Smallest visible clickable element whose text contains the wanted text. */
  function findClickable(want) {
    var w = norm(want);
    if (!w) return null;
    var hits = [];
    var nodes = document.querySelectorAll(CLICKABLE);
    for (var i = 0; i < nodes.length; i++) {
      if (visible(nodes[i]) && textOf(nodes[i]).indexOf(w) !== -1) hits.push(nodes[i]);
    }
    hits.sort(function (a, b) { return textOf(a).length - textOf(b).length; });
    return hits[0] || null;
  }

  /** Deepest visible element carrying the wanted text, used for "is this page here yet". */
  function findText(want) {
    var w = norm(want);
    if (!w) return null;
    var nodes = document.querySelectorAll('body *');
    var best = null;
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!visible(el)) continue;
      if (textOf(el).indexOf(w) === -1) continue;
      if (!best || textOf(el).length < textOf(best).length) best = el;
    }
    return best;
  }

  /** Input matched on its label, placeholder, aria-label, name or id. */
  function findField(want) {
    var w = norm(want);
    var fields = document.querySelectorAll('input, textarea, select');
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      if (!visible(f)) continue;
      var names = [f.getAttribute('placeholder'), f.getAttribute('aria-label'), f.getAttribute('name'), f.id];
      if (f.labels && f.labels.length) names.push(f.labels[0].innerText || f.labels[0].textContent);
      for (var j = 0; j < names.length; j++) {
        if (names[j] && norm(names[j]).indexOf(w) !== -1) return f;
      }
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

  /** Amounts shown on the page, so the caller can refuse to pay when the promo did not apply. */
  function amounts() {
    var body = document.body ? (document.body.innerText || document.body.textContent || '') : '';
    var found = body.match(/(chf|fr\\.)\\s*[0-9]+[.,][0-9]{2}/gi) || [];
    return found.map(function (s) { return s.replace(/\\s+/g, ' ').trim(); });
  }

  /** The ticket QR, as something that can be shown again with no network. */
  function qr() {
    var canvas = document.querySelector('canvas');
    if (canvas && canvas.width > 40) {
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
      poll(function () { return findClickable(c.text); }, c.timeoutMs, function (r) {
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
    exists: function (c, done) {
      done({ ok: true, value: !!(findText(c.text) || findClickable(c.text)) });
    },
    amounts: function (c, done) {
      done({ ok: true, value: amounts() });
    },
    qr: function (c, done) {
      poll(qr, c.timeoutMs, function (r) {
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
})();
true;
`;
