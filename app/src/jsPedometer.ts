import { Accelerometer } from 'expo-sensors';

// Step counting from the accelerometer in JS: no custom native code, works on any phone while the app is open.
let steps = 0, events = 0, mag = 0, on = false;
let gravity = 9.81, prev = 0, rising = false, lastAt = 0;

export function startJs(): boolean {
  if (on) return true;
  on = true;
  Accelerometer.setUpdateInterval(20);
  Accelerometer.addListener(({ x, y, z }) => {
    events++;
    mag = Math.sqrt(x * x + y * y + z * z) * 9.81;
    gravity = gravity * 0.98 + mag * 0.02;
    const sm = prev * 0.5 + (mag - gravity) * 0.5;
    prev = sm;
    const now = Date.now();
    if (sm > 0.7 && !rising && now - lastAt > 250) { steps++; lastAt = now; rising = true; }
    if (sm < 0.2) rising = false;
  });
  return true;
}
export const jsSteps = () => steps;
export const jsDiag = () => `js accel events=${events} (mag ${mag.toFixed(1)}), steps=${steps}`;
