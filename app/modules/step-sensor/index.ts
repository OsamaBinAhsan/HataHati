import { requireOptionalNativeModule } from 'expo';
import { PermissionsAndroid, Platform } from 'react-native';

type Native = { isAvailable(): boolean; hasAccelerometer(): boolean; readCounter(): Promise<number>; startSoft(): boolean; softSteps(): number; diag(): string };
const native = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('StepSensor') : null;

export const moduleLoaded = (): boolean => native !== null;
export const sensorAvailable = (): boolean => {
  try { return native?.isAvailable() ?? false; } catch { return false; }
};
export const softAvailable = (): boolean => {
  try { return native?.hasAccelerometer() ?? false; } catch { return false; }
};

export async function sensorPermission(ask: boolean): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  if (Platform.Version < 29) return true; // activity recognition is a normal permission before Android 10
  const p = PermissionsAndroid.PERMISSIONS.ACTIVITY_RECOGNITION;
  if (await PermissionsAndroid.check(p)) return true;
  if (!ask) return false;
  return (await PermissionsAndroid.request(p)) === PermissionsAndroid.RESULTS.GRANTED;
}

/** Steps counted by the phone since it last started, or null if the sensor gave no reading. */
export async function readCounter(): Promise<number | null> {
  if (!native) return null;
  try {
    const v = await native.readCounter();
    return v >= 0 ? v : null;
  } catch { return null; }
}

/** Accelerometer pedometer: begins counting now; returns the running total since the app started it. */
export function startSoft(): boolean { try { return native?.startSoft() ?? false; } catch { return false; } }
export function softSteps(): number | null { try { return native ? native.softSteps() : null; } catch { return null; } }

export function diag(): string { try { return native ? native.diag() : 'native module not loaded'; } catch (e) { return 'diag failed'; } }
