// Kamai amounts are handled as integer hundredths inside the app to avoid float drift.
export const toCents = (v: string | number): number => Math.round(Number(v) * 100);
export const fromCents = (c: number): string => (c / 100).toFixed(2);
