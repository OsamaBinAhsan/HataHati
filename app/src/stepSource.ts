import * as SecureStore from 'expo-secure-store';
import { healthState, readSteps } from './health';
import { readCounter, sensorAvailable, sensorPermission, softAvailable, softSteps, startSoft } from '../modules/step-sensor';

export type Source = 'sensor' | 'soft' | 'health';
export type StepState = 'ready' | 'denied' | 'unavailable' | 'update';

/** A point in time from which steps are counted. For the hardware counter it also holds the counter's value. */
export type Marker = { source: Source; at: number; counter?: number };
export type Delta = { steps: number; next: Marker; method: 'AUTOMATIC' | 'ACTIVE' | 'MANUAL' | 'UNKNOWN'; origin: string | null };

const KEY = 'steps.source';

/**
 * Chooses where steps come from, best first: the phone's hardware step counter (keeps counting with the screen off,
 * cannot be typed in), then a motion-sensor pedometer (works on any phone while the walk screen is open), then Health
 * Connect. A source is only chosen once it has actually answered, so a silent sensor never leaves a walk at zero.
 */
export async function prepare(askPermission: boolean): Promise<{ state: StepState; source: Source | null; why: string }> {
  let why = '';
  if (sensorAvailable()) {
    if (await sensorPermission(askPermission)) {
      if ((await readCounter()) !== null) { SecureStore.setItemAsync(KEY, 'sensor').catch(() => {}); return { state: 'ready', source: 'sensor', why: 'hardware counter' }; }
      why = 'hardware counter silent';
    } else why = 'activity permission off';
  } else why = 'no hardware counter';
  if (softAvailable() && startSoft()) return { state: 'ready', source: 'soft', why: `${why}; motion sensor` };
  const h = await healthState(askPermission).catch(() => 'unavailable' as const);
  if (h === 'ready') return { state: 'ready', source: 'health', why: `${why}; Health Connect` };
  return { state: h === 'denied' ? 'denied' : h, source: null, why };
}

export async function mark(source: Source): Promise<Marker> {
  if (source === 'sensor') {
    const c = await readCounter();
    return { source, at: Date.now(), counter: c ?? undefined };
  }
  if (source === 'soft') { startSoft(); return { source, at: Date.now(), counter: softSteps() ?? 0 }; }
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
  if (m.source === 'soft') {
    startSoft();
    const c = softSteps();
    if (c === null) return null;
    const steps = c >= (m.counter ?? 0) ? c - (m.counter ?? 0) : c; // the total restarts when the app does
    return { steps: Math.max(0, Math.round(steps)), next: { source: 'soft', at: Date.now(), counter: c }, method: 'UNKNOWN', origin: 'motion_sensor' };
  }
  const w = await readSteps(new Date(m.at), new Date(now));
  return { steps: w.steps, next: { source: 'health', at: now }, method: w.method, origin: w.origin };
}
