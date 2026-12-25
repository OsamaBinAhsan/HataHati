import { healthState, readSteps } from './health';
import { pedometerReady, pedometerSteps } from './pedometer';

export type Source = 'sensor' | 'health';
export type StepState = 'ready' | 'denied' | 'unavailable' | 'update';

/** A point in time from which steps are counted. For the hardware counter it also holds the counter's value. */
export type Marker = { source: Source; at: number; counter?: number };
export type Delta = { steps: number; next: Marker; method: 'AUTOMATIC' | 'ACTIVE' | 'MANUAL' | 'UNKNOWN'; origin: string | null };

/**
 * Chooses where steps come from: the phone's hardware step counter (keeps counting with the screen off, cannot be
 * typed in, ignores vibration), else Health Connect. Motion-sensor guessing is deliberately not used: it counts shaking.
 */
export async function prepare(askPermission: boolean): Promise<{ state: StepState; source: Source | null; why: string }> {
  if (await pedometerReady(askPermission)) return { state: 'ready', source: 'sensor', why: 'phone step counter' };
  const why = 'phone step counter unavailable or not allowed';
  const h = await healthState(askPermission).catch(() => 'unavailable' as const);
  if (h === 'ready') return { state: 'ready', source: 'health', why: `${why}; Health Connect` };
  return { state: h === 'denied' ? 'denied' : h, source: null, why };
}

export async function mark(source: Source): Promise<Marker> {
  if (source === 'sensor') { await pedometerReady(false); return { source, at: Date.now(), counter: pedometerSteps() }; }
  return { source, at: Date.now() };
}

/** Steps taken since a marker, and the marker to continue from. Returns null when no reading is possible right now. */
export async function stepsSince(m: Marker, now = Date.now()): Promise<Delta | null> {
  if (m.source === 'sensor') {
    if (!(await pedometerReady(false))) return null;
    const c = pedometerSteps();
    const steps = c >= (m.counter ?? 0) ? c - (m.counter ?? 0) : c; // the total restarts with the app
    return { steps, next: { source: 'sensor', at: Date.now(), counter: c }, method: 'AUTOMATIC', origin: 'step_sensor' };
  }
  const w = await readSteps(new Date(m.at), new Date(now));
  return { steps: w.steps, next: { source: 'health', at: now }, method: w.method, origin: w.origin };
}
