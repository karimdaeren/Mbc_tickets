import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { isRoutesUrl, journeyFromUrl, PAGES } from './src/config';
import { EMPTY_PREFS, purchaseSteps, type Prefs, type Qr } from './src/flow/steps';
import { useFlow, type Reconnect } from './src/flow/useFlow';
import { scheduleSaturdayReminder } from './src/notify';
import Home from './src/screens/Home';
import Setup from './src/screens/Setup';
import Ticket from './src/screens/Ticket';
import {
  clearTicket,
  loadPrefs,
  loadTodayPurchase,
  loadTodayTicket,
  savePrefs,
  savePurchase,
  saveTicket,
  type Purchase,
  type StoredTicket,
} from './src/storage';

type Screen = 'home' | 'setup' | 'ticket';

export default function App() {
  const flow = useFlow();
  const [prefs, setPrefs] = useState<Prefs>(EMPTY_PREFS);
  const [ticket, setTicket] = useState<StoredTicket | null>(null);
  const [purchase, setPurchase] = useState<Purchase | null>(null);
  const [screen, setScreen] = useState<Screen>('home');
  const [pickingJourney, setPickingJourney] = useState(false);

  useEffect(() => {
    loadPrefs().then(setPrefs);
    loadTodayTicket().then(setTicket);
    loadTodayPurchase().then(setPurchase);
    scheduleSaturdayReminder();
    flow.navigate(PAGES.home).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const update = useCallback((next: Prefs) => {
    setPrefs(next);
    savePrefs(next).catch(() => {});
  }, []);

  const keep = useCallback(
    (qr: Qr) => {
      setTicket(saveTicket(qr));
      setScreen('ticket');
    },
    [],
  );

  /**
   * Shows the SwissPass login the reconnect stopped on. Its passkey step cannot finish in an
   * embedded WebView (iOS only allows that to apps that own the domain), so point at the code.
   */
  const waitingForLogin = useRef(false);
  const askLogin = useCallback(
    (result: Reconnect, then: string) => {
      waitingForLogin.current = true;
      if (result === 'prompt') {
        flow.takeOver(`SwissPass demande de te reconnecter. Si une clé d'accès est proposée, choisis le code par e-mail, ${then}`);
      } else {
        flow.takeOver(`Connecte-toi à SwissPass, ${then}`);
        flow.navigate(PAGES.login).catch(() => {});
      }
    },
    [flow],
  );

  /** Closes that login by itself once it has brought the session back. */
  useEffect(() => {
    if (!waitingForLogin.current || !flow.session?.loggedIn) return;
    waitingForLogin.current = false;
    if (flow.status === 'manual') flow.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow.session]);

  /** The fallback once today's ticket is bought but its QR never reached the app. */
  const findTicket = useCallback(() => {
    flow.takeOver("Ton billet est déjà acheté. Ouvre la carte journalière, puis « J'ai le billet ».");
    flow.navigate(purchase?.url ?? PAGES.tickets).catch(() => {});
  }, [flow, purchase]);

  const getTicket = useCallback(async () => {
    // One ticket a day: once bought, the button only ever leads back to it.
    if (purchase) return findTicket();

    if (flow.session && !flow.session.loggedIn) {
      const result = await flow.reconnect();
      if (result !== 'ok') return askLogin(result, 'puis relance.');
    }

    const run = { bought: false };
    const { qr, url } = await flow.run(purchaseSteps(prefs), {
      onPurchase: () => {
        run.bought = true;
        setPurchase(savePurchase());
      },
    });
    if (qr) return keep(qr);
    if (!run.bought || !url?.includes('/billets/')) return;
    setPurchase(savePurchase(url));

    // Seen on the live site: the ticket page reached after "Confirmer" shows no QR until it is
    // loaded in full. So reload it once and look again, before handing it to the user.
    try {
      await flow.reload();
    } catch {
      return;
    }
    const retry = await flow.run([{ op: 'qr', label: 'Récupération du billet', timeoutMs: 20000 }]);
    if (retry.qr) keep(retry.qr);
  }, [askLogin, findTicket, flow, keep, prefs, purchase]);

  /** Used after the user finished a stalled purchase by hand. */
  const grabTicket = useCallback(async () => {
    const { qr } = await flow.run([{ op: 'qr', label: 'Récupération du billet', timeoutMs: 10000 }]);
    if (qr) keep(qr);
    else flow.takeOver("Pas de QR sur cette page. Ouvre le billet, puis réessaie.");
  }, [flow, keep]);

  const openSite = useCallback(
    (url: string, picking: boolean) => {
      setPickingJourney(picking);
      flow.takeOver(picking ? 'Cherche ton trajet, il sera retenu.' : 'Connecte-toi, puis reviens.');
      flow.navigate(url).catch(() => {});
    },
    [flow],
  );

  /** Called with every address the WebView reaches, however it got there. */
  const pickJourney = useCallback(
    (url: string | null) => {
      if (!pickingJourney || !url || !isRoutesUrl(url)) return;
      const journey = journeyFromUrl(url);
      if (!journey) {
        flow.takeOver('Choisis le départ et la destination dans la liste proposée, pas une adresse.');
        return;
      }
      update({ ...prefs, journey });
      setPickingJourney(false);
      flow.reset();
      setScreen('setup');
    },
    [flow, pickingJourney, prefs, update],
  );

  useEffect(() => {
    pickJourney(flow.url);
    // Only a new address should trigger this, not a re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow.url]);

  /**
   * Keeps the mbc.ch session alive on its own: one silent SwissPass login each time it is
   * found logged out, once the app has been set up. It is tried again after it comes back.
   */
  const autoReconnectTried = useRef(false);
  useEffect(() => {
    const s = flow.session;
    if (!s) return;
    if (s.loggedIn) {
      autoReconnectTried.current = false;
      return;
    }
    if (autoReconnectTried.current || !prefs.journey || flow.reconnecting || flow.status !== 'idle') return;
    autoReconnectTried.current = true;
    flow.reconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow.session]);

  /** Re-checks when the app comes back, e.g. on Saturday morning after a week in the background. */
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') flow.checkSession();
    });
    return () => sub.remove();
  }, [flow.checkSession]);

  const reconnectByHand = useCallback(async () => {
    const result = await flow.reconnect();
    if (result !== 'ok') askLogin(result, 'la fenêtre se fermera seule.');
  }, [askLogin, flow]);

  const webVisible = flow.status === 'manual';

  return (
    <SafeAreaProvider>
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      {/* The WebView overlay is absolute, which ignores padding: this inner view is its frame. */}
      <View style={styles.content}>

      {screen === 'home' ? (
        <Home
          prefs={prefs}
          status={flow.status}
          message={flow.message}
          hasTicket={!!ticket}
          bought={!!purchase}
          session={flow.session}
          reconnecting={flow.reconnecting}
          onReconnect={reconnectByHand}
          onGetTicket={getTicket}
          onFindTicket={findTicket}
          onShowTicket={() => setScreen('ticket')}
          onSetup={() => setScreen('setup')}
        />
      ) : null}

      {screen === 'setup' ? (
        <Setup
          prefs={prefs}
          session={flow.session}
          onChange={update}
          onLogin={() => openSite(PAGES.login, false)}
          onPickJourney={() => openSite(PAGES.home, true)}
          onDone={() => setScreen('home')}
        />
      ) : null}

      {screen === 'ticket' && ticket ? <Ticket
          ticket={ticket}
          onBack={() => setScreen('home')}
          onDiscard={() => {
            clearTicket();
            setTicket(null);
            setScreen('home');
          }}
        /> : null}

      <View style={[styles.web, !webVisible && styles.webHidden]} pointerEvents={webVisible ? 'auto' : 'none'}>
        <View style={styles.bar}>
          <Text style={styles.barText} numberOfLines={2}>
            {flow.message}
          </Text>
          <Pressable onPress={grabTicket} hitSlop={8}>
            <Text style={styles.barAction}>J'ai le billet</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setPickingJourney(false);
              flow.reset();
            }}
            hitSlop={8}>
            <Text style={styles.barAction}>Fermer</Text>
          </Pressable>
        </View>
        <WebView
          {...flow.webViewProps}
          style={styles.webView}
          onNavigationStateChange={(nav) => pickJourney(nav.url)}
        />
      </View>
      </View>
    </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff' },
  content: { flex: 1 },
  web: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#fff' },
  /** Kept mounted at all times, invisible and untouchable: this is where the MBC session lives. */
  webHidden: { opacity: 0 },
  webView: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, backgroundColor: '#111' },
  barText: { flex: 1, color: '#fff', fontSize: 13 },
  barAction: { color: '#6f6', fontSize: 14, fontWeight: '600' },
});
