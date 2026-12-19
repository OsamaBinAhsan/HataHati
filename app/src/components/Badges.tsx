import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Ellipse, Path, Rect, Text as SText } from 'react-native-svg';
import type { Wallet } from '../api';
import { Sheen } from './fx';
import { useT } from '../i18n';
import { useTheme } from '../theme';

type K = 'b1' | 'b2' | 'b3' | 'b4' | 'b5' | 'b6';
const COL: Record<K, [string, string]> = { b1: ['#c4783b', '#7a3f17'], b2: ['#aab6cc', '#5d6a86'], b3: ['#ffb300', '#c25a00'], b4: ['#f2336d', '#8a1f50'], b5: ['#12b5a0', '#0b4f8a'], b6: ['#7b5cff', '#f2336d'] };

function Art({ k }: { k: K }) {
  switch (k) {
    case 'b1': return <><Circle cx={42} cy={42} r={34} fill="#FFB300" /><Circle cx={42} cy={42} r={27} fill="none" stroke="#c98c00" strokeWidth={3} strokeDasharray="4 5" /><SText x={42} y={55} textAnchor="middle" fontWeight="700" fontSize={36} fill="#101B3B">ক</SText></>;
    case 'b2': return <><Path d="M42 6c3 14 22 20 22 42a22 22 0 0 1-44 0c0-12 7-16 7-26 7 4 11 10 11 18 8-8 8-22 4-34z" fill="#FF8A1F" /><Path d="M42 40c2 8 11 11 11 22a11 11 0 0 1-22 0c0-7 5-9 5-15 4 2 6 5 6 9z" fill="#FFD86E" /></>;
    case 'b3': return <><Ellipse cx={28} cy={52} rx={10} ry={16} fill="#fff" /><Ellipse cx={56} cy={34} rx={10} ry={16} fill="#fff" /></>;
    case 'b4': return <><Path d="M8 28a6 6 0 0 0 6-6h56a6 6 0 0 0 6 6v10a6 6 0 0 0 0 8v10a6 6 0 0 0-6 6H14a6 6 0 0 0-6-6V46a6 6 0 0 0 0-8z" fill="#fff" /><Path d="M52 22v44" stroke="#F2336D" strokeWidth={3} strokeDasharray="4 5" /></>;
    case 'b5': return <><Rect x={14} y={38} width={56} height={8} rx={4} fill="#fff" /><Rect x={12} y={26} width={10} height={32} rx={3} fill="#FFD86E" /><Rect x={62} y={26} width={10} height={32} rx={3} fill="#FFD86E" /></>;
    default: return <><Circle cx={30} cy={30} r={11} fill="#fff" /><Circle cx={56} cy={34} r={9} fill="#ffffffcc" /><Path d="M10 66c2-14 12-18 20-18s18 4 20 18z" fill="#fff" /><Path d="M44 66c1-10 8-13 13-13s12 3 13 13z" fill="#ffffffcc" /></>;
  }
}

/** Badges are worked out from numbers the server already sends, so there is nothing extra to sync. */
export function Badges({ wallet, workouts }: { wallet: Wallet | null; workouts: number }) {
  const { t } = useT();
  const { C } = useTheme();
  const w = wallet;
  const got: Record<K, boolean> = {
    b1: (w?.walks_total ?? 0) > 0,
    b2: (w?.streak_days ?? 0) >= 7,
    b3: (w?.best_day_steps ?? 0) >= 10_000,
    b4: (w?.vouchers_total ?? 0) > 0,
    b5: workouts > 0,
    b6: (w?.referrals_rewarded ?? 0) > 0,
  };
  const keys: K[] = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6'];
  return (
    <View>
      <Text style={[s.h, { color: C.text }]}>{t('badges')} · {keys.filter((k) => got[k]).length}/{keys.length}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 4 }}>
        {keys.map((k) => (
          <View key={k} style={[s.b, { backgroundColor: got[k] ? COL[k][0] : C.soft, opacity: got[k] ? 1 : 0.7, overflow: 'hidden' }]}>
            {got[k] ? <Sheen every={3600} strength={0.4} delay={k.charCodeAt(1) * 300} /> : null}
            <Svg width={84} height={84} viewBox="0 0 84 84" style={{ opacity: got[k] ? 1 : 0.25 }}><Art k={k} /></Svg>
            <Text style={[s.n, { color: got[k] ? '#fff' : C.text }]}>{t(k)}</Text>
            {!got[k] ? <Text style={[s.w, { color: C.muted }]}>{t(`bWhy${k.slice(1)}` as 'bWhy1')}</Text> : null}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
const s = StyleSheet.create({
  h: { fontSize: 19, fontWeight: '800', marginBottom: 6 },
  b: { width: 132, minHeight: 160, borderRadius: 22, padding: 10, alignItems: 'center', gap: 4 },
  n: { fontWeight: '800', fontSize: 14, textAlign: 'center' },
  w: { fontSize: 11.5, textAlign: 'center' },
});
