# HataHati MVP

Backend and merchant page for the HataHati pilot (see the MVP Scope and Build Plan doc).
Walk, earn Kamai, spend it as a 10-minute QR voucher at a partner cafe.

## What is built

| Part | Status |
| --- | --- |
| Postgres schema and migrations | Done |
| Double-entry Kamai ledger (idempotent, no overdraft, audit command) | Done |
| Step ingestion with anti-cheat: data origin, activity label, cadence, speed, distance-per-step, daily cap | Done |
| Voucher purchase, QR token signing, single-use redeem, 6-digit fallback, expiry refund minus 5% | Done |
| Phone OTP login with attempt and request limits, JWT access tokens | Done |
| Merchant web page at `/partner` (camera scan where supported, typed code always) | Done |
| Daily streak bonus, invite-a-friend bonus (both sides, 20 per walker), Plus tier (2x rate, 20,000 cap) | Done (Plus has no payment yet: `npm run grant-plus -- <phone> <days>`) |
| Ad-gated walk sessions: a rewarded ad starts a session, steps count only inside it, a second rewarded ad ends it and credits the Kamai | Done with a development ad check; real ad-network verification not built |
| 47 automated tests, plus a manual run of the full flow on Postgres 16 | Passing |
| **Android app (Flutter)** | **Not started** |
| Refresh tokens, device-signed payloads, Play Integrity check | Not started |
| Real SMS provider | Not started (dev sender prints codes to the log) |
| Admin tools for onboarding merchants and offers | Not started (`npm run seed` creates a demo cafe) |

## Run it

```bash
docker compose up -d            # Postgres 16
cd backend
npm install
cp .env.example .env            # then export the variables, or use your process manager
export DATABASE_URL=postgres://hatahati:hatahati@localhost:5432/hatahati
npm run migrate
npm run seed                    # demo cafe + staff phone 01711000111
npm run dev                     # http://localhost:3000, merchant page at /partner
npm test                        # no database server needed (uses in-process PGlite)
npm run audit                   # confirms the ledger balances; run daily
```

In production set `NODE_ENV=production` and the three secrets in `.env.example`; the server refuses to start without them.

## Tune from pilot data

All anti-cheat thresholds and economy rules are in `backend/src/config.ts`. The stride limits are starting guesses and must be tuned on labeled walking, rickshaw, bus and bicycle trips before launch.

## Growth mechanics (inspired by Sweatcoin's mechanics, HataHati's own design)

| Mechanic | Rule (all in `config.ts`) |
| --- | --- |
| Streak | 5,000 validated steps in a Dhaka day extends the streak. Bonus is 0.05 Kamai per streak day, up to 7 days (0.35). A missed day resets it. |
| Invite | A new walker enters a code at signup (`referral_code` on otp-verify) or within 7 days (`POST /v1/referral/apply`). When they reach 5,000 validated steps, both get 1.00 Kamai, once. A walker earns invite bonuses for at most 20 friends. Self-invites and two-person loops are rejected. |
| Plus | 2x earn rate and a 20,000-step cap while `plus_until` is in the future. |

Economics to check before launch: Plus doubles Kamai minted per step, so Plus price must cover the extra merchant-funded rewards. Invite bonuses are a cost per signup; watch for one person using many phone numbers (the 5,000-step gate and anti-cheat are the only defence so far).

## Demo

`demo/index.html` is a single self-contained file (the QR library is inlined). Edit `demo/src/template.html` and run `python3 demo/build.py` to rebuild it. Fonts load from a CDN and fall back to system fonts if blocked.

## Walk sessions and ads

1. `POST /v1/session/start` with an `ad_token` (proof a rewarded ad was finished) opens a session.
2. `POST /v1/steps/ingest` only accepts windows while a session is open, and only for steps after it started. Kamai is held as pending, shown by `GET /v1/session`.
3. `POST /v1/session/end` with a second `ad_token` credits the held Kamai plus any streak or invite bonus in one ledger transaction.

Rules: each ad token works once; a session left open for 3 hours is abandoned and earns nothing (a sweep runs every 10 minutes); one open session per walker.

**Ads are not real yet.** `src/ads.ts` accepts any `dev-ad-...` token outside production and rejects every token in production, so nothing can start a session until you connect an ad network. For AdMob, use its server-side verification callback and check the signature and transaction id on your server; never trust the phone saying an ad finished. Two ads per session may drive walkers away (Sweatcoin reviewers complain about ads), so measure how many sessions are finished in the pilot.

## Known limits to fix before real users

- Plus has no payment flow. Do not charge for it until you have a payment provider and legal advice on selling digital subscriptions.
- Windows are assigned to the Dhaka calendar day they start in; a window that crosses midnight counts wholly toward its start day.
- The expiry sweep runs in-process every minute. Use `npm run expire` from a scheduler if you run several instances (it is safe either way).
- Hosting: Bangladesh's Personal Data Protection Ordinance 2025 treats health data and real-time location as sensitive. Reports in early 2026 say amendments largely removed the broad data-localisation requirement for tech firms, but earlier summaries said some categories had to stay in Bangladesh. The rules have moved, so get current written legal advice before choosing a cloud region.

## Operations and security (added in hardening)

**Sign-in.** Access tokens last 15 minutes. A rotating refresh token (30 days) renews them: each use issues a new one, and replaying a spent token revokes that whole login (`/v1/auth/refresh`, `/v1/auth/logout`). Suspended walkers cannot sign in, refresh, walk, redeem or invite.

**Ads in production.** Set `ADS_PROVIDER=admob`. Google calls `GET /v1/ads/admob-ssv` after each rewarded ad; the server checks Google's ECDSA signature against its published keys and stores a receipt. The app must set the AdMob SSV options `user_id` (the walker id) and `custom_data` (`START:<nonce>` or `END:<nonce>`, nonce = 8-64 random letters/digits the app makes up) and send that nonce as `ad_token` (the phone never sees Google's transaction id). Google's callback can arrive a few seconds after the ad closes, so the app retries `session/start` and `session/end` briefly on `ERR_AD_NOT_VERIFIED`. Without this setting production rejects every ad (safe, but nobody can earn).

**SMS in production.** `SMS_PROVIDER=webhook` posts `{to,text,sender}` to your approved aggregator's gateway (`SMS_WEBHOOK_URL`, bearer `SMS_WEBHOOK_TOKEN`). The `console` provider is refused in production.

**Admin CLI** (every write is recorded in `admin_actions`): `npm run admin -- <command>`
`merchant:create`, `merchant:add-staff`, `offer:create`, `offer:on`, `offer:off`, `user:suspend`, `user:unsuspend`, `kamai:reverse`, `fraud:report`, `stats`. Run with no arguments for usage.

**Load test.** `DATABASE_URL=... npm run loadtest -- 1000 50` (use a throwaway database). On a single small VM with local Postgres 16: 1,000 full sessions at 50 concurrent in 4.4 s, 0 failures, ledger audit ok; session end p95 about 300 ms. Real networks, a managed database and real phones will be slower, and the shared MINT account serialises credits, so repeat this on your real hosting before a big launch.

**Deploy.** `Dockerfile` in `backend/`. Run `npm run migrate` as a release step, then start the container. Put it behind HTTPS and set `TRUST_PROXY=1`. See `.env.example`.

## Android app

`app/` is the Android app (Expo / React Native). `BUILD-GUIDE.md` explains how to put the server online and build the APK without Android Studio.
