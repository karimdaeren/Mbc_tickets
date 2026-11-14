# MBC Samedi

Every Saturday, Morges and MBC give a free Mobilis day ticket to or from Morges: five zones,
ten with a half-fare card. You claim it by buying a normal e-ticket on mbc.ch with the promo
code `ACHETERLOCAL`. This app does that walk for you, and shows the QR code.

One tap on Saturday. Setup once.

## How it works

There is no MBC API. The site is a Next.js app behind SwissPass SSO, so the app drives the
real site in an embedded WebView, the way you would with your thumb:

- The SwissPass session stays in the WebView's own cookie jar, on the phone. The app never
  sees a password and there is no server anywhere.
- Steps are matched by the French text a human reads, not by CSS classes, because the site's
  class names are hashed and change on every deploy.
- The app never presses a payment button. If the promo code does not bring the total to
  zero, or any step stalls, the WebView opens on that exact step and you finish by hand.
- The QR is saved on the device, so it still shows with no network on the bus.

`src/flow/steps.ts` is the flow, as data. It is the only file that needs touching when MBC
changes their checkout. Read `docs/flow.md` first: the checkout steps are still provisional
until one real purchase has been captured. Karim Daerendinger kcheurfi@outlook.com

## Setup

```
npm install
npm run typecheck
npm test
```

In the app: log in with SwissPass, search your usual journey once so it gets remembered,
then fill in your name and whether you have a half-fare card.

## Builds

```
npx eas build -p android --profile preview      # APK you can install directly
npx eas build -p ios --profile production       # TestFlight, needs an Apple developer account
```

Without EAS, `.github/workflows/android-apk.yml` builds a signed release APK on every push
or merge to `main`, and publishes it as a pre-release you can download straight from the
phone. It needs two repository secrets, `ANDROID_KEYSTORE_BASE64` and
`ANDROID_KEYSTORE_PASSWORD`, and fails if the APK is not signed with that key. Keep the
keystore safe: Android only installs updates signed with it.

## Scope

Personal automation of your own account: your ticket, one per Saturday, only when you press
the button. It does not scrape the site, resell anything, or run unattended.
