import { PAGES, PROMO_CODE, routesUrl } from '../config';

/** A saved journey. The didok ids come from the site's own search, see src/screens/Setup.tsx. */
export type Journey = {
  origin: string;
  originDidokId: string;
  destination: string;
  destinationDidokId: string;
};

export type Prefs = {
  journey: Journey | null;
  passengerName: string;
  halfFare: boolean;
};

export const EMPTY_PREFS: Prefs = { journey: null, passengerName: '', halfFare: false };

/** What the driver managed to extract from the ticket page. */
export type Qr = { kind: 'image' | 'svg' | 'url'; data: string };

export type Step = {
  /** Shown to the user while the step runs. */
  label: string;
  /** `navigate` is done by the app, everything else by the injected driver. */
  op: 'navigate' | 'waitFor' | 'click' | 'fill' | 'exists' | 'amounts' | 'qr';
  url?: string;
  text?: string;
  field?: string;
  value?: string;
  timeoutMs?: number;
  /** A failure here is not a failure of the run. */
  optional?: boolean;
  /**
   * Guessed from MBC's published purchase guide, not yet confirmed against a real
   * logged-in checkout. See docs/flow.md before changing anything marked this way.
   */
  provisional?: boolean;
};

/**
 * The Saturday purchase, as data.
 *
 * The run stops before any payment: `amounts` is checked by the runner, which refuses to
 * press the last button unless the promo code brought the total to zero. Anything the site
 * does differently ends with the WebView opening on the exact step that stalled.
 */
export function purchaseSteps(prefs: Prefs): Step[] {
  if (!prefs.journey) throw new Error('no journey saved');
  const steps: Step[] = [
    { op: 'navigate', url: routesUrl(prefs.journey), label: 'Recherche du trajet' },
    { op: 'waitFor', text: 'Acheter un billet', label: 'Horaires', timeoutMs: 15000, provisional: true },
    { op: 'click', text: 'Acheter un billet', label: 'Ouverture de la billetterie', provisional: true },
  ];

  if (prefs.halfFare) {
    steps.push({ op: 'click', text: 'demi-tarif', label: 'Demi-tarif', optional: true, provisional: true });
  }
  if (prefs.passengerName) {
    steps.push({
      op: 'fill',
      field: 'nom',
      value: prefs.passengerName,
      label: 'Nom du voyageur',
      optional: true,
      provisional: true,
    });
  }

  steps.push(
    { op: 'click', text: 'Carte journalière', label: 'Carte journalière', provisional: true },
    { op: 'fill', field: 'code promo', value: PROMO_CODE, label: 'Code promo', provisional: true },
    { op: 'click', text: 'Appliquer', label: 'Application du code', optional: true, provisional: true },
    { op: 'amounts', label: 'Vérification du prix', timeoutMs: 6000 },
    { op: 'click', text: 'Confirmer', label: 'Confirmation', provisional: true },
    { op: 'qr', label: 'Récupération du billet', timeoutMs: 20000, provisional: true },
  );

  return steps;
}

export const loginCheckSteps: Step[] = [
  { op: 'navigate', url: PAGES.tickets, label: 'Vérification de la session' },
  { op: 'exists', text: 'Se connecter', label: 'Session', timeoutMs: 5000 },
];
