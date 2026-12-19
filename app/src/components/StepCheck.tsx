import React, { useEffect, useRef, useState, useMemo} from 'react';
import { Text, View } from 'react-native';
import { readSteps } from '../health';
import { useT } from '../i18n';
import { mark, prepare, stepsSince, type Marker } from '../stepSource';
import { diag, moduleLoaded, readCounter, sensorAvailable, sensorPermission, softAvailable } from '../../modules/step-sensor';
import { useTheme } from '../theme';
import type { Pal } from '../theme';
import { Button, Card, Muted } from './ui';

/**
 * Lets a person test step counting without starting a walk: press start, take about 20 steps, and compare the
 * numbers to what they actually walked. Shows both sources so a faulty one is easy to spot.
 */
export function StepCheck() {
  const { C } = useTheme();
  const { lang } = useT();
  const bn = lang === 'bn';
  const [running, setRunning] = useState(false);
  const [sensor, setSensor] = useState<number | null>(null);
  const [health, setHealth] = useState<number | null>(null);
  const [info, setInfo] = useState<string>('');
  const m = useRef<{ sensor: Marker; health: Marker; soft: Marker } | null>(null);
  const [soft, setSoft] = useState<number | null>(null);
  const [raw, setRaw] = useState('');

  const tick = async () => {
    if (!m.current) return;
    try { const d = await stepsSince(m.current.sensor); setSensor(d ? d.steps : null); } catch { setSensor(null); }
    try { const d = await stepsSince(m.current.health); setHealth(d ? d.steps : null); } catch { setHealth(null); }
    try { const d = await stepsSince(m.current.soft); setSoft(d ? d.steps : null); } catch { setSoft(null); }
    setRaw(diag());
  };

  useEffect(() => {
    if (!running) return;
    tick();
    const id = setInterval(tick, 2000);
    return () => clearInterval(id);
  }, [running]);

  const start = async () => {
    const p = await prepare(true);
    const hasSensor = sensorAvailable() && (await readCounter()) !== null;
    let method = '';
    try { method = (await readSteps(new Date(Date.now() - 3_600_000), new Date())).method; } catch { /* not readable */ }
    const perm = await sensorPermission(false);
    setInfo(
      `module: ${moduleLoaded() ? 'loaded' : 'MISSING'}, activity permission: ${perm ? 'on' : 'OFF'}, accelerometer: ${softAvailable() ? 'yes' : 'no'}\n` +
      `${bn ? 'ফোনের স্টেপ সেন্সর' : 'Phone step sensor'}: ${hasSensor ? (bn ? 'আছে' : 'found') : (bn ? 'নেই' : 'not found')}\n` +
      `${bn ? 'ব্যবহৃত উৎস' : 'Source used for walks'}: ${p.source ?? (bn ? 'কোনোটি নয়' : 'none')} (${p.why})\n` +
      `Health Connect: ${method ? method.toLowerCase() : (bn ? 'কোনো ডেটা নেই' : 'no recent data')}`,
    );
    m.current = { sensor: await mark('sensor'), health: await mark('health'), soft: await mark('soft') };
    setSensor(0); setHealth(0);
    setRunning(true);
  };

  return (
    <Card style={{ gap: 10 }}>
      <Text style={{ fontSize: 18, fontWeight: '800', color: C.text }}>{bn ? 'স্টেপ পরীক্ষা' : 'Step check'}</Text>
      <Muted>
        {bn ? 'শুরু চাপুন, ২০টি পা ফেলুন, তারপর নিচের সংখ্যা মিলিয়ে দেখুন।' : 'Press start, take 20 steps, then compare the numbers below with what you walked.'}
      </Muted>
      {running ? (
        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: 28, fontWeight: '800', color: C.text }}>{sensor === null ? '–' : sensor}</Text>
          <Muted>{bn ? 'ফোনের সেন্সর' : 'Phone sensor'}</Muted>
          <Text style={{ fontSize: 28, fontWeight: '800', color: C.text }}>{soft === null ? '–' : soft}</Text>
          <Muted>{bn ? 'মোশন সেন্সর' : 'Motion sensor'}</Muted>
          <Text style={{ fontSize: 28, fontWeight: '800', color: C.text }}>{health === null ? '–' : health}</Text>
          <Muted>Health Connect {bn ? '(কিছুটা দেরিতে আসতে পারে)' : '(can lag behind)'}</Muted>
          <Muted>{info}</Muted>
          <Muted>{raw}</Muted>
        </View>
      ) : null}
      <Button label={running ? (bn ? 'বন্ধ করুন' : 'Stop') : (bn ? 'শুরু' : 'Start')} kind="dark" onPress={running ? () => setRunning(false) : start} />
    </Card>
  );
}
