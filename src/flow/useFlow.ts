import { useCallback, useRef, useState } from 'react';
import type { WebView, WebViewMessageEvent } from 'react-native-webview';

import { DRIVER_JS } from './driver';
import { isFree } from '../config';
import type { Qr, Step } from './steps';

export type FlowStatus = 'idle' | 'running' | 'manual' | 'done' | 'error';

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

  const [status, setStatus] = useState<FlowStatus>('idle');
  const [message, setMessage] = useState('');
  const [source, setSource] = useState<{ uri: string } | null>(null);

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
    if (msg.event === 'ready') {
      currentUrl.current = msg.url;
      const waiter = waitingForLoad.current;
      waitingForLoad.current = null;
      settle(waiter, () => waiter!.resolve(msg.url));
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

  /** Runs the steps and returns the QR when the last step produced one. */
  const run = useCallback(
    async (steps: Step[]): Promise<{ qr?: Qr; values: Record<string, any> }> => {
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

          if (step.op === 'amounts' && !isFree(value ?? [])) {
            setStatus('manual');
            setMessage(
              value?.length
                ? `Le billet n'est pas gratuit (${value.join(', ')}). À toi de décider.`
                : "Prix introuvable sur la page. À toi de décider.",
            );
            return { values };
          }
          if (step.op === 'qr') qr = value as Qr;
        } catch (error) {
          if (step.optional) continue;
          setStatus('manual');
          setMessage(`Bloqué à « ${step.label} » : ${(error as Error).message}. Termine à la main.`);
          return { values };
        }
      }

      setStatus('done');
      setMessage('Billet récupéré');
      return { qr, values };
    },
    [navigate, send],
  );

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
    run,
    reset,
    takeOver,
    navigate,
    setSource,
    /** Spread onto the WebView. */
    webViewProps: {
      ref,
      source: source ?? undefined,
      onMessage,
      injectedJavaScript: DRIVER_JS,
      sharedCookiesEnabled: true,
      thirdPartyCookiesEnabled: true,
      domStorageEnabled: true,
      javaScriptEnabled: true,
    },
  };
}
