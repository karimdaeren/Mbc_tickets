# The mbc.ch purchase flow

What the app replays, and how sure we are of each part. The steps marked **provisional**
in `src/flow/steps.ts` are guesses from MBC's published guide; they need one real capture
before they can be trusted.

## Confirmed by reading the live site (12 September 2026)

- `m.mbc.ch` and `www.mbc.ch` serve the same server-rendered Next.js app, hosted on
  `mbc.gatemedia.ch`. There is no public ticketing API and no MBC native app.
- The app must use `www.mbc.ch`. NextAuth's base URL is `https://mbc.ch`, which answers 308
  to `www.mbc.ch`, so the SwissPass callback lands there. The login state cookies are
  host-only, so a login started on `m.mbc.ch` comes back without them and ends on
  "Server error".
- The journey search lands on `GET /directions?…` with `origin`, `destination` and the
  hidden `originDidokId` / `destinationDidokId` fields that the autocomplete fills in. The
  form's markup still says `action="/schedules/routes/"`, but that path now answers 404:
  the React submit handler calls `router.push('/directions?' + fields)`, with no page load.
  Setup captures that address instead of typing stop names. Picking "Ma position" or an
  address gives coordinates and no didok id, which the app cannot replay.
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

The order below follows MBC's own guide at `mbc.ch/e-billet`. Seen on the live site
(logged out): the results are `div.route-block` rows, clickable, whose text is only times.
Clicking one opens `/directions/trip?…`, whose primary button is *Acheter un billet*.
Every page's footer has a link *Acheter un billet ou abonnement* to a generic info page, so
the driver ignores header, nav and footer when matching text.

Seen on the live site as a guest, 12 September 2026, stopping before the payment page:

- *Acheter un billet* goes to `/buying/travelers`, a three-step checkout: 1 Voyageur,
  2 Billet, 3 Paiement. Without a session it first offers *Continuer avec SwissPass* or
  *Acheter en tant qu'invité*. Opened directly, without choosing a trip first, it bounces
  back to the results.
- Screen 1 has `travelers.0.firstName` (Prénom), `travelers.0.lastName` (Nom),
  `travelers.0.dob`, a `travelers.0.halfFare` checkbox labelled *Demi-tarif*, a `oneWay`
  radio (*Aller simple* / *Carte Journalière*), a `class` radio (*2ème classe*, ...), and
  *Choisir un billet*. The day pass is chosen here, not on the next screen.
- Screen 2, `/buying/offers`, only sums it up: *Mobilis Carte journalière*, zones, price
  (9.80 CHF for Morges → Bière, full fare), and *Aller au paiement*.

Still to confirm, logged in:

1. whether a SwissPass session prefills screen 1 (name, date of birth, half-fare)

Read from the site's code, `/buying/payment`:

- The promo field is folded behind *Vous avez un code promo ?*. Opened, it is
  `input#promoCode` (label *Code promo*) and `button#btn-apply` *Appliquer*. With one
  traveller the discount applies straight away; with several, *Pour qui est ce rabais ?*
  lists them with its own *Confirmer* button.
- A granted discount adds a *Rabais code promo* row above `.payment-totals--row.total-item`
  (*Total*). A refused one shows *Désolé! Aucun rabais ne semble…*.
- Prices are written number first, `9.80 CHF`.
- The submit button reads *Confirmer 0.00 CHF* when the total is free and *Payer <total>*
  otherwise. The app clicks the text *Confirmer 0*, which cannot match a paying button.

Seen logged in, 12 September 2026: `ACHETERLOCAL` brought a half-fare day pass from 7.80 CHF
to *Total 0.00 CHF*, and the button read *Confirmer 0.00 CHF*. It submits nothing until
the required checkbox `termsAccepted` (*J'accepte les conditions générales de vente*) is
ticked. `newsletterAccepted` sits next to it, optional, and the app leaves it alone.

Read from the site's code: after submitting, the page polls the transaction every 3 s for
up to 45 s, then shows *Paiement validé* (or *Paiement échoué*). The success page has no QR,
only a *Mes voyages* button to `/account/tickets` (`/billets/<uuid>` for a guest).

Seen logged in, 12 September 2026, the first real purchase: after *Confirmer 0.00 CHF* the
WebView went straight to `/billets/<uuid>`, the ticket page, with no *Paiement validé* in
between. So the app waits for the QR on whatever page comes, following *Mes voyages* once if
that shows. From *Confirmation* on, the ticket is bought.

Seen 14 November 2026, the second real purchase: the run reached `/billets/<uuid>`, but no QR
showed there for 90 s, while the same page opened afresh had it at once (as
`.ticket-qrcode img`, a 400×400 PNG data URL). So when the run ends on a ticket page without
a QR, the app reloads it once and looks again before handing it to the user. The QR lookup
also only takes a square image: a banner photo on any mbc.ch page once passed for a ticket.

A ticket's QR is
`.ticket-qrcode img[src^="data:image/png;base64,"]`, so it is kept as-is and shows with no
network. On `/account/tickets` every valid ticket, a subscription included, is a
`.qr-ticket--item` card whose QR sits in a folded `.ticket-collapse`, present in the page
even while folded. Expired cards carry `.expired` and sit under `#collapseExpired`
(*Anciens Billets*). The driver takes the non-expired card that says *Carte journalière*.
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
- It keeps the mbc.ch session alive. That session expires long before SwissPass's, and
  while SwissPass remembers the user its login answers straight back. So when a page reports
  `/api/auth/session` as `null`, the app POSTs `csrfToken` and `callbackUrl` to
  `/api/auth/signin/swisspass`, as the site's button does (checked: 302 to
  `login.swisspass.ch/.../authorize`; without the token, `MissingCSRF`). It tries once each
  time the session is found logged out, re-checks when the app comes back to the
  foreground, and reconnects before a purchase. Seen 14 November 2026: with SwissPass still
  remembering the user, this comes straight back in a few seconds, Cloudflare check included.
  Once SwissPass has forgotten the user too, its login shows steps under
  `login.swisspass.ch/.../auth/flow/sp-login-pwless-rem-passkeys/`: `username`, then `fido`
  (passkey), then `email/otp`. The passkey cannot finish in an embedded WebView, iOS only
  allows that to apps that own the domain, so the user takes the email code. The reconnect
  stops the moment one of those steps shows: the automatic one says *SwissPass déconnecté*
  with *Se reconnecter*, which opens the WebView on that step and closes it again once the
  session is back.
- The site's own logout (`/auth/signout`) ends the SwissPass session too, through
  `login.swisspass.ch/.../auth/logout`, then `/auth/swisspassSignoutCallback`.
- It never buys twice in a day. The moment *Confirmation* succeeds, the purchase is stored
  (`mbc.purchase`, with the `/billets/<uuid>` page when the run ended there). From then on,
  until a QR is saved, the main button reads *Retrouver mon billet* and opens that page, or
  `/account/tickets`, where *J'ai le billet* picks the QR up.
- It buys nothing on its own: the Saturday notification only opens the app.
