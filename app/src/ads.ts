import * as Crypto from 'expo-crypto';
// The ads library is loaded only when an ad is needed, so a problem inside it cannot stop the app from opening.
const loadAds = () => require('react-native-google-mobile-ads') as typeof import('react-native-google-mobile-ads');
import { ADMOB_REWARDED_UNIT, DEV_ADS } from './config';
import { ApiError } from './api';

export type AdPurpose = 'START' | 'END';

let initialised = false;
export async function initAds() {
  if (DEV_ADS || initialised) return;
  initialised = true;
  await loadAds().default().initialize();
}

const ALNUM = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
function nonce(len = 24): string {
  const bytes = Crypto.getRandomBytes(len);
  let s = '';
  for (const b of bytes) s += ALNUM[b % ALNUM.length];
  return s;
}

/**
 * Shows a rewarded ad and resolves with the token to send to our server.
 * The token is a random nonce we also hand to AdMob as custom_data, so Google's signed callback
 * to our server proves this walker finished this ad. If the ad is closed early we throw.
 */
export function showRewardedAd(userId: string, purpose: AdPurpose): Promise<string> {
  const token = nonce();
  if (DEV_ADS) return new Promise((resolve) => setTimeout(() => resolve(`dev-ad-${token}`), 1500));

  const { AdEventType, RewardedAd, RewardedAdEventType, TestIds } = loadAds();
  return new Promise((resolve, reject) => {
    const ad = RewardedAd.createForAdRequest(ADMOB_REWARDED_UNIT || TestIds.REWARDED, {
      serverSideVerificationOptions: { userId, customData: `${purpose}:${token}` },
    });
    let earned = false;
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsubs.forEach((u) => u());
      fn();
    };
    const unsubs = [
      ad.addAdEventListener(RewardedAdEventType.LOADED, () => {
        ad.show().catch((e) => done(() => reject(new ApiError(0, 'ERR_AD_SHOW', String(e)))));
      }),
      ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
        earned = true;
      }),
      ad.addAdEventListener(AdEventType.CLOSED, () => {
        done(() => (earned ? resolve(token) : reject(new ApiError(0, 'ERR_AD_INCOMPLETE', 'ad closed early'))));
      }),
      ad.addAdEventListener(AdEventType.ERROR, (e) => {
        done(() => reject(new ApiError(0, 'ERR_AD_UNAVAILABLE', String(e?.message ?? e))));
      }),
    ];
    const timer = setTimeout(() => done(() => reject(new ApiError(0, 'ERR_AD_UNAVAILABLE', 'ad load timeout'))), 25_000);
    ad.load();
  });
}

/**
 * Google tells our server a few seconds after the ad closes, so the first try can arrive too early.
 * Retry only while the server says it has not heard from Google yet.
 */
export async function withAdRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'ERR_AD_NOT_VERIFIED' && i < 10) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      throw e;
    }
  }
}
