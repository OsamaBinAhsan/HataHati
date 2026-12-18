import * as Location from 'expo-location';

export type Fix = { lat: number; lng: number; t: number };

export const haversineM = (a: Fix, b: Fix): number => {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

export async function locationAllowed(ask: boolean): Promise<boolean> {
  const cur = await Location.getForegroundPermissionsAsync();
  if (cur.granted) return true;
  if (!ask) return false;
  return (await Location.requestForegroundPermissionsAsync()).granted;
}

/**
 * Distance and the likely way of moving over the fixes recorded in a time range. We keep the GPS route on the
 * phone only: the server gets just the distance. Fixes with poor accuracy or tiny jitter are ignored.
 * Returns null distance when there is too little GPS to say anything, so the server skips its stride check.
 */
export function summarise(fixes: Fix[], from: number, to: number): { distanceM: number | null; activity: 'WALKING' | 'RUNNING' | 'IN_VEHICLE' | 'STILL' | 'UNKNOWN' } {
  const pts = fixes.filter((f) => f.t >= from && f.t <= to);
  if (pts.length < 3) return { distanceM: null, activity: 'UNKNOWN' };
  let dist = 0;
  let maxSpeed = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = haversineM(pts[i - 1], pts[i]);
    const dt = (pts[i].t - pts[i - 1].t) / 1000;
    if (d < 3 || dt <= 0) continue;
    dist += d;
    maxSpeed = Math.max(maxSpeed, d / dt);
  }
  const secs = (pts[pts.length - 1].t - pts[0].t) / 1000;
  const avg = secs > 0 ? dist / secs : 0;
  const kmhAvg = avg * 3.6;
  // Over about 20 km/h on average is not walking or running. The server's own limit is the final word.
  const activity = kmhAvg > 20 ? 'IN_VEHICLE' : kmhAvg > 9 ? 'RUNNING' : dist < 5 ? 'STILL' : 'WALKING';
  return { distanceM: Math.round(dist), activity };
}

/** The phone's last known position, or null. Never prompts unless `ask` is true. */
export async function currentPlace(ask = false): Promise<{ lat: number; lng: number } | null> {
  try {
    if (!(await locationAllowed(ask))) return null;
    const p = (await Location.getLastKnownPositionAsync()) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    return p ? { lat: p.coords.latitude, lng: p.coords.longitude } : null;
  } catch { return null; }
}
