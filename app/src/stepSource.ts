import * as SecureStore from 'expo-secure-store';
import { healthState, readSteps } from './health';
import { readCounter, sensorAvailable, sensorPermission } from '../modules/step-sensor';

export type Source = 'sensor' | 'health';
export type StepState = 'ready' | 'denied' | 'unavailable' | 'update';

/** A point in time from which steps are counted. For the hardware counter it also holds the counter's value. */
export type Marker = { source: Source; at: number; counter?: number };
export type Delta = { steps: number; next: Marker; method: 'AUTOMATIC' | 'ACTIVE' | 'MANUAL' | 'UNKNOWN'; origin: string | null };

const KEY = 'steps.source';

/**
 * Chooses where steps come from. The phone's own step counter comes first: it needs no other app, keeps counting
 * with the screen off and cannot be typed in by hand. Health Connect is the backup for phones without one.
 */
export async function prepare(askPermission: boolean): Promise<{ state: StepState; source: Source | null }> {
  let sensorDenied = false;
  if (sensorAvailable()) {
    if (await sensorPermission(askPermission)) {
      SecureStore.setItemAsync(KEY, 'sensor').catch(() => {});
      return { state: 'ready', source: 'sensor' };
    }
    sensorDenied = true;
  }
  const h = await healthState(askPermission && !sensorDenied).catch(() => 'unavailable' as const);
  if (h === 'ready') return { state: 'ready', source: 'health' };
  if (sensorDenied || h === 'denied') return { state: 'denied', source: null };
  return { state: h, source: null };
}

export async function mark(source: Source): Promise<Marker> {
  if (source === 'sensor') {
    const c = await readCounter();
    return { source, at: Date.now(), counter: c ?? undefined };
  }
  return { source, at: Date.now() };
}

/** Steps taken since a marker, and the marker to continue from. Returns null when no reading is possible right now. */
export async function stepsSince(m: Marker, now = Date.now()): Promise<Delta | null> {
  if (m.source === 'sensor') {
    const c = await readCounter();
    if (c === null) return null;
    // No starting value yet (the sensor was slow at the start): take it now and count from here.
    if (m.counter === undefined) return { steps: 0, next: { source: 'sensor', at: Date.now(), counter: c }, method: 'AUTOMATIC', origin: 'step_sensor' };
    // The counter restarts when the phone restarts, so a smaller value means everything since boot is new.
    const steps = c >= m.counter ? c - m.counter : c;
    return { steps: Math.max(0, Math.round(steps)), next: { source: 'sensor', at: Date.now(), counter: c }, method: 'AUTOMATIC', origin: 'step_sensor' };
  }
  const w = await readSteps(new Date(m.at), new Date(now));
  return { steps: w.steps, next: { source: 'health', at: now }, method: w.method, origin: w.origin };
}
