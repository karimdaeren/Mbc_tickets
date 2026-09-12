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
  op: 'navigate' | 'waitFor' | 'click' | 'fill' | 'check' | 'exists' | 'amounts' | 'qr' | 'page' | 'session' | 'signIn';
  /** For `check`: the state to leave the checkbox or radio in. Defaults to true. */
  checked?: boolean;
  url?: string;
  text?: string;
  /** For `click` on a control with no text to match, like a timetable row. Wins over `text`. */
  selector?: string;
  field?: string;
  value?: string;
  timeoutMs?: number;
  /** A failure here is not a failure of the run. */
  optional?: boolean;
  /** Once this step has succeeded the ticket counts as bought, whatever happens next. */
  purchase?: boolean;
  /**
   * Guessed from MBC's published purchase guide, not yet confirmed against a real
   * logged-in checkout. See docs/flow.md before changing anything marked this way.
   */
  provisional?: boolean;
};

/**
 * The Saturday purchase, as data, in the order of MBC's own guide (mbc.ch/e-billet):
 * pick a connection, "Acheter un billet", traveller details, "Choisir un billet", the fare,
 * "Aller au paiement", then pay.
 *
 * The run stops before any payment: `amounts` is checked by the runner, which refuses to
 * press the last button unless the promo code brought the total to zero. Anything the site
 * does differently ends with the WebView opening on the exact step that stalled.
 */
export function purchaseSteps(prefs: Prefs): Step[] {
  if (!prefs.journey) throw new Error('no journey saved');
  const steps: Step[] = [
    { op: 'navigate', url: routesUrl(prefs.journey), label: 'Recherche du trajet' },
    // Both seen on the live site: a row's text is only times, so it is matched by its class,
    // and it opens /directions/trip, whose primary button is "Acheter un billet".
    { op: 'click', selector: '.route-block', label: 'Prochain départ', timeoutMs: 20000 },
    { op: 'click', text: 'Acheter un billet', label: 'Ouverture de la billetterie', timeoutMs: 15000 },
    // /buying/travelers shows "Continuer avec SwissPass" until it has read the session. Never
    // click it: the SwissPass round trip returns to the home page, not to the checkout, and
    // the run ends there. Wait for the traveller form instead; if it never comes, the user is
    // really logged out and the WebView opens on that choice.
    { op: 'waitFor', text: 'Veuillez choisir les voyageurs', label: 'Session SwissPass', timeoutMs: 15000 },
  ];

  // Screen 1 "Voyageur", seen on the live site as a guest. A logged-in account may prefill it,
  // so the name is optional, and the half-fare box is set rather than clicked.
  const [firstName, ...rest] = prefs.passengerName.trim().split(/\s+/);
  const lastName = rest.join(' ');
  if (firstName && lastName) {
    steps.push(
      { op: 'fill', field: 'firstName', value: firstName, label: 'Prénom', timeoutMs: 15000, optional: true },
      { op: 'fill', field: 'lastName', value: lastName, label: 'Nom', optional: true },
    );
  }
  steps.push(
    { op: 'check', field: 'halfFare', checked: prefs.halfFare, label: 'Demi-tarif', timeoutMs: 15000 },
    { op: 'check', field: 'Carte Journalière', label: 'Carte journalière' },
    { op: 'check', field: '2ème classe', label: '2e classe', optional: true },
    { op: 'click', text: 'Choisir un billet', label: 'Type de billet' },
  );

  steps.push(
    // Screen 2 "Billet" (/buying/offers) only sums up the fare picked on screen 1, full price,
    // with this one button. Seen on the live site. It opens the payment page and pays nothing:
    // the price is checked after the promo code, before anything is confirmed.
    { op: 'click', text: 'Aller au paiement', label: 'Page de paiement', timeoutMs: 15000 },
    // Screen 3 "Paiement" (/buying/payment), read from the site's code. The promo field is
    // folded behind a toggle, and the code applies straight away for a single traveller.
    { op: 'click', text: 'Vous avez un code promo', label: 'Ouverture du code promo', timeoutMs: 15000 },
    { op: 'fill', field: 'promoCode', value: PROMO_CODE, label: 'Code promo' },
    { op: 'click', text: 'Appliquer', label: 'Application du code' },
    // Only shown when a discount was granted. Otherwise the page says "Désolé! Aucun rabais…"
    // and the run stops there.
    { op: 'waitFor', text: 'Rabais code promo', label: 'Rabais accordé', timeoutMs: 10000 },
    { op: 'amounts', label: 'Vérification du prix' },
    // The submit button reads "Confirmer 0.00 CHF" when the total is free and "Payer <total>"
    // otherwise, so this text can never press a paying button. It also skips the shorter
    // "Confirmer" of the promo form's "Pour qui est ce rabais ?" list.
    // Required: without it "Confirmer" submits nothing. Seen on the live page. The newsletter
    // box next to it is optional and left alone.
    { op: 'check', field: 'termsAccepted', label: 'Conditions générales' },
    { op: 'click', text: 'Confirmer 0', label: 'Confirmation', purchase: true },
    // After confirming, the page polls the transaction every 3 s. Then either it says
    // "Paiement validé" with a "Mes voyages" button and no QR, or, as seen on the live site,
    // it goes straight to the ticket at /billets/<uuid>. So wait for the QR on whatever page
    // comes, following "Mes voyages" if that is what shows. Past "Confirmation" the ticket is
    // bought: a stall from here on must not be answered by buying again.
    { op: 'qr', text: 'Mes voyages', label: 'Récupération du billet', timeoutMs: 90000 },
  );

  return steps;
}

export const loginCheckSteps: Step[] = [
  { op: 'navigate', url: PAGES.tickets, label: 'Vérification de la session' },
  { op: 'exists', text: 'Se connecter', label: 'Session', timeoutMs: 5000 },
];
