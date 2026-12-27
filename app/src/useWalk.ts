import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { api, ApiError, currentUserId } from './api';
import { showRewardedAd, withAdRetry } from './ads';
import { DISTANCE_SLACK_STEPS, LIVE_EVERY_MS, MIN_WALK_STRIDE_M, SYNC_EVERY_MS, TYPICAL_STRIDE_M } from './config';
import { Fix, locationAllowed, summarise } from './geo';
import { mark, prepare, stepsSince, type Marker } from './stepSource';

export type Phase = 'idle' | 'starting' | 'active' | 'ending';
export type Summary = { steps: number; credited: string; bonus: string; streak: number; balance: string; minutes: number };
export type WalkError = 'health_unavailable' | 'health_update' | 'health_denied' | 'ad_incomplete' | 'ad_unavailable' | 'offline' | 'other';

const MARKS = 'walk.marks';
const classify = (e: unknown): WalkError => {
  if (e instanceof ApiError) {
    if (e.code === 'ERR_OFFLINE') return 'offline';
    if (e.code === 'ERR_AD_INCOMPLETE') return 'ad_incomplete';
    if (e.code === 'ERR_AD_UNAVAILABLE' || e.code === 'ERR_AD_SHOW' || e.code === 'ERR_AD_NOT_VERIFIED') return 'ad_unavailable';
  }
  return 'other';
};

