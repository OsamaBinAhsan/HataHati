import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { api, ApiError, currentUserId } from './api';
import { showRewardedAd, withAdRetry } from './ads';
import { LIVE_EVERY_MS, SYNC_EVERY_MS } from './config';
import { Fix, locationAllowed, summarise } from './geo';
import { healthState, readSteps } from './health';

export type Phase = 'idle' | 'starting' | 'active' | 'ending';
export type Summary = { steps: number; credited: string; bonus: string; streak: number; balance: string; minutes: number };
export type WalkError = 'health_unavailable' | 'health_update' | 'health_denied' | 'ad_incomplete' | 'ad_unavailable' | 'offline' | 'other';

const LAST_END = 'walk.lastEnd';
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

  const fixes = useRef<Fix[]>([]);
  const lastEnd = useRef<number>(0);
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
        if ((p.coords.accuracy ?? 999) > 25) return;
        const f = { lat: p.coords.latitude, lng: p.coords.longitude, t: p.timestamp };
        fixes.current.push(f);
        setTrail((old) => [...old.slice(-600), f]);
      },
    );
  }, []);

  const liveTick = useCallback(async () => {
    if (!session.current) return;
    try {
      const w = await readSteps(new Date(session.current.startedAt), new Date());
      setSteps(w.steps);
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
      const from = Math.max(lastEnd.current, s.startedAt);
      const to = Date.now() - 2000;
      if (to - from < 5000) return true;
      const w = await readSteps(new Date(from), new Date(to));
      if (w.steps === 0) return true;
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
      lastEnd.current = to;
      await SecureStore.setItemAsync(LAST_END, String(to));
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
      const saved = Number(await SecureStore.getItemAsync(LAST_END));
      session.current = { id: s.session_id, startedAt: started };
      lastEnd.current = saved > started ? saved : started;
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
      const h = await healthState(true);
      if (h !== 'ready') {
        setError(h === 'unavailable' ? 'health_unavailable' : h === 'update' ? 'health_update' : 'health_denied');
        setPhase('idle');
        return;
      }
      await locationAllowed(true);
      const token = await showRewardedAd(userId, 'START');
      const r = await withAdRetry(() => api('POST', '/v1/session/start', { ad_token: token }));
      const started = new Date(r.started_at).getTime();
      session.current = { id: r.session_id, startedAt: started };
      lastEnd.current = started;
      await SecureStore.setItemAsync(LAST_END, String(started));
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
      // Send everything first so the steps are on the server before the closing ad is even shown.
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

  return { phase, startedAt, steps, pending, trail, error, errorMsg, notice, summary, start, end, clearSummary: () => setSummary(null), clearError: () => setError(null) };
}
