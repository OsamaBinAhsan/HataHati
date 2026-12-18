import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, ApiError, cacheGet, cacheSet } from '../api';
import { Button, Card, H1, Muted } from '../components/ui';
import { useT } from '../i18n';
import { F, useTheme } from '../theme';
import type { Pal } from '../theme';

type Quest = { id: string; kind: string; target: number; bonus_kamai: string; progress: number; done: boolean; claimed: boolean };
type League = { rows: { rank: number; name: string; steps: number; you: boolean }[]; you: { rank: number; steps: number } | null; size: number };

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

        <Text style={s.h2}>{t('leagueWeek')}</Text>
        <Card style={{ gap: 6 }}>
          <Text style={s.you}>{lg?.you ? t('leagueYou', { n: num(lg.you.rank), s: num(lg.you.steps) }) : t('leagueNone')}</Text>
          {lg && lg.rows.length === 0 ? <Muted>{t('leagueEmpty')}</Muted> : null}
          {lg?.rows.map((r) => (
            <View key={r.rank} style={[s.row, r.you && { backgroundColor: C.soft }]}>
              <Text style={s.rank}>{r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : num(r.rank)}</Text>
              <Text style={[s.name, r.you && { fontWeight: '800' }]}>{r.you ? t('walkerName') : r.name}</Text>
              <Text style={s.steps}>{num(r.steps)}</Text>
            </View>
          ))}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const mk = (C: Pal) => StyleSheet.create({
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
  rank: { width: 38, fontSize: 16, color: C.muted, fontWeight: '700' },
  name: { flex: 1, color: C.text, fontSize: 15 },
  steps: { color: C.text, fontFamily: F.display, fontSize: 16 },
});
