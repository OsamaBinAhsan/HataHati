# HataHati: from this folder to a working app on your phone

Two parts. Part 1 puts the server online. Part 2 builds the Android app that talks to it.
Do the test version first (steps 1 to 4). The launch version (Part 3) needs your company, AdMob and Play accounts.

What was and was not checked: the server has 59 passing tests and a load test. The app was typechecked and bundled for Android, and its native Android settings were generated successfully. **It has never run on a real phone.** The first test on your phone is the real test, so expect a few small fixes.

---

## Part 1. Put the server online (test version)

You need a free account on **Render** (render.com) or any host that runs a Dockerfile (Railway and Fly.io also work).

1. Put the `backend` folder in a GitHub repository (GitHub Desktop makes this point and click).
2. On Render: **New > PostgreSQL**. Copy its **Internal Database URL**.
3. On Render: **New > Web Service**, pick your repository, set the root directory to `backend`, runtime **Docker**.
4. Add these environment variables:

| Name | Value |
|---|---|
| `NODE_ENV` | `development` (test only: login codes appear in the server log and ads are faked) |
| `DATABASE_URL` | the Internal Database URL from step 2 |
| `JWT_SECRET`, `VOUCHER_SECRET`, `OTP_SECRET` | three different random strings, 32+ characters each |
| `TRUST_PROXY` | `1` |

5. Deploy. Open `https://YOUR-SERVICE.onrender.com/healthz`. It should show `{"ok":true}`. Also check `/privacy` and `/terms`.
6. Add a cafe and an offer. On your PC (needs Node.js), in the `backend` folder, using the **External Database URL** from Render:

```
npm install
set DATABASE_URL=PASTE-EXTERNAL-URL-HERE
npm run admin -- merchant:create "Test Cafe" "Block D, NSU" 01700000000
npm run admin -- offer:create MERCHANT-ID-FROM-PREVIOUS-STEP "Free coffee" 5
```

The first command prints the cafe's id. Paste it into the second.

Run `npm run admin` alone to see every command and its exact arguments.

7. Test cafe side: open `https://YOUR-SERVICE.onrender.com/partner` on any phone, sign in with the cafe staff phone number, and scan or type voucher codes.

## Part 2. Build the Android app (no Android Studio needed)

Expo builds it in the cloud. Free accounts queue for a while.

1. Install Node.js (nodejs.org, the LTS version).
2. Make a free account at expo.dev.
3. Open a terminal in the `app` folder:

```
npm install
npx eas-cli@latest login
npx eas-cli@latest init
```

4. Open `eas.json`. Under `preview`, set `EXPO_PUBLIC_API_URL` to your Render address. Keep `EXPO_PUBLIC_DEV_ADS` as `1` for now: it skips real ads against the test server.
5. Build:

```
npx eas-cli@latest build --platform android --profile preview
```

6. When it finishes (about 15 to 30 minutes) you get a link and a QR code. Open it on your Android phone and install the APK (allow "install unknown apps" when asked).
7. Open the app. Your login code is in the Render **Logs** tab for the service.
8. Walk test: tap **Start walking**, allow Health Connect steps and location, walk 2 to 3 minutes, tap **End walk**. Android 13 and older may ask you to install the Health Connect app from Play first. The phone must record steps (Google Fit or Samsung Health installed and set up).

Things to check on that first walk, and tell me what you see:
- Do the steps count go up while you walk?
- Does the map show a green line?
- After ending, do you get Kamai? If steps are refused, the app shows the reason. A refusal such as `ERR_MANUAL_ENTRY` means your phone's step source does not label its data as automatic, and I need to adjust the rule.

## Part 3. Launch version

Do these in the launch checklist doc first (company, AdMob, SMS provider, Play account). Then:

1. **AdMob**: create an app and one *rewarded* ad unit. Put the app id in `app/app.json` (replace the Google test id) and the unit id in `eas.json` under `production`.
2. In AdMob, turn on **server-side verification** for that unit and set the callback URL to `https://YOUR-API-HOST/v1/ads/admob-ssv`.
3. Server environment: `NODE_ENV=production`, `ADS_PROVIDER=admob`, `SMS_PROVIDER=webhook` with `SMS_WEBHOOK_URL`, `SMS_WEBHOOK_TOKEN`, `SMS_SENDER_ID`, `TRUST_PROXY=1`. Production refuses to start without working SMS.
4. Set `EXPO_PUBLIC_DEV_ADS` to `0` and the API address in `eas.json` `production`, then: `npx eas-cli@latest build --platform android --profile production` (makes the `.aab` file Play wants).
5. **Play Console**: create the app, upload the `.aab` to *Internal testing* first. You will need: the privacy policy URL (`/privacy`, after your lawyer edits `backend/legal/privacy.html`), the Data safety form (phone number, steps, approximate location, ads), a content rating, and the **Health Connect permissions declaration** for steps. Google reviews that declaration and can reject it, so submit early.
6. Move to closed testing, then production, following the staged rollout in the launch checklist.

## Known gaps to close before a big launch

- Map tiles come from OpenStreetMap's free servers, which are for light use. Switch `EXPO_PUBLIC_TILE_URL` to a paid tile service before thousands of users.
- Walking with the screen off: steps still count (Health Connect records them) and are sent when you return to the app or end the walk. The map line and distance only record while the app is open, and the app keeps the screen awake during a walk.
- The Bangla text was written by me. Have a native speaker read it.
- Legal pages are drafts.
- Only Android is built.

## Download page (Vercel)

The `site` folder is a ready landing page. Put your APK at `site/downloads/hatahati.apk`, edit the four values at the bottom of `site/index.html` (`version`, `apkUrl`, `apiHost`, `email`), push the folder to GitHub and import it in Vercel (Add New, Project, set the root directory to `site`). Each new release: replace the APK, change `version`, push.
