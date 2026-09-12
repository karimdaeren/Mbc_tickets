import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { isOfferDay } from '../config';
import type { Prefs } from '../flow/steps';
import type { FlowStatus } from '../flow/useFlow';

type Props = {
  prefs: Prefs;
  status: FlowStatus;
  message: string;
  hasTicket: boolean;
  onGetTicket: () => void;
  onShowTicket: () => void;
  onSetup: () => void;
};

export default function Home({ prefs, status, message, hasTicket, onGetTicket, onShowTicket, onSetup }: Props) {
  const journey = prefs.journey;
  const busy = status === 'running';

  return (
    <View style={styles.screen}>
      <View>
        <Text style={styles.title}>Samedi gratuit</Text>
        <Text style={styles.subtitle}>
          {journey ? `${journey.origin} → ${journey.destination}` : 'Aucun trajet enregistré'}
        </Text>
      </View>

      <View style={styles.center}>
        {hasTicket ? (
          <Pressable style={[styles.button, styles.ticketButton]} onPress={onShowTicket}>
            <Text style={styles.buttonText}>Voir mon billet</Text>
          </Pressable>
        ) : (
          <Pressable
            style={[styles.button, (busy || !journey) && styles.buttonDisabled]}
            disabled={busy || !journey}
            onPress={onGetTicket}>
            <Text style={styles.buttonText}>{busy ? 'En cours…' : 'Obtenir le billet du jour'}</Text>
          </Pressable>
        )}

        {busy ? <ActivityIndicator style={styles.spinner} /> : null}
        {message ? <Text style={styles.message}>{message}</Text> : null}
        {!isOfferDay() && !hasTicket ? (
          <Text style={styles.note}>L'offre Acheter local ne vaut que le samedi.</Text>
        ) : null}
      </View>

      <Pressable onPress={onSetup} hitSlop={12}>
        <Text style={styles.link}>Réglages</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 24, justifyContent: 'space-between', backgroundColor: '#fff' },
  title: { fontSize: 32, fontWeight: '700', color: '#111' },
  subtitle: { fontSize: 16, color: '#555', marginTop: 4 },
  center: { alignItems: 'center', gap: 16 },
  button: { backgroundColor: '#0b6', borderRadius: 28, paddingVertical: 20, paddingHorizontal: 32, minWidth: 260 },
  ticketButton: { backgroundColor: '#111' },
  buttonDisabled: { backgroundColor: '#bbb' },
  buttonText: { color: '#fff', fontSize: 18, fontWeight: '600', textAlign: 'center' },
  spinner: { marginTop: 4 },
  message: { fontSize: 15, color: '#333', textAlign: 'center' },
  note: { fontSize: 13, color: '#888', textAlign: 'center' },
  link: { fontSize: 16, color: '#0b6', textAlign: 'center', paddingVertical: 8 },
});
