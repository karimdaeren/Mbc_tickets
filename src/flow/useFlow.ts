import { useCallback, useRef, useState } from 'react';
import type { WebView, WebViewMessageEvent } from 'react-native-webview';

import { DRIVER_JS } from './driver';
import { isFree, isSwissPassPrompt, PAGES } from '../config';
import type { Qr, Step } from './steps';

export type FlowStatus = 'idle' | 'running' | 'manual' | 'done' | 'error';

/** `prompt`: SwissPass is waiting for the user, and the WebView is on that step. */
export type Reconnect = 'ok' | 'prompt' | 'failed';

/** `null` until an mbc.ch page has loaded and answered. */
export type Session = { loggedIn: boolean; name: string } | null;

type Pending = { resolve: (value: any) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };

const GUARD_MS = 4000;

/**
 * Runs a list of steps in the WebView.
 *
 * Every failure path ends the same way: the WebView is handed to the user on the step that
 * stalled, with the session and the half-finished purchase intact. Nothing is retried in a
 * loop and nothing is paid for automatically.
 */
export function useFlow() {
  const ref = useRef<WebView>(null);
  const pending = useRef(new Map<number, Pending>());
  const waitingForLoad = useRef<Pending | null>(null);
  const nextId = useRef(1);
  const currentUrl = useRef<string | null>(null);
  const sessionWaiter = useRef<((s: Session) => void) | null>(null);
  const urlWatcher = useRef<((url: string) => void) | null>(null);

  const [status, setStatus] = useState<FlowStatus>('idle');
  const [message, setMessage] = useState('');
  const [source, setSource] = useState<{ uri: string } | null>(null);
  const [session, setSession] = useState<Session>(null);
  const [reconnecting, setReconnecting] = useState(false);
  /** The page's address, including the changes Next.js makes without loading a page. */
  const [url, setUrl] = useState<string | null>(null);

  const settle = (p: Pending | null | undefined, run: () => void) => {
    if (!p) return;
    clearTimeout(p.timer);
    run();
  };

  const onMessage = useCallback((event: WebViewMessageEvent) => {
    let msg: any;
    try {
      msg = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (msg.event === 'url') {
      currentUrl.current = msg.url;
      setUrl(msg.url);
      urlWatcher.current?.(msg.url);
      return;
    }
    if (msg.event === 'ready') {
      currentUrl.current = msg.url;
      setUrl(msg.url);
      urlWatcher.current?.(msg.url);
      const waiter = waitingForLoad.current;
      waitingForLoad.current = null;
      settle(waiter, () => waiter!.resolve(msg.url));
      return;
    }
    if (msg.event === 'session') {
      const next = { loggedIn: !!msg.loggedIn, name: msg.name || '' };
      setSession(next);
      sessionWaiter.current?.(next);
      return;
    }
    const p = pending.current.get(msg.id);
    if (!p) return;
    pending.current.delete(msg.id);
    settle(p, () => (msg.ok ? p.resolve(msg.value) : p.reject(new Error(msg.error || 'échec'))));
  }, []);

  const send = useCallback((step: Step) => {
    const id = nextId.current++;
    const timeoutMs = step.timeoutMs ?? 8000;
    return new Promise<any>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.current.delete(id);
        reject(new Error('pas de réponse de la page'));
      }, timeoutMs + GUARD_MS);
      pending.current.set(id, { resolve, reject, timer });
      const cmd = JSON.stringify({ ...step, id, timeoutMs });
      ref.current?.injectJavaScript(`window.__mbc && window.__mbc.run(${cmd}); true;`);
    });
  }, []);

  const navigate = useCallback((url: string, timeoutMs = 20000) => {
    if (currentUrl.current === url) return Promise.resolve(url);
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        waitingForLoad.current = null;
        reject(new Error('la page ne répond pas'));
      }, timeoutMs);
      waitingForLoad.current = { resolve, reject, timer };
      setSource({ uri: url });
    });
  }, []);

  /**
   * Runs the steps and returns the QR when the last step produced one, and the address the
   * WebView ended on. `onPurchase` fires as soon as a `purchase` step succeeds, before the
   * steps after it can fail, so a stalled run still counts as a bought ticket.
   */
  const run = useCallback(
    async (
      steps: Step[],
      options: { onPurchase?: () => void } = {},
    ): Promise<{ qr?: Qr; values: Record<string, any>; url: string | null }> => {
      setStatus('running');
      const values: Record<string, any> = {};
      let qr: Qr | undefined;

      for (const step of steps) {
        setMessage(step.label);
        try {
          if (step.op === 'navigate') {
            await navigate(step.url!, step.timeoutMs ?? 20000);
            continue;
          }
          const value = await send(step);
          values[step.label] = value;
          if (step.purchase) options.onPurchase?.();

          if (step.op === 'amounts' && !isFree(value ?? [])) {
            setStatus('manual');
            setMessage(
              value?.length
                ? `Le billet n'est pas gratuit (${value.join(', ')}). À toi de décider.`
                : "Prix introuvable sur la page. À toi de décider.",
            );
            return { values, url: currentUrl.current };
          }
          if (step.op === 'qr') qr = value as Qr;
        } catch (error) {
          if (step.optional) continue;
          // The checkout labels are still guesses: print the real page to the Metro terminal
          // so the step list can be fixed from what the site actually showed.
          send({ op: 'page', label: 'capture', timeoutMs: 2000 })
            .then((p) => console.log(`[mbc] stuck at "${step.label}" on ${p?.url}\n${p?.text}`))
            .catch(() => {});
          setStatus('manual');
          setMessage(`Bloqué à « ${step.label} » : ${(error as Error).message}. Termine à la main.`);
          return { values, url: currentUrl.current };
        }
      }

      setStatus('done');
      setMessage('Billet récupéré');
      return { qr, values, url: currentUrl.current };
    },
    [navigate, send],
  );

  /** Reloads the current page and resolves once the driver says it is ready again. */
  const reload = useCallback((timeoutMs = 20000) => {
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        waitingForLoad.current = null;
        reject(new Error('la page ne répond pas'));
      }, timeoutMs);
      waitingForLoad.current = { resolve, reject, timer };
      ref.current?.reload();
    });
  }, []);

  /** Asks the current mbc.ch page whether the session is still alive. */
  const checkSession = useCallback(() => {
    send({ op: 'session', label: 'Session', timeoutMs: 2000 }).catch(() => {});
  }, [send]);

  /**
   * Logs back in through SwissPass without the user. mbc.ch's session expires long before
   * SwissPass's, and while SwissPass remembers the user its login answers straight back.
   * Resolves `prompt` the moment SwissPass shows a step that waits for the user (its own
   * session has expired too), with the WebView left on that step, and `failed` when nothing
   * came back within 30 s.
   */
  const reconnect = useCallback(async (): Promise<Reconnect> => {
    setReconnecting(true);
    try {
      if (!currentUrl.current?.includes('mbc.ch')) await navigate(PAGES.home);
      return await new Promise<Reconnect>((resolve) => {
        const finish = (result: Reconnect) => {
          clearTimeout(timer);
          sessionWaiter.current = null;
          urlWatcher.current = null;
          resolve(result);
        };
        const timer = setTimeout(() => finish('failed'), 30000);
        sessionWaiter.current = (s) => s?.loggedIn && finish('ok');
        urlWatcher.current = (u) => {
          if (isSwissPassPrompt(u)) finish('prompt');
        };
        send({ op: 'signIn', label: 'Reconnexion SwissPass', timeoutMs: 8000 }).catch(() => finish('failed'));
      });
    } catch {
      return 'failed';
    } finally {
      setReconnecting(false);
    }
  }, [navigate, send]);

  const reset = useCallback(() => {
    setStatus('idle');
    setMessage('');
  }, []);

  const takeOver = useCallback((reason: string) => {
    setStatus('manual');
    setMessage(reason);
  }, []);

  return {
    status,
    message,
    session,
    reconnecting,
    reconnect,
    checkSession,
    url,
    run,
    reset,
    takeOver,
    navigate,
    reload,
    setSource,
    /** Spread onto the WebView. */
    webViewProps: {
      ref,
      source: source ?? undefined,
      onMessage,
      // The default only allows http(s). Cloudflare's check on the SwissPass login runs in
      // `about:srcdoc` and `blob:` iframes; anything refused here is handed to the OS instead.
      originWhitelist: ['http://*', 'https://*', 'about:*', 'blob:*', 'data:*'],
      injectedJavaScript: DRIVER_JS,
      sharedCookiesEnabled: true,
      thirdPartyCookiesEnabled: true,
      domStorageEnabled: true,
      javaScriptEnabled: true,
    },
  };
}
