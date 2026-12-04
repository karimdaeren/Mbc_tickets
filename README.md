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

Builds run on EAS, Expo's build service. Install its CLI once with `npm install -g eas-cli`,
then `eas login`. Not `npx eas`: on npm, `eas` is an unrelated package.

```
eas build -p android --profile preview      # APK you can install directly
eas build -p ios --profile preview          # ad hoc: installs on registered iPhones, see below
eas build -p ios --profile production       # App Store or TestFlight
```

Without EAS, `.github/workflows/android-apk.yml` builds a signed release APK on every push
or merge to `main`, and publishes it as a pre-release you can download straight from the
phone. It needs two repository secrets, `ANDROID_KEYSTORE_BASE64` and
`ANDROID_KEYSTORE_PASSWORD`, and fails if the APK is not signed with that key. Keep the
keystore safe: Android only installs updates signed with it.

### iPhone, ad hoc

No App Store, no TestFlight, no Mac: EAS builds and signs in the cloud. It needs a paid Apple
Developer account, and only iPhones registered before a build can install it, at most 100
per app per year.

Once, on your computer, in this folder:

1. `npm install -g eas-cli`, then `eas login` with your Expo account.
2. `eas init`. It links the project to EAS and writes `extra.eas.projectId` into `app.json`.
   Commit that change.

For each iPhone, yours first:

3. `eas device:create`, choose the website option, and send the link or QR code to the
   iPhone's owner. On the iPhone, in Safari: *Download Profile*, then in Settings tap
   *Install*. Safari then confirms the device is registered. `eas device:list` shows them all.

Build:

4. `eas build -p ios --profile preview`. Sign in with your Apple ID when asked, let EAS
   generate the distribution certificate and the provisioning profile, and select every
   device. A push notification key is not needed: the Saturday reminder is a local
   notification.

Publish:

5. When the build ends, EAS prints the build page's link. Send it to each registered iPhone.
   On the iPhone, open it in Safari, tap *Install*, and the app appears on the Home Screen.
   Anyone with the link sees the page, but only registered iPhones can install.
6. If iOS says the app needs Developer Mode: Settings → Privacy & Security → Developer Mode,
   turn it on, and restart.

Later:

- **A new iPhone:** `eas device:create`, then `eas build:resign` to sign the last build for
  it without rebuilding, and send the new link.
- **A new version:** run step 4 again and send the new link. Installing over the old app
  keeps the saved journey and settings.
- **After 12 months** the provisioning profile expires and the app stops opening: run step 4
  again.
- **New or just renewed membership:** Apple can take 24 to 72 hours to accept a new device.
  If a build fails right after a registration, wait and build again.
- Removed devices still count against the 100.

## Scope

Personal automation of your own account: your ticket, one per Saturday, only when you press
the button. It does not scrape the site, resell anything, or run unattended.
