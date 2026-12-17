// Health Connect is loaded only when steps are needed, so a problem inside it cannot stop the app from opening.
const hc = () => require('react-native-health-connect') as typeof import('react-native-health-connect');

export type HealthState = 'ready' | 'unavailable' | 'update' | 'denied';
const STEPS_READ = [{ accessType: 'read' as const, recordType: 'Steps' as const }];

export async function healthState(askPermission: boolean): Promise<HealthState> {
  const { SdkAvailabilityStatus, getGrantedPermissions, getSdkStatus, initialize, requestPermission } = hc();
  const status = await getSdkStatus();
  if (status === SdkAvailabilityStatus.SDK_UNAVAILABLE) return 'unavailable';
  if (status === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) return 'update';
  if (!(await initialize())) return 'unavailable';
  const has = async () => (await getGrantedPermissions()).some((p) => 'recordType' in p && p.recordType === 'Steps' && p.accessType === 'read');
  if (await has()) return 'ready';
  if (!askPermission) return 'denied';
  await requestPermission(STEPS_READ);
  return (await has()) ? 'ready' : 'denied';
}

export const openHealthSettings = () => hc().openHealthConnectSettings();

export type StepWindow = {
  steps: number;
  method: 'AUTOMATIC' | 'ACTIVE' | 'MANUAL' | 'UNKNOWN';
  origin: string | null;
};

/**
 * Steps between two times. The total comes from Health Connect's own aggregate, which already merges
 * duplicates when a phone and a watch both report. The individual records only tell us how the steps were
 * recorded, so manual entries can be flagged and the server can refuse them.
 */
export async function readSteps(start: Date, end: Date): Promise<StepWindow> {
  const { aggregateRecord, readRecords } = hc();
  const timeRangeFilter = { operator: 'between' as const, startTime: start.toISOString(), endTime: end.toISOString() };
  const agg = await aggregateRecord({ recordType: 'Steps', timeRangeFilter });
  const steps = Math.max(0, Math.floor(agg.COUNT_TOTAL ?? 0));
  if (steps === 0) return { steps: 0, method: 'AUTOMATIC', origin: null };
  const { records } = await readRecords('Steps', { timeRangeFilter });
  let method: StepWindow['method'] = 'AUTOMATIC';
  let origin: string | null = null;
  for (const r of records) {
    origin ??= r.metadata?.dataOrigin ?? null;
    const m = r.metadata?.recordingMethod ?? 0;
    if (m === 3) return { steps, method: 'MANUAL', origin: r.metadata?.dataOrigin ?? origin };
    if (m === 0) method = 'UNKNOWN';
    else if (m === 1 && method === 'AUTOMATIC') method = 'ACTIVE';
  }
  return { steps, method, origin };
}
