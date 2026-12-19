import * as SecureStore from 'expo-secure-store';
import { API_URL } from './config';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

type Tokens = { access: string; refresh: string };
let tokens: Tokens | null = null;
let onSignedOut: () => void = () => {};
export const setSignedOutHandler = (f: () => void) => (onSignedOut = f);

export async function loadTokens(): Promise<boolean> {
  const raw = await SecureStore.getItemAsync('tokens');
  tokens = raw ? (JSON.parse(raw) as Tokens) : null;
  return tokens !== null;
}
async function saveTokens(t: Tokens | null) {
  tokens = t;
  if (t) await SecureStore.setItemAsync('tokens', JSON.stringify(t));
  else await SecureStore.deleteItemAsync('tokens');
}

async function raw(method: string, path: string, body?: unknown, auth = true): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (auth && tokens) headers.authorization = `Bearer ${tokens.access}`;
  // A free server that has been idle takes up to a minute to wake, so the first call gets a long timeout.
  // Reads are retried once on a network failure, writes never are (a repeated write could be applied twice).
  const attempts = method === 'GET' ? 2 : 1;
  for (let i = 1; ; i++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), warm ? 20_000 : 70_000);
    try {
      const res = await fetch(API_URL + path, { method, headers, signal: ctl.signal, body: body === undefined ? undefined : JSON.stringify(body) });
      warm = true;
      return res;
    } catch {
      if (i >= attempts) throw new ApiError(0, 'ERR_OFFLINE', 'offline');
    } finally {
      clearTimeout(timer);
    }
  }
}

let warm = false;
/** Wakes the server while the app is still opening, so the first real request is not the slow one. */
export function warmUp(): Promise<boolean> {
  return fetch(API_URL + '/healthz').then((r) => { warm = r.ok; return r.ok; }).catch(() => false);
}

/** Last wallet and offers, so the screens show numbers instantly while fresh ones load. */
export async function cacheGet<T>(key: string): Promise<T | null> {
  try { const v = await SecureStore.getItemAsync(`cache.${key}`); return v ? (JSON.parse(v) as T) : null; } catch { return null; }
}
export function cacheSet(key: string, value: unknown) {
  SecureStore.setItemAsync(`cache.${key}`, JSON.stringify(value)).catch(() => {});
}

let refreshing: Promise<boolean> | null = null;
function refresh(): Promise<boolean> {
  if (!tokens) return Promise.resolve(false);
  // One refresh at a time: the server revokes a login if the same refresh token is used twice.
  refreshing ??= (async () => {
    try {
      const res = await raw('POST', '/v1/auth/refresh', { refresh_token: tokens!.refresh }, false);
      if (!res.ok) {
        if (res.status === 401) await saveTokens(null);
        return false;
      }
      const j = await res.json();
      await saveTokens({ access: j.access_token, refresh: j.refresh_token });
      return true;
    } catch {
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/** Reads a reply as JSON. A proxy page ("service starting", 502) is not JSON, so it becomes a clear error instead of a crash. */
async function readJson(res: Response): Promise<any> {
  const text = await res.text();
  if (!text) return {};
  try { return JSON.parse(text); } catch {
    throw new ApiError(res.status, 'ERR_SERVER', `The server answered with an error page (HTTP ${res.status}). It may be restarting. Wait a minute and try again.`);
  }
}

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  let res = await raw(method, path, body);
  if (res.status === 401 && tokens) {
    if (await refresh()) res = await raw(method, path, body);
    else if (!tokens) onSignedOut();
  }
  const json = await readJson(res);
  if (!res.ok) {
    if (res.status === 401 && !tokens) onSignedOut();
    throw new ApiError(res.status, json.code ?? 'ERR_UNKNOWN', json.message ?? 'Error');
  }
  return json as T;
}

export const requestOtp = (phone: string) => api('POST', '/v1/auth/otp-request', { phone_number: phone });

export async function verifyOtp(phone: string, code: string, referral?: string) {
  const res = await raw('POST', '/v1/auth/otp-verify', { phone_number: phone, code, referral_code: referral || undefined }, false);
  const j = await readJson(res);
  if (!res.ok) throw new ApiError(res.status, j.code ?? 'ERR_UNKNOWN', `${j.message ?? 'Error'} (HTTP ${res.status})`);
  await saveTokens({ access: j.access_token, refresh: j.refresh_token });
  return j.user as { user_id: string; role: string };
}

export async function googleLogin(idToken: string, referral?: string) {
  const res = await raw('POST', '/v1/auth/google', { id_token: idToken, referral_code: referral || undefined }, false);
  const j = await readJson(res);
  if (!res.ok) throw new ApiError(res.status, j.code ?? 'ERR_UNKNOWN', `${j.message ?? 'Error'} (HTTP ${res.status})`);
  await saveTokens({ access: j.access_token, refresh: j.refresh_token });
  return j.user as { user_id: string; role: string };
}

export async function signOut() {
  const t = tokens;
  await saveTokens(null);
  try { (require('@react-native-google-signin/google-signin') as typeof import('@react-native-google-signin/google-signin')).GoogleSignin.signOut().catch(() => {}); } catch { /* not signed in with Google */ }
  if (t) await raw('POST', '/v1/auth/logout', { refresh_token: t.refresh }, false).catch(() => {});
}

/** The walker id is the middle part of the access token; AdMob needs it as user_id. */
export function currentUserId(): string | null {
  if (!tokens) return null;
  try {
    const part = tokens.access.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(globalThis.atob ? globalThis.atob(part) : '{}');
    return json.sub ?? json.userId ?? json.user_id ?? null;
  } catch {
    return null;
  }
}

export type Wallet = {
  kamai_balance: string; steps_today: number; daily_step_cap: number; plus: boolean; streak_days: number;
  streak_done_today: boolean; referral_code: string; referrals_rewarded: number; session_active: boolean;
  campus?: string | null; lifetime_steps?: number; lifetime_kamai?: string; walks_total?: number; best_day_steps?: number; vouchers_total?: number;
};
export type Offer = { offer_id: string; title: string; cost_kamai: string; business_name: string; address_text: string; lat?: number | null; lng?: number | null };
export type Voucher = { voucher_id: string; qr_payload: string; short_code: string; expires_at: string; remaining_balance: string; title: string; business: string };
