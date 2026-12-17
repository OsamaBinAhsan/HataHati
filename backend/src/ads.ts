import type { Queryable } from './db.js';
import { AppError } from './db.js';

export type AdPurpose = 'START' | 'END';

/**
 * Proof that a rewarded ad was watched to the end. In production this must be backed by the ad
 * network's server-side verification (for AdMob: the signed SSV callback, keyed by transaction id),
 * never by what the phone claims. The development verifier below trusts any `dev-ad-...` token.
 */
export interface AdVerifier {
  network: string;
  verify(userId: string, purpose: AdPurpose, token: string): Promise<boolean>;
}

export const devAds: AdVerifier = {
  network: 'dev',
  async verify(_userId, _purpose, token) {
    return /^dev-ad-[A-Za-z0-9]{8,64}$/.test(token);
  },
};

/** Used in production until a real network is wired in: no session can start, which fails safe. */
export const noAds: AdVerifier = {
  network: 'none',
  async verify() {
    return false;
  },
};

/** Throws unless the ad network vouches for this ad. Call BEFORE opening a transaction: a verifier may query the database. */
export async function checkAd(v: AdVerifier, userId: string, purpose: AdPurpose, token: string): Promise<void> {
  if (!(await v.verify(userId, purpose, token))) throw new AppError(402, 'ERR_AD_NOT_VERIFIED', 'Watch the whole ad to continue');
}

/** Marks a verified token as spent so it can never be used twice. Call inside the transaction. */
export async function consumeAd(q: Queryable, network: string, userId: string, purpose: AdPurpose, token: string): Promise<void> {
  const r = await q.query(
    `INSERT INTO ad_views(token, user_id, purpose, network) VALUES ($1, $2, $3, $4) ON CONFLICT (token) DO NOTHING RETURNING token`,
    [token, userId, purpose, network],
  );
  if (r.rows.length === 0) throw new AppError(409, 'ERR_AD_ALREADY_USED', 'That ad was already used. Watch another.');
}
