import { createVerify } from 'node:crypto';
import type { AdPurpose, AdVerifier } from './ads.js';
import type { Db } from './db.js';
import { AppError } from './db.js';

export interface KeyProvider {
  /** Returns the PEM public key for a Google key id, or null. */
  pem(keyId: string): Promise<string | null>;
}

const KEYS_URL = 'https://www.gstatic.com/admob/reward/verifier-keys.json';

/** Google's rotating AdMob verifier keys, cached for 24 hours. */
export function googleKeys(fetchFn: typeof fetch = fetch): KeyProvider {
  let cache: { at: number; byId: Map<string, string> } | null = null;
  return {
    async pem(keyId) {
      if (!cache || Date.now() - cache.at > 86_400_000 || !cache.byId.has(keyId)) {
        const res = await fetchFn(KEYS_URL, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) throw new Error(`AdMob key fetch failed: ${res.status}`);
        const body = (await res.json()) as { keys: { keyId: number | string; pem: string }[] };
        cache = { at: Date.now(), byId: new Map(body.keys.map((k) => [String(k.keyId), k.pem])) };
      }
      return cache.byId.get(keyId) ?? null;
    },
  };
}

export interface SsvResult {
  transactionId: string;
  nonce: string;
  userId: string;
  purpose: AdPurpose;
}

/**
 * Checks an AdMob rewarded-ad server-side verification callback.
 * Google signs everything in the query string before "&signature=" with ECDSA (SHA-256) and
 * appends "signature" and "key_id" as the last two parameters.
 * The app sets user_id (the walker) and custom_data ("START:<nonce>" or "END:<nonce>", nonce = 8-64 random
 * letters/digits it generates itself, because the phone never sees Google's transaction_id) before showing the ad.
 */
export async function verifyAdmobCallback(rawQuery: string, keys: KeyProvider): Promise<SsvResult> {
  const bad = () => new AppError(403, 'ERR_SSV_INVALID', 'Invalid ad callback');
  const query = rawQuery.startsWith('?') ? rawQuery.slice(1) : rawQuery;
  const cut = query.indexOf('&signature=');
  if (cut < 0) throw bad();
  const message = query.slice(0, cut);
  const tail = new URLSearchParams(query.slice(cut + 1));
  const sig = tail.get('signature');
  const keyId = tail.get('key_id');
  if (!sig || !keyId) throw bad();
  const pem = await keys.pem(keyId);
  if (!pem) throw bad();
  const ok = createVerify('sha256').update(message).verify(pem, Buffer.from(sig, 'base64url'));
  if (!ok) throw bad();
  const p = new URLSearchParams(message);
  const m = /^(START|END):([A-Za-z0-9]{8,64})$/.exec(p.get('custom_data') ?? '');
  const transactionId = p.get('transaction_id');
  const userId = p.get('user_id');
  if (!m || !transactionId || !userId || !/^[0-9a-f-]{36}$/i.test(userId)) throw bad();
  return { transactionId, nonce: m[2], userId, purpose: m[1] as AdPurpose };
}

export async function recordReceipt(db: Db, r: SsvResult): Promise<void> {
  await db.query(
    `INSERT INTO ad_receipts(transaction_id, user_id, purpose, network, nonce)
     SELECT $1, user_id, $3, 'admob', $4 FROM users WHERE user_id = $2 ON CONFLICT DO NOTHING`,
    [r.transactionId, r.userId, r.purpose, r.nonce],
  );
}

/** The ad token the app sends is the nonce it put in custom_data; it counts only if Google's callback recorded it for that walker and purpose. */
export function admobAds(db: Db): AdVerifier {
  return {
    network: 'admob',
    async verify(userId, purpose, token) {
      const r = await db.query('SELECT 1 FROM ad_receipts WHERE nonce = $1 AND user_id = $2 AND purpose = $3', [token, userId, purpose]);
      return r.rows.length > 0;
    },
  };
}
