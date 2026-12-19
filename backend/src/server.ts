import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyRequest } from 'fastify';
import { z } from 'zod';
import { readSession, requestOtp, revokeRefresh, rotateRefresh, verifyOtp, type SessionUser, type SmsSender } from './auth.js';
import { admobAds, googleKeys, recordReceipt, verifyAdmobCallback, type KeyProvider } from './admob.js';
import { assertNotSuspended } from './ops.js';
import type { Secrets } from './config.js';
import { RULES } from './config.js';
import type { Db } from './db.js';
import { AppError } from './db.js';
import { devAds, noAds, type AdVerifier } from './ads.js';
import { activeSession, endSession, startSession } from './sessions.js';
import { applyReferral, growthSummary } from './growth.js';
import { ingestStepWindow } from './steps.js';
import { deleteAccount } from './ops.js';
import { googleIdKeys, signInWithGoogle, verifyGoogleIdToken, type GoogleIdKeys } from './google.js';
import { purchaseVoucher, redeemVoucher } from './vouchers.js';
import { claimQuest, leagueWeek, questsToday, setCampus } from './quests.js';

const here = dirname(fileURLToPath(import.meta.url));

const stepBody = z.object({
  step_delta: z.number().int().min(0),
  start_timestamp: z.iso.datetime(),
  end_timestamp: z.iso.datetime(),
  distance_meters: z.number().min(0).nullable().optional(),
  recording_method: z.enum(['AUTOMATIC', 'ACTIVE', 'MANUAL', 'UNKNOWN']),
  dominant_activity: z.enum(['WALKING', 'RUNNING', 'STILL', 'ON_BICYCLE', 'IN_VEHICLE', 'UNKNOWN']),
  data_origin: z.string().max(200).nullable().optional(),
});

