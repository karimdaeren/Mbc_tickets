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

Both apps build on GitHub Actions, without EAS, on every push or merge to `main`. Each
workflow can also be run by hand from the repository's Actions tab.

- **Android:** `.github/workflows/android-apk.yml` builds a signed release APK and publishes
  it as a pre-release you can download straight from the phone. It needs two repository
  secrets, `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD`, and fails if the APK is
  not signed with that key. Keep the keystore safe: Android only installs updates signed
  with it.
- **iPhone:** `.github/workflows/ios-testflight.yml` builds on a GitHub Mac, signs for the App
  Store and uploads to TestFlight. Internal testers need no Apple review. It needs the
  one-time setup below.

### iPhone, TestFlight

No Mac needed: OpenSSL comes with macOS, Linux and Git for Windows. You need a paid Apple
Developer account.

1. **App ID.** [developer.apple.com](https://developer.apple.com/account/resources/identifiers/list)
   → Identifiers → +, App IDs, App. Explicit Bundle ID `ch.karimdaeren.mbcsamedi`. Tick
   **Push Notifications**: the notifications module adds that entitlement, even though the
   Saturday reminder is a local notification.
2. **Distribution certificate.** Make a private key and a signing request:
   ```
   openssl genrsa -out dist.key 2048
   openssl req -new -key dist.key -out dist.csr -subj "/emailAddress=you@example.com/CN=Your Name/C=CH"
   ```
   Certificates → +, **Apple Distribution**, upload `dist.csr`, download `distribution.cer`.
   Then bundle the certificate with its key:
   ```
   openssl x509 -inform DER -in distribution.cer -out dist.pem
   openssl pkcs12 -export -inkey dist.key -in dist.pem -out dist.p12 -name "Apple Distribution" \
     -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1
   ```
   It asks for a password. The older algorithms are the ones the Mac keychain imports. Keep
   `dist.key` and `dist.p12` private; `.gitignore` already keeps them out of the repo.
3. **Provisioning profile.** Profiles → +, Distribution **App Store Connect**, the App ID, the
   certificate, a name. Download the `.mobileprovision` file.
4. **The app in App Store Connect.** [appstoreconnect.apple.com](https://appstoreconnect.apple.com)
   → Apps → +, New App: iOS, a name, French, bundle ID `ch.karimdaeren.mbcsamedi`, any SKU.
   Uploads fail until it exists.
5. **API key.** Users and Access → Integrations → App Store Connect API → Team Keys → +,
   access **App Manager**. Download `AuthKey_XXXXXXXXXX.p8`, which Apple offers only once, and
   note the Key ID and the Issuer ID shown above the list.
6. **Secrets.** GitHub repository → Settings → Secrets and variables → Actions → New
   repository secret:

   | Secret | Value |
   | --- | --- |
   | `IOS_DISTRIBUTION_P12_BASE64` | the output of `openssl base64 -A -in dist.p12` |
   | `IOS_DISTRIBUTION_P12_PASSWORD` | the password from step 2 |
   | `IOS_PROVISIONING_PROFILE_BASE64` | the output of `openssl base64 -A -in <name>.mobileprovision` |
   | `APP_STORE_CONNECT_API_KEY` | the whole `.p8` file, `BEGIN` and `END` lines included |
   | `APP_STORE_CONNECT_KEY_ID` | the Key ID |
   | `APP_STORE_CONNECT_ISSUER_ID` | the Issuer ID |

7. **Testers.** App Store Connect → the app → TestFlight → Internal Testing → +, a group
   with automatic distribution on, then add testers. Each tester must be a user of your
   team (Users and Access) with the Admin, App Manager, Developer or Marketing role. They
   install TestFlight from the App Store and accept the invitation.

Then merge into `main`, or run the workflow by hand. Apple processes the upload, and the
testers get the new build in TestFlight.

Later:

- **Every 90 days** a TestFlight build expires: run the workflow by hand to upload a fresh one.
- **Every year** the certificate and profile expire: redo steps 2, 3 and 6.
- If Apple refuses an upload, the reason is in the workflow log or in an email from App
  Store Connect.

## Scope

Personal automation of your own account: your ticket, one per Saturday, only when you press
the button. It does not scrape the site, resell anything, or run unattended.
