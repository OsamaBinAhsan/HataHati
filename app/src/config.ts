// Everything that differs between a test build and a store build comes from EXPO_PUBLIC_* variables (see eas.json).
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:3000').replace(/\/$/, '');
/** 1 = skip real ads and use the backend's dev ad tokens. Only works against a non-production backend. */
export const DEV_ADS = process.env.EXPO_PUBLIC_DEV_ADS === '1';
/** AdMob rewarded ad unit id. Empty = Google's test ad. */
export const ADMOB_REWARDED_UNIT = process.env.EXPO_PUBLIC_ADMOB_REWARDED ?? '';
/** Raster map tiles. OpenStreetMap's free servers are for light use only; switch to a paid tile service before a big launch. */
/** Where the phone looks first when it has no GPS fix yet (NSU, Bashundhara). */
export const DEFAULT_CENTER = { lat: 23.8151, lng: 90.4256 };
export const SYNC_EVERY_MS = 5 * 60_000;
export const LIVE_EVERY_MS = 2_000;
export const KAMAI_PER_1000_STEPS = 0.5;
/** OAuth *web* client id from Google Cloud (not the Android one). Empty hides the Google button. */
export const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '';
/** 0 hides sign-in by phone number (use when the server has no SMS provider). */
export const PHONE_LOGIN = process.env.EXPO_PUBLIC_PHONE_LOGIN !== '0';
export const API_HOST = API_URL.replace(/^https?:\/\//, '');

// Same numbers as the server's rules: the ground covered limits the steps, and tells us roughly how many a walker took.
export const MIN_WALK_STRIDE_M = 0.4;
export const DISTANCE_SLACK_STEPS = 15;
export const TYPICAL_STRIDE_M = 0.75;
