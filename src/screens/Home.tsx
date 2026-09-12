import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { isOfferDay } from '../config';
import type { Prefs } from '../flow/steps';
import type { FlowStatus, Session } from '../flow/useFlow';

type Props = {
  prefs: Prefs;
  status: FlowStatus;
  message: string;
  hasTicket: boolean;
  /** Today's ticket was bought, even if its QR never reached the app. */
  bought: boolean;
  session: Session;
  reconnecting: boolean;
  onReconnect: () => void;
  onGetTicket: () => void;
  onFindTicket: () => void;
  onShowTicket: () => void;
  onSetup: () => void;
};

export default function Home({
  prefs,
  status,
  message,
  hasTicket,
  bought,
  session,
  reconnecting,
  onReconnect,
  onGetTicket,
  onFindTicket,
  onShowTicket,
  onSetup,
}: Props) {
  const journey = prefs.journey;
  const busy = status === 'running';

  return (
    <View style={styles.screen}>
      <View>
        <Text style={styles.title}>Samedi gratuit</Text>
        <Text style={styles.subtitle}>
          {journey ? `${journey.origin} → ${journey.destination}` : 'Aucun trajet enregistré'}
        </Text>
        {reconnecting ? (
          <Text style={[styles.session, styles.sessionPending]}>Reconnexion SwissPass…</Text>
        ) : session?.loggedIn ? (
          <Text style={[styles.session, styles.sessionOk]}>
            ✓ SwissPass connecté{session.name ? ` : ${session.name}` : ''}
          </Text>
        ) : session ? (
          <View style={styles.sessionRow}>
            <Text style={[styles.session, styles.sessionMissing]}>SwissPass déconnecté</Text>
            <Pressable onPress={onReconnect} hitSlop={8}>
              <Text style={styles.sessionAction}>Se reconnecter</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      <View style={styles.center}>
        {hasTicket ? (
          <Pressable style={[styles.button, styles.ticketButton]} onPress={onShowTicket}>
            <Text style={styles.buttonText}>Voir mon billet</Text>
          </Pressable>
        ) : bought ? (
          <>
            <Pressable style={[styles.button, styles.ticketButton]} onPress={onFindTicket}>
              <Text style={styles.buttonText}>Retrouver mon billet</Text>
            </Pressable>
            <Text style={styles.note}>Billet déjà acheté aujourd'hui, le QR n'est pas encore dans l'app.</Text>
          </>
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
  session: { fontSize: 14, fontWeight: '600', marginTop: 8 },
  sessionOk: { color: '#0a5' },
  sessionPending: { color: '#888' },
  sessionMissing: { color: '#a60' },
  sessionRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sessionAction: { fontSize: 14, fontWeight: '600', color: '#0b6', marginTop: 8 },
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
