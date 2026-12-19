import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Figure } from '../components/Figure';
import { Button, Card, H1, Muted } from '../components/ui';
import { EXS, MUSCLE, PROGRAMS } from '../data';
import { Rise } from '../components/fx';
import { useT } from '../i18n';
import { F, useTheme } from '../theme';
import type { Pal } from '../theme';
import { logWorkout } from '../workouts';

type Filter = 'all' | 'free' | 'gym';
const minutes = (steps: number[]) => Math.max(1, Math.round(steps.reduce((a, i) => a + (EXS[i].mode === 'time' ? EXS[i].target : EXS[i].target * 3), 0) / 60 * 1.9));

export function Move() {
  const { t, lang } = useT();
  const { C } = useTheme();
  const s = useMemo(() => mk(C), [C]);
  const bn = lang === 'bn';
  const [f, setF] = useState<Filter>('all');
  const [queue, setQueue] = useState<number[] | null>(null);
  const list = EXS.map((e, i) => ({ e, i })).filter(({ e }) => f === 'all' || (f === 'gym') === e.gym);
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.paper }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 28 }}>
        <H1>{t('moveT')}</H1>
        <View style={s.band}>
          <View style={s.bandIcon}><Text style={{ fontSize: 28 }}>⌚</Text></View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={s.bandT}>{t('bandT')}</Text>
            <Text style={s.bandB}>{t('bandB')}</Text>
          </View>
          <View style={s.soon}><Text style={{ color: '#101B3B', fontWeight: '800', fontSize: 12 }}>{t('bandSoon')}</Text></View>
        </View>
        <Text style={s.h2}>{t('programs')}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
          {PROGRAMS.map((p, k) => (
            <Pressable key={k} accessibilityRole="button" onPress={() => setQueue(p.steps)} style={[s.prog, { backgroundColor: p.bg[0] }]}>
              <View style={s.thumb}><Figure name={EXS[p.steps[0]].key} height={96} still tint="#101B3B" /></View>
              <Text style={s.progT}>{bn ? p.bn : p.en}</Text>
              <Text style={{ color: p.bg[1], fontWeight: '700', fontSize: 12.5 }}>{p.gym ? t('fGym') : t('fFree')} · {p.steps.length} {t('exs')} · {minutes(p.steps)} {t('mn')}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <Text style={s.h2}>{t('exercises')}</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {([['all', t('fAll')], ['free', t('fFree')], ['gym', t('fGym')]] as [Filter, string][]).map(([k, l]) => (
            <Pressable key={k} accessibilityRole="button" accessibilityState={{ selected: f === k }} onPress={() => setF(k)} style={[s.chip, f === k && { backgroundColor: C.btnDark, borderColor: C.btnDark }]}>
              <Text style={{ color: f === k ? '#fff' : C.text, fontWeight: '700', fontSize: 13 }}>{l}</Text>
            </Pressable>
          ))}
        </View>
        {list.map(({ e, i }, n) => (
          <Rise key={e.key} i={n}><Pressable accessibilityRole="button" onPress={() => setQueue([i])} style={s.row}>
            <View style={s.th2}><Figure name={e.key} height={54} still /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.rowT}>{bn ? e.bn : e.en}</Text>
              <Muted>{MUSCLE[lang][e.muscle]}</Muted>
            </View>
            <View style={s.pill}><Text style={{ color: C.text, fontWeight: '700' }}>{e.mode === 'time' ? `${e.target} s` : `${e.target} ×`}</Text></View>
          </Pressable></Rise>
        ))}
      </ScrollView>
      {queue ? <Player queue={queue} onClose={() => setQueue(null)} /> : null}
    </SafeAreaView>
  );
}

