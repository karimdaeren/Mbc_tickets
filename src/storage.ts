import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';

import { dayKey } from './config';
import { EMPTY_PREFS, type Prefs, type Qr } from './flow/steps';

const PREFS_KEY = 'mbc.prefs';
const PURCHASE_KEY = 'mbc.purchase';

/**
 * Today's ticket was bought, whether or not its QR reached the app. `url` is the ticket's own
 * page when the run ended on it.
 */
export type Purchase = { day: string; url?: string };

/** The QR is a file, not a keychain entry: it is far too big for SecureStore. */
const ticketFile = () => new File(Paths.document, 'ticket.json');

export type StoredTicket = { day: string; qr: Qr; savedAt: string };

export async function loadPrefs(): Promise<Prefs> {
  const raw = await SecureStore.getItemAsync(PREFS_KEY);
  if (!raw) return EMPTY_PREFS;
  try {
    return { ...EMPTY_PREFS, ...JSON.parse(raw) };
  } catch {
    return EMPTY_PREFS;
  }
}

export async function savePrefs(prefs: Prefs): Promise<void> {
  await SecureStore.setItemAsync(PREFS_KEY, JSON.stringify(prefs));
}

export function saveTicket(qr: Qr): StoredTicket {
  const ticket: StoredTicket = { day: dayKey(), qr, savedAt: new Date().toISOString() };
  const file = ticketFile();
  if (file.exists) file.delete();
  file.create();
  file.write(JSON.stringify(ticket));
  return ticket;
}

/** Only ever returns a ticket bought today: a Saturday day pass is worthless tomorrow. */
export async function loadTodayTicket(): Promise<StoredTicket | null> {
  const file = ticketFile();
  if (!file.exists) return null;
  try {
    const ticket = JSON.parse(await file.text()) as StoredTicket;
    return ticket.day === dayKey() ? ticket : null;
  } catch {
    return null;
  }
}

/** Written the moment the purchase is confirmed, so the app never buys twice in a day. */
export function savePurchase(url?: string): Purchase {
  const purchase: Purchase = { day: dayKey(), url };
  SecureStore.setItemAsync(PURCHASE_KEY, JSON.stringify(purchase)).catch(() => {});
  return purchase;
}

/** Only ever returns today's purchase. */
export async function loadTodayPurchase(): Promise<Purchase | null> {
  const raw = await SecureStore.getItemAsync(PURCHASE_KEY);
  if (!raw) return null;
  try {
    const purchase = JSON.parse(raw) as Purchase;
    return purchase.day === dayKey() ? purchase : null;
  } catch {
    return null;
  }
}

export function clearTicket(): void {
  const file = ticketFile();
  if (file.exists) file.delete();
}
