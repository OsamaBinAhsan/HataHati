import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, ApiError, cacheGet, cacheSet } from '../api';
import { Button, Card, H1, Muted } from '../components/ui';
import { useT } from '../i18n';
import { F, useTheme } from '../theme';
import type { Pal } from '../theme';

type Quest = { id: string; kind: string; target: number; bonus_kamai: string; progress: number; done: boolean; claimed: boolean };
type League = { rows: { rank: number; name: string; steps: number; you: boolean }[]; you: { rank: number; steps: number } | null; size: number; campuses: { campus: string; steps: number; walkers: number }[]; my_campus: string | null };
const CAMPUSES = ['NSU', 'IUB', 'BRAC', 'UIU', 'AIUB', 'Other'];
const BARS = ['#F2336D', '#12B5A0', '#FFB300', '#7B5CFF', '#2F7BFF', '#8A8FB0'];
const DOTS = ['#12B5A0', '#F2336D', '#101B3B', '#FFB300', '#7B5CFF', '#2F7BFF'];

export function LeagueScreen({ refresh }: { refresh: () => void }) {
  const { t, lang } = useT();
  const { C } = useTheme();
  const s = useMemo(() => mk(C), [C]);
  const bn = lang === 'bn';
  const num = (n: number | string) => { const x = Number(n).toLocaleString('en'); return bn ? x.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]) : x; };
  const [quests, setQuests] = useState<Quest[]>([]);
  const [lg, setLg] = useState<League | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [q, l] = await Promise.all([api<{ quests: Quest[] }>('GET', '/v1/quests'), api<League>('GET', '/v1/league')]);
      setQuests(q.quests); setLg(l); cacheSet('quests', q.quests); cacheSet('league', l);
    } catch { /* keep what is on screen */ } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    cacheGet<Quest[]>('quests').then((c) => c && setQuests((cur) => (cur.length ? cur : c)));
    cacheGet<League>('league').then((c) => c && setLg((cur) => cur ?? c));
    load();
  }, [load]);

  const pickCampus = async (c: string) => {
    try { await api('POST', '/v1/me/campus', { campus: c }); await load(); } catch (e) { Alert.alert(t('error'), e instanceof ApiError ? e.message : t('error')); }
  };
  const claim = async (q: Quest) => {
    setBusy(q.id);
    try { await api('POST', `/v1/quests/${q.id}/claim`); await load(); refresh(); }
    catch (e) { Alert.alert(t('error'), e instanceof ApiError ? e.message : t('error')); }
    finally { setBusy(null); }
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.paper }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 28 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
        <H1>{t('leagueT')}</H1>

        <Text style={s.h2}>{t('questsT')}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
          {quests.map((q) => (
            <View key={q.id} style={[s.quest, q.claimed && { opacity: 0.6 }]}>
              <Text style={s.qT}>{t(`q_${q.id}` as 'q_steps3k')}</Text>
              <Text style={s.qB}>{t('questBonus', { n: num(q.bonus_kamai) })}</Text>
              <View style={s.track}><View style={[s.fill, { width: `${(q.progress / q.target) * 100}%` }]} /></View>
              <Text style={s.qP}>{num(q.progress)} / {num(q.target)}</Text>
              {q.claimed ? <Text style={s.qDone}>✓ {t('claimed')}</Text>
                : q.done ? <Button label={t('claim')} onPress={() => claim(q)} busy={busy === q.id} style={{ minHeight: 44, paddingVertical: 6 }} /> : null}
            </View>
          ))}
        </ScrollView>

        <Text style={s.h2}>{t('campusT')}</Text>
        <Card style={{ gap: 10 }}>
          {lg && lg.campuses.length === 0 ? <Muted>{t('leagueEmpty')}</Muted> : null}
          {lg?.campuses.map((c, i) => {
            const top = lg.campuses[0].steps || 1;
            return (
              <View key={c.campus} style={{ gap: 4 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={[s.name, { fontWeight: '800' }]}>{c.campus}{c.campus === lg.my_campus ? '  ★' : ''}</Text>
                  <Text style={s.steps}>{num(c.steps)}</Text>
                </View>
                <View style={s.cTrack}><View style={[s.cFill, { width: `${(c.steps / top) * 100}%`, backgroundColor: BARS[CAMPUSES.indexOf(c.campus) % BARS.length] }]} /></View>
              </View>
            );
          })}
          <Text style={[s.qP, { marginTop: 4 }]}>{lg?.my_campus ? t('campusMine', { c: lg.my_campus }) : t('campusPick')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {CAMPUSES.map((c) => (
              <Pressable key={c} accessibilityRole="button" accessibilityState={{ selected: lg?.my_campus === c }} onPress={() => pickCampus(c)} style={[s.chip, lg?.my_campus === c && { backgroundColor: C.btnDark, borderColor: C.btnDark }]}>
                <Text style={{ color: lg?.my_campus === c ? '#fff' : C.text, fontWeight: '700', fontSize: 13 }}>{c}</Text>
              </Pressable>
            ))}
          </View>
        </Card>

        <Text style={s.h2}>{t('topWalkers')}</Text>
        <Card style={{ gap: 4 }}>
          <Text style={s.you}>{lg?.you ? t('leagueYou', { n: num(lg.you.rank), s: num(lg.you.steps) }) : t('leagueNone')}</Text>
          {lg && lg.rows.length === 0 ? <Muted>{t('leagueEmpty')}</Muted> : null}
          {lg?.rows.map((r) => (
            <View key={r.rank} style={[s.row, r.you && { backgroundColor: C.soft, borderColor: C.pink, borderWidth: 1.5 }]}>
              <Text style={s.rank}>{num(r.rank)}</Text>
              <View style={[s.avatar, { backgroundColor: DOTS[r.rank % DOTS.length] }]}><Text style={s.avatarT}>{(r.you ? t('walkerName') : r.name.replace('Walker ', '')).slice(0, 1).toUpperCase()}</Text></View>
              <Text style={[s.name, r.you && { fontWeight: '800' }]}>{r.you ? `${t('walkerName')} ★` : r.name}</Text>
              <Text style={s.steps}>{num(r.steps)}</Text>
            </View>
          ))}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const mk = (C: Pal) => StyleSheet.create({
  cTrack: { height: 14, borderRadius: 14, backgroundColor: C.soft, overflow: 'hidden' },
  cFill: { height: '100%', borderRadius: 14 },
  chip: { borderWidth: 1.5, borderColor: C.line, borderRadius: 99, paddingHorizontal: 13, paddingVertical: 6, backgroundColor: C.card },
  avatar: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  avatarT: { color: '#fff', fontWeight: '800' },
  h2: { fontSize: 19, fontWeight: '800', color: C.text },
  quest: { width: 210, backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 22, padding: 14, gap: 8 },
  qT: { fontSize: 16, fontWeight: '800', color: C.text },
  qB: { color: C.green, fontWeight: '800', fontFamily: F.display, fontSize: 16 },
  track: { height: 10, borderRadius: 10, backgroundColor: C.soft, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: '#FFB300', borderRadius: 10 },
  qP: { color: C.muted, fontSize: 13 },
  qDone: { color: C.green, fontWeight: '800' },
  you: { fontSize: 16, fontWeight: '800', color: C.text, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, paddingHorizontal: 8, borderRadius: 12 },
  rank: { width: 28, fontSize: 18, color: C.muted, fontFamily: F.display },
  name: { flex: 1, color: C.text, fontSize: 15 },
  steps: { color: C.text, fontFamily: F.display, fontSize: 16 },
});
