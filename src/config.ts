/**
 * Everything that knows about mbc.ch, with no dependencies of its own: URLs, the promo
 * code, and the few pure helpers that read or build them. The rest of the app is generic.
 */
import type { Journey } from './flow/steps';

/**
 * The login only works on this host. NextAuth's base URL is `mbc.ch`, which redirects to
 * `www.mbc.ch`, so the SwissPass callback lands here. Its state cookies are host-only: a
 * login started on `m.mbc.ch` comes back without them and ends on "Server error".
 */
export const SITE = 'https://www.mbc.ch';

/** Morges "Acheter local" promo code: free Mobilis day ticket on Saturdays. */
export const PROMO_CODE = 'ACHETERLOCAL';

/** The offer only exists on Saturdays. */
export const OFFER_WEEKDAY = 6; // Date#getDay(), 6 = Saturday

export const PAGES = {
  home: SITE + '/',
  tickets: SITE + '/account/tickets',
  login: SITE + '/buying/swisspass',
  /**
   * Where the search form sends you. Its markup still says `/schedules/routes/`, which is
   * a 404: the React submit handler pushes `/directions?<form fields>` instead.
   */
  routes: SITE + '/directions',
};

export const isOfferDay = (d = new Date()) => d.getDay() === OFFER_WEEKDAY;

/** Local calendar day, used to decide whether a stored ticket is still today's. */
export const dayKey = (d = new Date()) =>
  [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

const query = (params: Record<string, string>) =>
  Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');

/**
 * True on a SwissPass login step that waits for the user: username, passkey (`/fido`), email
 * code, password. Seen 14 November 2026: `login.swisspass.ch/v3/oevlogin/ui/app/auth/flow/
 * sp-login-pwless-rem-passkeys/{username,fido,email/otp}`. The `/authorize` page before them,
 * Cloudflare check included, clears on its own and is not one.
 */
export const isSwissPassPrompt = (url: string) => /^https:\/\/login\.swisspass\.ch\/.*\/auth\/flow\//.test(url);

/** True for a search results page, with or without a usable journey in it. */
export const isRoutesUrl = (url: string) => /^https?:\/\/[^/]*mbc\.ch\/directions\/?(\?|#|$)/.test(url);

/** The search results page is a GET, so a saved journey is just a URL. */
export const routesUrl = (j: Journey) =>
  `${PAGES.routes}?${query({
    origin: j.origin,
    originDidokId: j.originDidokId,
    destination: j.destination,
    destinationDidokId: j.destinationDidokId,
    timeMode: 'LEAVE_NOW',
  })}`;

/**
 * Reads a journey back out of a search URL. This is how setup works: the user searches on
 * the real site, with the real stop autocomplete, and the app keeps the resulting URL.
 */
export function journeyFromUrl(url: string): Journey | null {
  const [path, search] = url.split('?');
  if (!isRoutesUrl(path) || !search) return null;
  const params: Record<string, string> = {};
  for (const pair of search.split('&')) {
    const [k, v = ''] = pair.split('=');
    params[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' '));
  }
  const { origin, originDidokId, destination, destinationDidokId } = params;
  if (!origin || !destination || !originDidokId || !destinationDidokId) return null;
  return { origin, originDidokId, destination, destinationDidokId };
}

/**
 * True when the promo code brought the price to zero. Checkout pages show the fare first
 * and the amount due last, so the last amount on the page is the one that matters.
 */
export const isFree = (amounts: string[]) => {
  const total = amounts[amounts.length - 1];
  // "CHF 0.00" or "0.00 CHF": the checkout puts the currency after the number.
  return !!total && /(^|[^\d.,-])0[.,]00(?!\d)/.test(total.trim());
};