export function buildServer(db: Db, secrets: Secrets, sms: SmsSender, opts: { googleKeys?: GoogleIdKeys; googleClientIds?: string[]; rateLimit?: boolean; ads?: AdVerifier; adKeys?: KeyProvider; logger?: boolean; trustProxy?: boolean } = {}) {
  const production = process.env.NODE_ENV === 'production';
  const ads = opts.ads ?? (production ? (process.env.ADS_PROVIDER === 'admob' ? admobAds(db) : noAds) : devAds);
  const adKeys = opts.adKeys ?? googleKeys();
  const idKeys = opts.googleKeys ?? googleIdKeys();
  const googleClients = opts.googleClientIds ?? (process.env.GOOGLE_CLIENT_IDS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 64 * 1024, trustProxy: opts.trustProxy ?? false });

  // Security headers on every response. The merchant page needs its own inline script and the camera.
  app.addHook('onSend', async (req, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('x-frame-options', 'DENY');
    if (production) reply.header('strict-transport-security', 'max-age=31536000; includeSubDomains');
    if (req.url.startsWith('/partner')) {
      reply.header('content-security-policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'");
      reply.header('permissions-policy', 'camera=(self)');
    } else if (req.url === '/privacy' || req.url === '/terms') {
      reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
    } else {
      reply.header('content-security-policy', "default-src 'none'; frame-ancestors 'none'");
      reply.header('cache-control', 'no-store');
    }
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof AppError) return reply.status(err.status).send({ status: 'ERROR', code: err.code, message: err.message });
    if (err instanceof z.ZodError) return reply.status(422).send({ status: 'ERROR', code: 'ERR_VALIDATION', message: z.prettifyError(err) });
    if ((err as any).statusCode === 429) return reply.status(429).send({ status: 'ERROR', code: 'ERR_RATE_LIMIT', message: 'Slow down' });
    console.error(err);
    return reply.status(500).send({ status: 'ERROR', code: 'ERR_INTERNAL', message: 'Something went wrong' });
  });

  const user = (req: FastifyRequest): SessionUser => readSession(secrets.jwt, req.headers.authorization);
  const walker = (req: FastifyRequest) => {
    const s = user(req);
    if (s.role !== 'USER') throw new AppError(403, 'ERR_FORBIDDEN');
    return s;
  };
  /** Walkers who change state (steps, sessions, purchases) must not be suspended. */
  const activeWalker = async (req: FastifyRequest) => {
    const s = walker(req);
    await assertNotSuspended(db, s.userId);
    return s;
  };
  const staff = (req: FastifyRequest) => {
    const s = user(req);
    if (s.role !== 'MERCHANT' || !s.merchantId) throw new AppError(403, 'ERR_FORBIDDEN');
    return { ...s, merchantId: s.merchantId };
  };

  app.register(async (a) => {
    if (opts.rateLimit !== false) await a.register(rateLimit, { max: 120, timeWindow: '1 minute' });

    a.get('/healthz', async () => ({ ok: true }));

    // ---- auth
    a.post('/v1/auth/otp-request', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
      const { phone_number } = z.object({ phone_number: z.string().min(8).max(20) }).parse(req.body);
      await requestOtp(db, secrets.otp, sms, phone_number);
      return { status: 'SUCCESS', message: 'OTP dispatched via SMS.' };
    });

    a.post('/v1/auth/otp-verify', { config: { rateLimit: { max: 15, timeWindow: '1 minute' } } }, async (req) => {
      const b = z.object({ phone_number: z.string().min(8).max(20), code: z.string().regex(/^\d{6}$/), referral_code: z.string().max(20).optional() }).parse(req.body);
      const r = await verifyOtp(db, secrets, b.phone_number, b.code, new Date(), b.referral_code);
      return {
        status: 'SUCCESS',
        access_token: r.accessToken,
        refresh_token: r.refreshToken,
        expires_in: r.expiresIn,
        user: { user_id: r.user.userId, role: r.user.role },
      };
    });

    a.post('/v1/auth/google', { config: { rateLimit: { max: 15, timeWindow: '1 minute' } } }, async (req) => {
      const b = z.object({ id_token: z.string().min(100).max(4000), referral_code: z.string().max(20).optional() }).parse(req.body);
      if (googleClients.length === 0) throw new AppError(503, 'ERR_GOOGLE_OFF', 'Google sign-in is not set up yet');
      const claims = await verifyGoogleIdToken(b.id_token, googleClients, idKeys);
      const r = await signInWithGoogle(db, secrets.jwt, claims, b.referral_code);
      return { status: 'SUCCESS', access_token: r.accessToken, refresh_token: r.refreshToken, expires_in: r.expiresIn, user: { user_id: r.user.userId, role: r.user.role } };
    });

    a.post('/v1/auth/refresh', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
      const { refresh_token } = z.object({ refresh_token: z.string().min(20).max(200) }).parse(req.body);
      const r = await rotateRefresh(db, secrets.jwt, refresh_token);
      return { status: 'SUCCESS', access_token: r.accessToken, refresh_token: r.refreshToken, expires_in: r.expiresIn };
    });

    a.post('/v1/auth/logout', async (req) => {
      const { refresh_token } = z.object({ refresh_token: z.string().min(20).max(200) }).parse(req.body);
      await revokeRefresh(db, refresh_token);
      return { status: 'SUCCESS' };
    });

    // Called by Google's servers after a rewarded ad finishes (AdMob server-side verification).
    a.get('/v1/ads/admob-ssv', async (req, reply) => {
      const raw = req.url.includes('?') ? req.url.slice(req.url.indexOf('?') + 1) : '';
      await recordReceipt(db, await verifyAdmobCallback(raw, adKeys));
      return reply.status(200).send({ ok: true });
    });

    // ---- steps and wallet
    a.post('/v1/steps/ingest', async (req) => {
      const s = await activeWalker(req);
      const b = stepBody.parse(req.body);
      const open = await activeSession(db, s.userId);
      if (!open) throw new AppError(409, 'ERR_NO_SESSION', 'Watch an ad to start a walking session first');
      const r = await ingestStepWindow(db, {
        userId: s.userId,
        sessionId: open.sessionId,
        startTs: new Date(b.start_timestamp),
        endTs: new Date(b.end_timestamp),
        steps: b.step_delta,
        distanceM: b.distance_meters ?? null,
        recordingMethod: b.recording_method,
        dominantActivity: b.dominant_activity,
        dataOrigin: b.data_origin ?? null,
      });
      const bal = await db.query<{ balance: string }>(
        `SELECT balance FROM accounts WHERE kind = 'USER_WALLET' AND owner_id = $1`,
        [s.userId],
      );
      return {
        status: r.status,
        validated_steps: r.validatedSteps,
        kamai_pending: r.kamaiMinted,
        kamai_credited: r.credited,
        current_balance: bal.rows[0].balance,
        flag_reason: r.flagReason,
        daily_steps_counted: r.dailyStepsCounted,
        daily_step_cap: r.dailyStepCap,
        bonus_kamai: r.bonusKamai,
        streak_days: r.streakDays,
        plus: r.plus,
      };
    });

    // ---- walk sessions: ad -> start, walk, end -> ad -> credit
    a.post('/v1/session/start', async (req, reply) => {
      const s = await activeWalker(req);
      const { ad_token } = z.object({ ad_token: z.string().min(8).max(200) }).parse(req.body);
      const r = await startSession(db, ads, s.userId, ad_token);
      return reply.status(201).send({ status: 'SUCCESS', session_id: r.sessionId, started_at: r.startedAt });
    });

    a.post('/v1/session/end', async (req) => {
      const s = await activeWalker(req);
      const { ad_token } = z.object({ ad_token: z.string().min(8).max(200) }).parse(req.body);
      const r = await endSession(db, ads, s.userId, ad_token);
      return {
        status: 'SUCCESS', session_id: r.sessionId, steps: r.steps, kamai_credited: r.kamaiMinted,
        bonus_kamai: r.bonusKamai, streak_days: r.streakDays, current_balance: r.balance, duration_minutes: r.durationMinutes,
      };
    });

    a.get('/v1/session', async (req) => {
      const s = walker(req);
      const open = await activeSession(db, s.userId);
      return open
        ? { active: true, session_id: open.sessionId, started_at: open.startedAt, steps: open.steps, kamai_pending: open.pendingKamai }
        : { active: false };
    });

    a.get('/v1/wallet', async (req) => {
      const s = walker(req);
      const bal = await db.query<{ balance: string }>(
        `SELECT balance FROM accounts WHERE kind = 'USER_WALLET' AND owner_id = $1`,
        [s.userId],
      );
      const today = await db.query<{ used: number }>(
        `SELECT COALESCE(SUM(validated_steps), 0)::int AS used FROM step_windows
          WHERE user_id = $1 AND valid
            AND (start_ts AT TIME ZONE '${RULES.timezone}')::date = (now() AT TIME ZONE '${RULES.timezone}')::date`,
        [s.userId],
      );
      const g = await growthSummary(db, s.userId);
      const life = await db.query<{ steps: number; kamai: string; walks: number; best_day: number; vouchers: number }>(
        `SELECT (SELECT COALESCE(SUM(validated_steps), 0)::int FROM step_windows WHERE user_id = $1 AND valid) AS steps,
                (SELECT COALESCE(SUM(kamai_minted + bonus_kamai), 0)::text FROM walk_sessions WHERE user_id = $1 AND status = 'ENDED') AS kamai,
                (SELECT COUNT(*)::int FROM walk_sessions WHERE user_id = $1 AND status = 'ENDED') AS walks,
                (SELECT COALESCE(MAX(d), 0)::int FROM (SELECT SUM(validated_steps) AS d FROM step_windows WHERE user_id = $1 AND valid
                   GROUP BY (start_ts AT TIME ZONE '${RULES.timezone}')::date) x) AS best_day,
                (SELECT COUNT(*)::int FROM vouchers WHERE user_id = $1) AS vouchers`,
        [s.userId],
      );
      const L = life.rows[0];
      return {
        campus: (await db.query<{ campus: string | null }>('SELECT campus FROM users WHERE user_id = $1', [s.userId])).rows[0]?.campus ?? null,
        lifetime_steps: Number(L.steps),
        lifetime_kamai: L.kamai,
        walks_total: Number(L.walks),
        best_day_steps: Number(L.best_day),
        vouchers_total: Number(L.vouchers),
        kamai_balance: bal.rows[0].balance,
        steps_today: Number(today.rows[0].used),
        daily_step_cap: g.tier.dailyStepCap,
        plus: g.tier.plus,
        plus_until: g.plus_until,
        streak_days: g.streak_days,
        streak_done_today: g.streak_done_today,
        referral_code: g.referral_code,
        referrals_rewarded: g.referrals_rewarded,
        referral_bonus_kamai: g.referral_bonus_kamai,
        session_active: (await activeSession(db, s.userId)) !== null,
      };
    });

    // Past walks and vouchers, newest first.
    a.get('/v1/history', async (req) => {
      const s = walker(req);
      const walks = await db.query(
        `SELECT session_id, started_at, ended_at, steps, (kamai_minted + bonus_kamai)::text AS kamai
           FROM walk_sessions WHERE user_id = $1 AND status = 'ENDED' ORDER BY started_at DESC LIMIT 30`,
        [s.userId],
      );
      const vouchers = await db.query(
        `SELECT v.voucher_id, v.status, v.cost_kamai::text AS cost_kamai, v.created_at, v.expires_at, o.title, m.business_name
           FROM vouchers v JOIN offers o ON o.offer_id = v.offer_id JOIN merchants m ON m.merchant_id = v.merchant_id
          WHERE v.user_id = $1 ORDER BY v.created_at DESC LIMIT 20`,
        [s.userId],
      );
      return { walks: walks.rows, vouchers: vouchers.rows };
    });

    a.delete('/v1/me', async (req) => {
      const s = walker(req);
      await deleteAccount(db, s.userId);
      return { status: 'SUCCESS' };
    });

    a.post('/v1/referral/apply', async (req) => {
      const s = await activeWalker(req);
      const { referral_code } = z.object({ referral_code: z.string().min(4).max(20) }).parse(req.body);
      await db.tx((q) => applyReferral(q, s.userId, referral_code));
      return { status: 'SUCCESS' };
    });

    // ---- quests and league
    a.get('/v1/quests', async (req) => ({ quests: await questsToday(db, (await activeWalker(req)).userId) }));
    a.post('/v1/quests/:id/claim', async (req) => {
      const s = await activeWalker(req);
      const { id } = z.object({ id: z.string().max(40) }).parse(req.params);
      return claimQuest(db, s.userId, id);
    });
    a.post('/v1/me/campus', async (req) => setCampus(db, (await activeWalker(req)).userId, z.object({ campus: z.string().max(20) }).parse(req.body).campus));
    a.get('/v1/league', async (req) => leagueWeek(db, (await activeWalker(req)).userId));

    // ---- marketplace
    a.get('/v1/offers', async (req) => {
      walker(req);
      const r = await db.query(
        `SELECT o.offer_id, o.title, o.cost_kamai, m.business_name, m.address_text, m.lat, m.lng
           FROM offers o JOIN merchants m USING (merchant_id) WHERE o.active ORDER BY o.cost_kamai, o.title`,
      );
      return { offers: r.rows };
    });

    a.post('/v1/marketplace/vouchers/purchase', async (req, reply) => {
      const s = await activeWalker(req);
      const { offer_id } = z.object({ offer_id: z.uuid() }).parse(req.body);
      const v = await purchaseVoucher(db, secrets.voucher, s.userId, offer_id);
      return reply.status(201).send({
        voucher_id: v.voucherId,
        qr_payload: v.qrPayload,
        short_code: v.shortCode,
        expires_at: v.expiresAt,
        remaining_balance: v.remainingBalance,
      });
    });

    // ---- merchant portal
    a.post('/v1/merchant/redeem', async (req) => {
      const s = staff(req);
      const { token_or_code } = z.object({ token_or_code: z.string().min(6).max(300) }).parse(req.body);
      const r = await redeemVoucher(db, secrets.voucher, s.merchantId, token_or_code);
      return { status: r.status, offer_title: r.offerTitle ?? null, cost_kamai: r.costKamai ?? null };
    });

    a.get('/v1/merchant/redemptions', async (req) => {
      const s = staff(req);
      const r = await db.query(
        `SELECT v.redeemed_at, o.title, v.cost_kamai, right(v.voucher_id::text, 6) AS ref
           FROM vouchers v JOIN offers o USING (offer_id)
          WHERE v.merchant_id = $1 AND v.status = 'REDEEMED'
          ORDER BY v.redeemed_at DESC LIMIT 50`,
        [s.merchantId],
      );
      return { redemptions: r.rows };
    });

    // Public legal pages (Google Play needs a privacy policy URL).
    for (const page of ['privacy', 'terms'] as const) {
      a.get(`/${page}`, async (_req, reply) =>
        reply.type('text/html; charset=utf-8').header('cache-control', 'public, max-age=3600').send(readFileSync(join(here, '..', 'legal', `${page}.html`))),
      );
    }

    a.get('/partner', async (_req, reply) =>
      reply.type('text/html; charset=utf-8').send(readFileSync(join(here, '..', 'merchant-web', 'index.html'))),
    );
  });

  return app;
}
