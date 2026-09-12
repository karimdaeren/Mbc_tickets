# The mbc.ch purchase flow

What the app replays, and how sure we are of each part. The steps marked **provisional**
in `src/flow/steps.ts` are guesses from MBC's published guide; they need one real capture
before they can be trusted.

## Confirmed by reading the live site (12 September 2026)

- `m.mbc.ch` and `www.mbc.ch` serve the same server-rendered Next.js app, hosted on
  `mbc.gatemedia.ch`. There is no public ticketing API and no MBC native app.
- The journey search is a plain `GET /schedules/routes/` with `origin`, `destination` and
  the hidden `originDidokId` / `destinationDidokId` fields that the autocomplete fills in.
  A search without the didok ids answers 404, which is why setup captures a real search URL
  instead of typing stop names.
- Stop suggestions come from a GraphQL `StopSearch` query. Timetables come from
  `https://ojp.gatemedia.ch/api/v2/`. Sales sit behind
  `https://sittr.les2lacs.gatemedia.ch/graphql`.
- Login is NextAuth with a `swisspass` provider. The login page says buying with a plain
  mbc.ch account was possible only until 31 December 2025, so SwissPass SSO is now the way
  in. Google reCAPTCHA is loaded on these pages.
- Tickets are nominative, delivered as a QR code, and listed under `/account/tickets`.
- The offer itself: promo code `ACHETERLOCAL`, Saturdays, to or from Morges, 5 Mobilis
  zones, 10 with a half-fare card, paid for by the city and MBC.

## Provisional, to confirm with one capture

The order of the checkout screens, and the exact label of each control:

1. the button that opens the ticket shop from a search result, guessed as *Acheter un billet*
2. the half-fare option, guessed as a control containing *demi-tarif*
3. the passenger name field, guessed as a field whose label contains *nom*
4. the day pass fare, guessed as *Carte journalière*
5. the promo code field, guessed as a field whose label contains *code promo*, and whether
   applying it needs a button press
6. **whether the total really reaches CHF 0.00, and whether a payment step still appears at
   zero** — this decides whether the app can finish on its own at all
7. the confirmation button, guessed as *Confirmer*
8. how the QR is rendered on the ticket page: `<canvas>`, `<svg>` or `<img>`, and whether
   its source is same-origin. `src/flow/driver.ts` handles all three, but only the canvas
   and data-URL cases give a ticket that still shows with no network.

## How to capture it

On a Saturday, on a desktop browser, logged in with SwissPass:

1. Open DevTools, Network tab, tick *Preserve log*.
2. Buy the ticket the normal way, with the promo code.
3. At each screen, right-click the page, *Save as*, into `docs/flow-captures/`.
4. Export the HAR into the same folder.

Then the label of every control can be read off the captures and written into
`src/flow/steps.ts`, and the `provisional` flags removed.

## Rules the app follows

- It never presses a payment button. `isFree` in `src/config.ts` checks the amounts on the
  page, and anything other than a zero total hands the WebView to the user.
- It never retries in a loop. A step that stalls opens the WebView on that exact step.
- It buys nothing on its own: the Saturday notification only opens the app.
