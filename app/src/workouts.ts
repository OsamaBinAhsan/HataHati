import * as SecureStore from 'expo-secure-store';

export type Logged = { t: number; k: string; s: number };
const KEY = 'workouts';

/** Workouts done with the phone only are kept on the phone: they count for badges and the streak display, not for Kamai. */
export async function readWorkouts(): Promise<Logged[]> {
  try { return JSON.parse((await SecureStore.getItemAsync(KEY)) ?? '[]') as Logged[]; } catch { return []; }
}
export async function logWorkout(k: string, seconds: number): Promise<Logged[]> {
  const all = [...(await readWorkouts()), { t: Date.now(), k, s: Math.round(seconds) }].slice(-40);
  try { await SecureStore.setItemAsync(KEY, JSON.stringify(all)); } catch { /* keep going */ }
  return all;
}
