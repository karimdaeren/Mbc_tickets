import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { journeyFromUrl, PAGES } from './src/config';
import { EMPTY_PREFS, purchaseSteps, type Prefs, type Qr } from './src/flow/steps';
import { useFlow } from './src/flow/useFlow';
import { scheduleSaturdayReminder } from './src/notify';
import Home from './src/screens/Home';
import Setup from './src/screens/Setup';
import Ticket from './src/screens/Ticket';
import { loadPrefs, loadTodayTicket, savePrefs, saveTicket, type StoredTicket } from './src/storage';

type Screen = 'home' | 'setup' | 'ticket';

export default function App() {
  const flow = useFlow();
  const [prefs, setPrefs] = useState<Prefs>(EMPTY_PREFS);
  const [ticket, setTicket] = useState<StoredTicket | null>(null);
  const [screen, setScreen] = useState<Screen>('home');
  const [pickingJourney, setPickingJourney] = useState(false);

  useEffect(() => {
    loadPrefs().then(setPrefs);
    loadTodayTicket().then(setTicket);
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

  const getTicket = useCallback(async () => {
    const { qr } = await flow.run(purchaseSteps(prefs));
    if (qr) keep(qr);
  }, [flow, keep, prefs]);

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

  const webVisible = flow.status === 'manual';

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />

      {screen === 'home' ? (
        <Home
          prefs={prefs}
          status={flow.status}
          message={flow.message}
          hasTicket={!!ticket}
          onGetTicket={getTicket}
          onShowTicket={() => setScreen('ticket')}
          onSetup={() => setScreen('setup')}
        />
      ) : null}

      {screen === 'setup' ? (
        <Setup
          prefs={prefs}
          onChange={update}
          onLogin={() => openSite(PAGES.login, false)}
          onPickJourney={() => openSite(PAGES.home, true)}
          onDone={() => setScreen('home')}
        />
      ) : null}

      {screen === 'ticket' && ticket ? <Ticket ticket={ticket} onBack={() => setScreen('home')} /> : null}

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
          onNavigationStateChange={(nav) => {
            if (!pickingJourney) return;
            const journey = journeyFromUrl(nav.url);
            if (!journey) return;
            update({ ...prefs, journey });
            setPickingJourney(false);
            flow.reset();
            setScreen('setup');
          }}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff' },
  web: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#fff' },
  /** Kept mounted at all times, invisible and untouchable: this is where the MBC session lives. */
  webHidden: { opacity: 0 },
  webView: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, backgroundColor: '#111' },
  barText: { flex: 1, color: '#fff', fontSize: 13 },
  barAction: { color: '#6f6', fontSize: 14, fontWeight: '600' },
});
