import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import type { Prefs } from '../flow/steps';
import type { Session } from '../flow/useFlow';

type Props = {
  prefs: Prefs;
  session: Session;
  onChange: (prefs: Prefs) => void;
  onLogin: () => void;
  onPickJourney: () => void;
  onDone: () => void;
};

/**
 * One-time setup. The login and the journey are both done on the real MBC site inside the
 * WebView, so the app never sees a password and never guesses a stop id.
 */
export default function Setup({ prefs, session, onChange, onLogin, onPickJourney, onDone }: Props) {
  const journey = prefs.journey;
  const loggedIn = !!session?.loggedIn;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Réglages</Text>

      <View style={styles.block}>
        <Text style={styles.label}>1. Compte SwissPass</Text>
        {session ? (
          <Text style={[styles.status, loggedIn ? styles.ok : styles.missing]}>
            {loggedIn ? `✓ Connecté${session.name ? ` : ${session.name}` : ''}` : 'Pas connecté'}
          </Text>
        ) : null}
        <Text style={styles.help}>La session reste sur le téléphone, comme dans un navigateur.</Text>
        <Pressable style={[styles.button, loggedIn && styles.secondary]} onPress={onLogin}>
          <Text style={[styles.buttonText, loggedIn && styles.secondaryText]}>
            {loggedIn ? 'Voir le compte sur mbc.ch' : 'Se connecter sur mbc.ch'}
          </Text>
        </Pressable>
      </View>

      <View style={styles.block}>
        <Text style={styles.label}>2. Trajet habituel</Text>
        <Text style={styles.help}>
          {journey ? `${journey.origin} → ${journey.destination}` : 'Cherche ton trajet sur le site, il sera retenu.'}
        </Text>
        <Pressable style={styles.button} onPress={onPickJourney}>
          <Text style={styles.buttonText}>{journey ? 'Changer de trajet' : 'Choisir le trajet'}</Text>
        </Pressable>
      </View>

      <View style={styles.block}>
        <Text style={styles.label}>3. Voyageur</Text>
        <TextInput
          style={styles.input}
          placeholder="Prénom et nom"
          autoCapitalize="words"
          value={prefs.passengerName}
          onChangeText={(passengerName) => onChange({ ...prefs, passengerName })}
        />
        <View style={styles.row}>
          <Text style={styles.rowLabel}>Abonnement demi-tarif</Text>
          <Switch value={prefs.halfFare} onValueChange={(halfFare) => onChange({ ...prefs, halfFare })} />
        </View>
        <Text style={styles.help}>
          Avec le demi-tarif l'offre couvre 10 zones Mobilis, sinon 5, au départ ou à destination de Morges.
        </Text>
      </View>

      <Pressable style={[styles.button, styles.done]} onPress={onDone}>
        <Text style={styles.buttonText}>Terminé</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 24, gap: 28 },
  title: { fontSize: 28, fontWeight: '700', color: '#111' },
  block: { gap: 8 },
  label: { fontSize: 17, fontWeight: '600', color: '#111' },
  help: { fontSize: 14, color: '#666' },
  button: { backgroundColor: '#0b6', borderRadius: 24, paddingVertical: 14, paddingHorizontal: 20 },
  done: { backgroundColor: '#111' },
  secondary: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#0b6' },
  secondaryText: { color: '#0b6' },
  status: { fontSize: 15, fontWeight: '600' },
  ok: { color: '#0a5' },
  missing: { color: '#a60' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600', textAlign: 'center' },
  input: { borderWidth: 1, borderColor: '#ddd', borderRadius: 12, padding: 14, fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowLabel: { fontSize: 16, color: '#111' },
});
