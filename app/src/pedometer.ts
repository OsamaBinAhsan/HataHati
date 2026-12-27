import { Pedometer } from 'expo-sensors';

// The phone's own step counter (a dedicated chip, so shaking or vibration does not count). Steps are totalled
// from the moment we subscribe; subscribing once keeps the total running for the whole session of the app.
let total = 0, events = 0, sub: { remove(): void } | null = null;
export let pedometerWhy = 'not checked yet';

/** True once the step counter exists, is allowed, and is being listened to. Only asks for permission when `ask`. */
export async function pedometerReady(ask: boolean): Promise<boolean> {
  try {
    if (!(await Pedometer.isAvailableAsync())) { pedometerWhy = 'this phone reports no step counter'; return false; }
    let p = await Pedometer.getPermissionsAsync();
    if (!p.granted && ask) p = await Pedometer.requestPermissionsAsync();
    if (!p.granted) { pedometerWhy = 'Physical activity permission is off'; return false; }
    pedometerWhy = 'ok';
    sub ??= Pedometer.watchStepCount((r) => { total = r.steps; events++; });
    return true;
  } catch (e) { pedometerWhy = `error: ${e instanceof Error ? e.message : e}`; return false; }
}
export const pedometerSteps = () => total;
export const pedometerDiag = () => `step counter: ${pedometerWhy}, events=${events}, steps=${total}`;
