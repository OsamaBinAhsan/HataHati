import React, { useMemo, useRef } from 'react';
import { Animated, PanResponder, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import type { Wallet } from '../api';
import { useT } from '../i18n';
import { Bar } from './fx';
import { useTheme } from '../theme';

export const TIERS = [0, 50_000, 150_000, 400_000];
export const tierOf = (steps: number) => (steps >= TIERS[3] ? 3 : steps >= TIERS[2] ? 2 : steps >= TIERS[1] ? 1 : 0);
const W = 292, H = 400;

/** The collectible profile card. Drag a finger over it and the foil and glare follow. Static under "Reduce effects". */
export function ProfileCard({ wallet }: { wallet: Wallet | null }) {
  const { t, lang } = useT();
  const { lite } = useTheme();
  const bn = lang === 'bn';
  const num = (n: number | string) => { const s = Number(n).toLocaleString('en'); return bn ? s.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]) : s; };
  const life = wallet?.lifetime_steps ?? 0;
  const ti = tierOf(life);
  const nx = TIERS[ti + 1];
  const frac = nx ? (life - TIERS[ti]) / (nx - TIERS[ti]) : 1;
  const tierName = t(`tier${ti}` as 'tier0');

  const x = useRef(new Animated.Value(0.5)).current;
  const y = useRef(new Animated.Value(0.5)).current;
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !lite,
    onPanResponderMove: (e) => {
      x.setValue(Math.min(1, Math.max(0, e.nativeEvent.locationX / W)));
      y.setValue(Math.min(1, Math.max(0, e.nativeEvent.locationY / H)));
    },
    onPanResponderRelease: () => { Animated.spring(x, { toValue: 0.5, useNativeDriver: true, friction: 6 }).start(); Animated.spring(y, { toValue: 0.5, useNativeDriver: true, friction: 6 }).start(); },
    onPanResponderTerminate: () => { x.setValue(0.5); y.setValue(0.5); },
  }), [lite, x, y]);
  const rotY = x.interpolate({ inputRange: [0, 1], outputRange: ['-14deg', '14deg'] });
  const rotX = y.interpolate({ inputRange: [0, 1], outputRange: ['12deg', '-12deg'] });
  const foilX = x.interpolate({ inputRange: [0, 1], outputRange: [-W * 0.9, W * 0.9] });
  const glareX = x.interpolate({ inputRange: [0, 1], outputRange: [-W * 0.5, W * 0.5] });
  const glareY = y.interpolate({ inputRange: [0, 1], outputRange: [-H * 0.4, H * 0.4] });

  return (
    <View style={{ alignItems: 'center', marginVertical: 6 }} {...pan.panHandlers}>
      <Animated.View style={[s.card, { transform: [{ perspective: 900 }, { rotateX: lite ? '0deg' : rotX }, { rotateY: lite ? '0deg' : rotY }] }]}>
        <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#1a0f4d" /><Stop offset="0.38" stopColor="#4a2a98" /><Stop offset="0.74" stopColor="#c2306f" /><Stop offset="1" stopColor="#ff9a3c" />
            </LinearGradient>
            <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#10163f" /><Stop offset="0.6" stopColor="#3a2a78" /><Stop offset="1" stopColor="#d63a78" /></LinearGradient>
            <RadialGradient id="pl" cx="0.4" cy="0.3" r="0.8"><Stop offset="0" stopColor="#6ff2dc" /><Stop offset="1" stopColor="#0b6f78" /></RadialGradient>
          </Defs>
          <Rect width={W} height={H} fill="url(#bg)" />
          <Rect x={16} y={52} width={W - 32} height={150} rx={18} fill="url(#sky)" />
          <G x={16} y={52}>
            {[[24, 14], [70, 40], [110, 20], [160, 52], [40, 66], [200, 24], [236, 60]].map(([a, b], i) => <Circle key={i} cx={a} cy={b} r={i % 3 ? 1 : 1.8} fill="#fff" opacity={0.8} />)}
            <Circle cx={205} cy={34} r={19} fill="#ffd86e" />
            <Circle cx={130} cy={205} r={115} fill="url(#pl)" />
            <Circle cx={130} cy={205} r={115} fill="none" stroke="#ffffff55" strokeWidth={3} />
            <G transform="translate(130 90)">
              <Line x1={0} y1={-18} x2={-4} y2={0} stroke="#EAFFFB" strokeWidth={5} strokeLinecap="round" />
              <Line x1={0} y1={-18} x2={5} y2={0} stroke="#101B3B" strokeWidth={5} strokeLinecap="round" />
              <Line x1={0} y1={-18} x2={0} y2={-40} stroke="#101B3B" strokeWidth={7} strokeLinecap="round" />
              <Line x1={0} y1={-38} x2={8} y2={-26} stroke="#F2336D" strokeWidth={4.5} strokeLinecap="round" />
              <Line x1={0} y1={-38} x2={-8} y2={-26} stroke="#F2336D" strokeWidth={4.5} strokeLinecap="round" />
              <Circle cy={-49} r={8} fill="#101B3B" />
            </G>
            <G transform="translate(58 100) rotate(-34)"><Rect x={-3} y={-12} width={6} height={12} fill="#7a4a2a" /><Circle cy={-22} r={11} fill="#0e8f7e" /></G>
            <G transform="translate(205 104) rotate(34)"><Path d="M-12 -18h24l-4 18h-16z" fill="#fff" /></G>
          </G>
        </Svg>

        <View style={s.top}>
          <Text style={s.tier}>{tierName}</Text>
          <Text style={s.no}>{wallet?.referral_code ?? '—'}</Text>
        </View>
        <View style={s.bottom}>
          <Text style={s.name}>{t('walkerName')}</Text>
          <Text style={s.camp}>{t('campus')}</Text>
          <View style={s.stats}>
            <View style={s.stat}><Text style={s.sv}>{num(life)}</Text><Text style={s.sl}>{t('pcSteps')}</Text></View>
            <View style={s.stat}><Text style={s.sv}>{Number(wallet?.lifetime_kamai ?? 0).toFixed(1)}</Text><Text style={s.sl}>{t('pcKamai')}</Text></View>
            <View style={s.stat}><Text style={s.sv}>{wallet?.streak_days ?? 0}</Text><Text style={s.sl}>{t('pcStreak')}</Text></View>
          </View>
          <Bar pct={frac * 100} color="#6ff2dc" track="rgba(0,0,0,0.3)" height={7} style={{ marginTop: 10 }} />
          <Text style={s.xp}>{nx ? t('pcNext', { n: num(nx - life), tier: t(`tier${ti + 1}` as 'tier0') }) : t('pcTop')}</Text>
        </View>

        {!lite ? (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden', borderRadius: 26 }]}>
            <Animated.View style={{ position: 'absolute', top: -60, bottom: -60, width: 150, left: W / 2 - 75, transform: [{ translateX: foilX }, { rotate: '18deg' }], opacity: 0.55 }}>
              <Svg width={150} height={H + 120}>
                <Defs><LinearGradient id="foil" x1="0" y1="0" x2="1" y2="0">
                  <Stop offset="0" stopColor="#ff4fa7" stopOpacity="0" /><Stop offset="0.25" stopColor="#ff4fa7" stopOpacity="0.8" /><Stop offset="0.5" stopColor="#52f0ff" stopOpacity="0.9" />
                  <Stop offset="0.75" stopColor="#ffe866" stopOpacity="0.8" /><Stop offset="1" stopColor="#9b6bff" stopOpacity="0" />
                </LinearGradient></Defs>
                <Rect width={150} height={H + 120} fill="url(#foil)" />
              </Svg>
            </Animated.View>
            <Animated.View style={{ position: 'absolute', width: 190, height: 190, borderRadius: 95, backgroundColor: '#ffffff', opacity: 0.16, left: W / 2 - 95, top: H / 2 - 95, transform: [{ translateX: glareX }, { translateY: glareY }] }} />
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { width: W, height: H, borderRadius: 26, overflow: 'hidden', elevation: 10, shadowColor: '#1a0f4d', shadowOpacity: 0.4, shadowRadius: 18, shadowOffset: { width: 0, height: 12 } },
  top: { position: 'absolute', top: 16, left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tier: { color: '#fff', fontWeight: '800', fontSize: 12.5, backgroundColor: 'rgba(0,0,0,0.3)', paddingHorizontal: 11, paddingVertical: 4, borderRadius: 99, overflow: 'hidden' },
  no: { color: '#ffffffcc', fontWeight: '700', fontSize: 13, letterSpacing: 1 },
  bottom: { position: 'absolute', left: 16, right: 16, top: 214 },
  name: { color: '#fff', fontSize: 26, fontWeight: '900' },
  camp: { color: '#ffffffd9', fontSize: 13.5, marginBottom: 8 },
  stats: { flexDirection: 'row', backgroundColor: 'rgba(0,0,0,0.25)', borderRadius: 14, paddingVertical: 8 },
  stat: { flex: 1, alignItems: 'center' },
  sv: { color: '#fff', fontWeight: '800', fontSize: 18 },
  sl: { color: '#ffffffcc', fontSize: 10.5 },
  bar: { height: 7, borderRadius: 7, backgroundColor: 'rgba(0,0,0,0.3)', marginTop: 10, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 7, backgroundColor: '#6ff2dc' },
  xp: { color: '#ffffffd9', fontSize: 11.5, marginTop: 5 },
});
