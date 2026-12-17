// Everything that differs between a test build and a store build comes from EXPO_PUBLIC_* variables (see eas.json).
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:3000').replace(/\/$/, '');
/** 1 = skip real ads and use the backend's dev ad tokens. Only works against a non-production backend. */
export const DEV_ADS = process.env.EXPO_PUBLIC_DEV_ADS === '1';
/** AdMob rewarded ad unit id. Empty = Google's test ad. */
export const ADMOB_REWARDED_UNIT = process.env.EXPO_PUBLIC_ADMOB_REWARDED ?? '';
/** Raster map tiles. OpenStreetMap's free servers are for light use only; switch to a paid tile service before a big launch. */
export const TILE_URL = process.env.EXPO_PUBLIC_TILE_URL ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const TILE_ATTRIBUTION = process.env.EXPO_PUBLIC_TILE_ATTRIBUTION ?? '© OpenStreetMap contributors';
/** Where the phone looks first when it has no GPS fix yet (NSU, Bashundhara). */
export const DEFAULT_CENTER = { lat: 23.8151, lng: 90.4256 };
export const SYNC_EVERY_MS = 5 * 60_000;
export const LIVE_EVERY_MS = 15_000;
export const KAMAI_PER_1000_STEPS = 1;
