import { requireOptionalNativeModule } from 'expo';
import { PermissionsAndroid, Platform } from 'react-native';

type Native = { isAvailable(): boolean; readCounter(): Promise<number> };
const native = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('StepSensor') : null;

export const sensorAvailable = (): boolean => {
  try { return native?.isAvailable() ?? false; } catch { return false; }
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
  for (let i = 0; i < 2; i++) {
    try {
      const v = await native.readCounter();
      if (v >= 0) return v;
      if (v === -1) return null;
    } catch { /* try once more */ }
  }
  return null;
}
