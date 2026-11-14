import * as Brightness from 'expo-brightness';
import { useEffect } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';

import type { StoredTicket } from '../storage';

type Props = {
  ticket: StoredTicket;
  onBack: () => void;
  /** Drops a wrong capture, so the home screen offers "Retrouver mon billet" again. */
  onDiscard: () => void;
};

/** The QR the controller scans. Kept on the device so it still shows with no network. */
export default function Ticket({ ticket, onBack, onDiscard }: Props) {
  useEffect(() => {
    let previous: number | null = null;
    (async () => {
      try {
        previous = await Brightness.getBrightnessAsync();
        await Brightness.setBrightnessAsync(1);
      } catch {
        // brightness is a nicety, never a reason to fail
      }
    })();
    return () => {
      if (previous !== null) Brightness.setBrightnessAsync(previous).catch(() => {});
    };
  }, []);

  const { kind, data } = ticket.qr;

  return (
    <View style={styles.screen}>
      <View style={styles.code}>
        {kind === 'svg' ? (
          <WebView
            style={styles.svg}
            originWhitelist={['*']}
            scrollEnabled={false}
            source={{
              html: `<body style="margin:0;display:flex;align-items:center;justify-content:center;background:#fff">${data}</body>`,
            }}
          />
        ) : (
          <Image style={styles.image} resizeMode="contain" source={{ uri: data }} />
        )}
      </View>

      {kind === 'url' ? (
        <Text style={styles.warning}>Ce billet se recharge depuis le site, garde du réseau.</Text>
      ) : null}
      <Text style={styles.saved}>Billet du {ticket.day}</Text>

      <Pressable onPress={onBack} hitSlop={12}>
        <Text style={styles.link}>Retour</Text>
      </Pressable>
      <Pressable onPress={onDiscard} hitSlop={12}>
        <Text style={styles.discard}>Ce n'est pas le bon billet</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  code: { width: '100%', aspectRatio: 1, maxWidth: 380 },
  image: { width: '100%', height: '100%' },
  svg: { flex: 1, backgroundColor: '#fff' },
  warning: { fontSize: 13, color: '#a60', textAlign: 'center' },
  saved: { fontSize: 14, color: '#666' },
  link: { fontSize: 16, color: '#0b6', paddingVertical: 8 },
  discard: { fontSize: 13, color: '#999' },
});