function Player({ queue, onClose }: { queue: number[]; onClose: () => void }) {
  const { t, lang } = useT();
  const { C } = useTheme();
  const s = useMemo(() => mk(C), [C]);
  const bn = lang === 'bn';
  const [i, setI] = useState(0);
  const [count, setCount] = useState(0);
  const [running, setRunning] = useState(false);
  const [left, setLeft] = useState(0);
  const [done, setDone] = useState(false);
  const startedAt = useRef(Date.now());
  const e = EXS[queue[i]];
  const timed = e.mode === 'time';

  useEffect(() => { setCount(0); setRunning(false); setLeft(e.target); }, [i, e.target]);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setLeft((l) => { if (l <= 1) { setRunning(false); return 0; } return l - 1; }), 1000);
    return () => clearInterval(id);
  }, [running]);

  const finish = async () => {
    const per = (Date.now() - startedAt.current) / 1000 / queue.length;
    for (const q of queue.slice(0, i + 1)) await logWorkout(EXS[q].key, per);
    setDone(true);
  };
  const reached = timed ? left === 0 : count >= e.target;
  const last = i === queue.length - 1;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.paper }}>
        {done ? (
          <View style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 14 }}>
            <Card style={{ alignItems: 'center', gap: 8, padding: 24 }}>
              <Text style={{ fontSize: 40 }}>💪</Text>
              <Text style={s.big}>{t('woDone')}</Text>
              <Muted style={{ textAlign: 'center' }}>{t('woNote')}</Muted>
            </Card>
            <Button label={t('close')} onPress={onClose} />
          </View>
        ) : (
          <View style={{ flex: 1, padding: 16 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Pressable accessibilityRole="button" accessibilityLabel={t('close')} onPress={onClose} style={s.x}><Text style={{ fontSize: 22, color: C.text }}>✕</Text></Pressable>
              <Muted>{i + 1} {t('of')} {queue.length}</Muted>
            </View>
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
              <View style={s.stage}><Figure name={e.key} height={190} /></View>
              <Text style={s.big}>{bn ? e.bn : e.en}</Text>
              <Muted>{MUSCLE[lang][e.muscle]} · {t('goal')}: {timed ? `${e.target} s` : `${e.target} ${t('repsWord')}`}</Muted>
              <Text style={[s.counter, reached && { color: C.green }]}>{timed ? left : count}</Text>
            </View>
            {timed ? (
              <Button label={running ? '…' : left === 0 ? '✓' : t('start')} kind="dark" disabled={running || left === 0} onPress={() => setRunning(true)} />
            ) : (
              <Button label={t('tapRep')} kind="dark" onPress={() => setCount((c) => c + 1)} />
            )}
            <Button label={last ? t('finish') : t('next')} style={{ marginTop: 10 }} onPress={last ? finish : () => setI(i + 1)} />
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const mk = (C: Pal) => StyleSheet.create({
  band: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#101B3B', borderRadius: 24, padding: 14 },
  bandIcon: { width: 56, height: 56, borderRadius: 18, backgroundColor: '#1d2a5c', alignItems: 'center', justifyContent: 'center' },
  bandT: { color: '#fff', fontSize: 18, fontFamily: F.display },
  bandB: { color: '#ffffffb0', fontSize: 12.5, lineHeight: 17 },
  soon: { backgroundColor: '#FFB300', borderRadius: 99, paddingHorizontal: 10, paddingVertical: 5 },
  h2: { fontSize: 19, fontWeight: '800', color: C.text },
  prog: { width: 210, borderRadius: 24, padding: 12, gap: 6 },
  thumb: { height: 110, borderRadius: 16, backgroundColor: '#ffffff90', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  progT: { fontSize: 17, fontWeight: '800', color: '#101B3B' },
  chip: { borderWidth: 1.5, borderColor: C.line, borderRadius: 99, paddingHorizontal: 13, paddingVertical: 6, backgroundColor: C.card },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 20, padding: 8, paddingRight: 14 },
  th2: { width: 86, height: 62, borderRadius: 14, backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  rowT: { fontSize: 16, fontWeight: '800', color: C.text },
  pill: { backgroundColor: C.soft, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 4 },
  x: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  stage: { width: '100%', borderRadius: 28, backgroundColor: C.soft, alignItems: 'center', paddingVertical: 14 },
  big: { fontSize: 26, fontWeight: '900', color: C.text, textAlign: 'center' },
  counter: { fontSize: 72, fontWeight: '900', color: C.text },
});