/** The walk: ad, session, step windows every few minutes, ad, credit. All earning rules live on the server. */
export function useWalk(onWalletChange: () => void) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [steps, setSteps] = useState(0);
  const [pending, setPending] = useState('0.00');
  const [trail, setTrail] = useState<Fix[]>([]);
  const [error, setError] = useState<WalkError | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [source, setSource] = useState('');

  const fixes = useRef<Fix[]>([]);
  const marks = useRef<{ start: Marker; last: Marker } | null>(null);
  const session = useRef<{ id: string; startedAt: number } | null>(null);
  const watcher = useRef<Location.LocationSubscription | null>(null);
  const busy = useRef(false);

  const stopGps = () => {
    watcher.current?.remove();
    watcher.current = null;
  };

  const startGps = useCallback(async () => {
    stopGps();
    if (!(await locationAllowed(false))) return;
    watcher.current = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.High, timeInterval: 5000, distanceInterval: 5 },
      (p) => {
        // Poor fixes would add fake distance (or hide real distance), so they are dropped.
        if ((p.coords.accuracy ?? 999) > 50) return;
        const f = { lat: p.coords.latitude, lng: p.coords.longitude, t: p.timestamp };
        fixes.current.push(f);
        setTrail((old) => [...old.slice(-600), f]);
      },
    );
  }, []);

  const liveTick = useCallback(async () => {
    if (!session.current) return;
    try {
      if (!marks.current) return;
      const w = await stepsSince(marks.current.start);
      if (w) {
        // A sensor that answered late: now that it has a starting value, keep it so counting begins from there.
        if (marks.current.start.counter === undefined && w.next.counter !== undefined) {
          marks.current = { start: w.next, last: marks.current.last.counter === undefined ? w.next : marks.current.last };
          SecureStore.setItemAsync(MARKS, JSON.stringify(marks.current)).catch(() => {});
        }
        // Cross-check with GPS: shaking has steps but no distance, and the phone's counter reports a few seconds late,
        // so while walking at walking pace the distance fills the gap on screen. Credit is decided from the real counter.
        const g = summarise(fixes.current, session.current.startedAt, Date.now());
        if (g.distanceM == null) setSteps(w.steps);
        else {
          const filled = g.activity === 'WALKING' ? Math.max(w.steps, Math.floor(g.distanceM / TYPICAL_STRIDE_M)) : w.steps;
          setSteps(Math.min(filled, Math.floor(g.distanceM / MIN_WALK_STRIDE_M) + DISTANCE_SLACK_STEPS));
        }
        setSource(`${w.next.source}${w.next.counter !== undefined ? ` ${Math.round(w.next.counter)}` : ''}`);
      }
    } catch {
      /* Health Connect can be briefly unavailable; the next tick will catch up. */
    }
  }, []);

  /** Sends the steps since the last sync. Returns true if the server took the window (or there was nothing to send). */
  const sync = useCallback(async (): Promise<boolean> => {
    const s = session.current;
    if (!s || busy.current) return true;
    busy.current = true;
    try {
      const m = marks.current;
      if (!m) return true;
      const from = Math.max(m.last.at, s.startedAt);
      if (Date.now() - from < 5000) return true;
      const w = await stepsSince(m.last, Date.now() - 2000);
      if (!w) return false;
      const to = w.next.at;
      if (w.steps === 0) {
        marks.current = { ...m, last: w.next };
        await SecureStore.setItemAsync(MARKS, JSON.stringify(marks.current));
        return true;
      }
      const geo = summarise(fixes.current, from, to);
      try {
        const r = await api('POST', '/v1/steps/ingest', {
          step_delta: w.steps,
          start_timestamp: new Date(from).toISOString(),
          end_timestamp: new Date(to).toISOString(),
          distance_meters: geo.distanceM,
          recording_method: w.method,
          dominant_activity: geo.activity,
          data_origin: w.origin,
        });
        setPending(Number(r.kamai_pending ?? 0).toFixed(2));
        setNotice(r.status !== 'ACCEPTED' && r.flag_reason ? r.flag_reason : null);
      } catch (e) {
        if (!(e instanceof ApiError && e.code === 'ERR_WINDOW_OVERLAP')) throw e;
      }
      marks.current = { ...m, last: w.next };
      await SecureStore.setItemAsync(MARKS, JSON.stringify(marks.current));
      return true;
    } catch {
      return false;
    } finally {
      busy.current = false;
    }
  }, []);

  const resume = useCallback(async () => {
    try {
      const s = await api('GET', '/v1/session');
      if (!s.active) {
        session.current = null;
        setPhase('idle');
        return;
      }
      const started = new Date(s.started_at).getTime();
      session.current = { id: s.session_id, startedAt: started };
      try {
        const saved = JSON.parse((await SecureStore.getItemAsync(MARKS)) ?? 'null');
        marks.current = saved?.start && saved?.last ? saved : null;
      } catch { marks.current = null; }
      if (!marks.current) {
        // No saved position (app data was cleared): count from now rather than losing the walk.
        const src = (await prepare(false)).source;
        if (src) { const m0 = await mark(src); marks.current = { start: m0, last: m0 }; }
      }
      setStartedAt(started);
      setSteps(s.steps ?? 0);
      setPending(Number(s.kamai_pending ?? 0).toFixed(2));
      setPhase('active');
      await startGps();
    } catch {
      /* offline at launch: stay idle, the wallet screen will show the error */
    }
  }, [startGps]);

  useEffect(() => {
    resume();
    return stopGps;
  }, [resume]);

  // While a walk is open: show live steps often, send windows every few minutes, and catch up when the app returns.
  useEffect(() => {
    if (phase !== 'active') return;
    liveTick();
    const live = setInterval(liveTick, LIVE_EVERY_MS);
    const send = setInterval(sync, SYNC_EVERY_MS);
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        liveTick();
        sync();
      }
    });
    return () => {
      clearInterval(live);
      clearInterval(send);
      sub.remove();
    };
  }, [phase, liveTick, sync]);

  const start = useCallback(async () => {
    if (phase !== 'idle') return;
    setError(null);
    setErrorMsg(null);
    setSummary(null);
    const userId = currentUserId();
    if (!userId) return;
    setPhase('starting');
    try {
      const prep = await prepare(true);
      if (prep.state !== 'ready' || !prep.source) {
        setError(prep.state === 'unavailable' ? 'health_unavailable' : prep.state === 'update' ? 'health_update' : 'health_denied');
        setPhase('idle');
        return;
      }
      await locationAllowed(true);
      const token = await showRewardedAd(userId, 'START');
      const r = await withAdRetry(() => api('POST', '/v1/session/start', { ad_token: token }));
      const started = new Date(r.started_at).getTime();
      session.current = { id: r.session_id, startedAt: started };
      const m0 = await mark(prep.source);
      marks.current = { start: m0, last: m0 };
      await SecureStore.setItemAsync(MARKS, JSON.stringify(marks.current));
      fixes.current = [];
      setTrail([]);
      setSteps(0);
      setPending('0.00');
      setNotice(null);
      setStartedAt(started);
      setPhase('active');
      await startGps();
      onWalletChange();
    } catch (e) {
      setError(classify(e));
      setErrorMsg(e instanceof ApiError && e.status > 0 && classify(e) === 'other' ? e.message : null);
      setPhase('idle');
      // The server may already hold a session if the reply was lost.
      if (e instanceof ApiError && (e.code === 'ERR_SESSION_ACTIVE' || e.code === 'ERR_SESSION_EXISTS')) resume();
    }
  }, [phase, startGps, onWalletChange, resume]);

  const end = useCallback(async () => {
    if (phase !== 'active') return;
    setError(null);
    setErrorMsg(null);
    const userId = currentUserId();
    if (!userId) return;
    setPhase('ending');
    try {
      // Phones report steps a few seconds late: wait until the counter stops moving, then send everything first so
      // the steps are on the server before the closing ad is even shown.
      let prev = -1, same = 0;
      for (let i = 0; i < 8 && same < 2 && marks.current; i++) {
        const c = (await stepsSince(marks.current.last).catch(() => null))?.steps ?? -1;
        same = c === prev ? same + 1 : 0;
        prev = c;
        await new Promise((r) => setTimeout(r, 1000));
      }
      if (!(await sync())) throw new ApiError(0, 'ERR_OFFLINE', 'offline');
      const token = await showRewardedAd(userId, 'END');
      const r = await withAdRetry(() => api('POST', '/v1/session/end', { ad_token: token }));
      stopGps();
      session.current = null;
      setSummary({
        steps: r.steps, credited: Number(r.kamai_credited).toFixed(2), bonus: Number(r.bonus_kamai ?? 0).toFixed(2),
        streak: r.streak_days ?? 0, balance: Number(r.current_balance).toFixed(2), minutes: r.duration_minutes ?? 0,
      });
      setPhase('idle');
      setStartedAt(null);
      onWalletChange();
    } catch (e) {
      setError(classify(e));
      setErrorMsg(e instanceof ApiError && classify(e) === 'other' ? e.message : null);
      if (e instanceof ApiError && e.code === 'ERR_NO_SESSION') {
        await resume(); // the walk timed out on the server; go back to idle
        return;
      }
      setPhase('active'); // the walk is still open, nothing was lost
    }
  }, [phase, sync, onWalletChange, resume]);

  return { phase, startedAt, steps, source, pending, trail, error, errorMsg, notice, summary, start, end, clearSummary: () => setSummary(null), clearError: () => setError(null) };
}
