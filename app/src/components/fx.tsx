import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleProp, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../theme';

/** Small, cheap effects. Every one of them does nothing when "Reduce effects" is on. */

/** A number that rolls up to its new value. */
export function CountUp({ value, decimals = 0, style, format }: { value: number; decimals?: number; style?: StyleProp<TextStyle>; format?: (s: string) => string }) {
  const { lite } = useTheme();
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (lite || from.current === value) { setShown(value); from.current = value; return; }
    const v = new Animated.Value(0);
    const a = from.current;
    const id = v.addListener(({ value: p }) => setShown(a + (value - a) * p));
    Animated.timing(v, { toValue: 1, duration: 800, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start(() => { setShown(value); from.current = value; });
    return () => v.removeListener(id);
  }, [value, lite]);
  const s = shown.toFixed(decimals);
  return <Text style={style}>{format ? format(s) : s}</Text>;
}

/** Springs to a bigger size and back whenever `trigger` changes. */
export function Pop({ trigger, children, style, size = 1.25 }: { trigger: unknown; children: React.ReactNode; style?: StyleProp<ViewStyle>; size?: number }) {
  const { lite } = useTheme();
  const k = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (lite) return;
    Animated.sequence([
      Animated.timing(k, { toValue: size, duration: 120, useNativeDriver: true }),
      Animated.spring(k, { toValue: 1, friction: 4, useNativeDriver: true }),
    ]).start();
  }, [trigger]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Animated.View style={[style, { transform: [{ scale: k }] }]}>{children}</Animated.View>;
}

/** A band of light that sweeps across its parent now and then. Place it last inside a view with overflow hidden. */
export function Sheen({ every = 4200, strength = 0.35, delay = 0 }: { every?: number; strength?: number; delay?: number }) {
  const { lite } = useTheme();
  const x = useRef(new Animated.Value(0)).current;
  const [w, setW] = useState(0);
  useEffect(() => {
    if (lite || !w) return;
    const l = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(x, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.delay(every),
      Animated.timing(x, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    l.start();
    return () => l.stop();
  }, [lite, w, every, delay, x]);
  if (lite) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? (
        <Animated.View style={{ position: 'absolute', top: -20, bottom: -20, width: 70, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-90, w + 40] }) }, { rotate: '18deg' }] }}>
          <Svg width={70} height="100%"><Defs><LinearGradient id="sh" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#fff" stopOpacity="0" /><Stop offset="0.5" stopColor="#fff" stopOpacity={strength} /><Stop offset="1" stopColor="#fff" stopOpacity="0" /></LinearGradient></Defs><Rect width="100%" height="100%" fill="url(#sh)" /></Svg>
        </Animated.View>
      ) : null}
    </View>
  );
}

const COINS = Array.from({ length: 12 }, (_, i) => ({ a: (i / 12) * Math.PI * 2 + 0.3, d: 70 + (i % 4) * 22 }));
/** Coins fly out from the middle of this view each time `fire` changes. */
export function Burst({ fire, size = 22 }: { fire: unknown; size?: number }) {
  const { lite } = useTheme();
  const t = useRef(new Animated.Value(0)).current;
  const [on, setOn] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (lite) return;
    setOn(true); t.setValue(0);
    Animated.timing(t, { toValue: 1, duration: 1000, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => setOn(false));
  }, [fire]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!on) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
      {COINS.map((c, i) => (
        <Animated.View key={i} style={[st.coin, { width: size, height: size, borderRadius: size / 2, opacity: t.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 1, 0] }),
          transform: [{ translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(c.a) * c.d * 1.6] }) }, { translateY: t.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, Math.sin(c.a) * c.d - 40, Math.sin(c.a) * c.d + 60] }) }, { scale: t.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.3, 1, 0.8] }) }] }]}>
          <Text style={{ color: '#101B3B', fontWeight: '800', fontSize: size * 0.55 }}>ক</Text>
        </Animated.View>
      ))}
    </View>
  );
}

/** A progress bar that grows to its value. */
export function Bar({ pct, color, track, height = 10, style }: { pct: number; color: string; track: string; height?: number; style?: StyleProp<ViewStyle> }) {
  const { lite } = useTheme();
  const w = useRef(new Animated.Value(lite ? pct : 0)).current;
  useEffect(() => {
    const to = Math.max(0, Math.min(100, pct));
    if (lite) { w.setValue(to); return; }
    Animated.timing(w, { toValue: to, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [pct, lite, w]);
  return (
    <View style={[{ height, borderRadius: height, backgroundColor: track, overflow: 'hidden' }, style]}>
      <Animated.View style={{ height: '100%', borderRadius: height, backgroundColor: color, width: w.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] }) }} />
    </View>
  );
}

/** Fades and lifts its content in when `k` changes (use it for screen changes). */
export function Enter({ k, children }: { k: string; children: React.ReactNode }) {
  const { lite } = useTheme();
  const v = useRef(new Animated.Value(lite ? 1 : 0)).current;
  useEffect(() => {
    if (lite) { v.setValue(1); return; }
    v.setValue(0);
    Animated.timing(v, { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [k, lite, v]);
  return <Animated.View style={{ flex: 1, opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }}>{children}</Animated.View>;
}

/** Slowly breathing glow for the main button. */
export function Breathe({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const { lite } = useTheme();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (lite) { v.setValue(0); return; }
    const l = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    l.start();
    return () => l.stop();
  }, [lite, v]);
  return <Animated.View style={[style, { transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.025] }) }] }]}>{children}</Animated.View>;
}

const st = StyleSheet.create({ coin: { position: 'absolute', backgroundColor: '#FFB300', borderWidth: 2, borderColor: '#C98C00', alignItems: 'center', justifyContent: 'center' } });

/** Slides up and fades in once when it first appears, later items a little after earlier ones. */
export function Rise({ i = 0, children }: { i?: number; children: React.ReactNode }) {
  const { lite } = useTheme();
  const v = useRef(new Animated.Value(lite ? 1 : 0)).current;
  useEffect(() => {
    if (lite) return;
    Animated.timing(v, { toValue: 1, duration: 420, delay: Math.min(i, 8) * 70, easing: Easing.out(Easing.back(1.2)), useNativeDriver: true }).start();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <Animated.View style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [28, 0] }) }, { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }] }}>{children}</Animated.View>;
}

/** A coin that spins slowly about its vertical axis. */
export function Spin({ children }: { children: React.ReactNode }) {
  const { lite } = useTheme();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (lite) return;
    const l = Animated.loop(Animated.sequence([Animated.delay(2500), Animated.timing(v, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }), Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true })]));
    l.start();
    return () => l.stop();
  }, [lite, v]);
  return <Animated.View style={{ transform: [{ perspective: 600 }, { rotateY: v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>{children}</Animated.View>;
}
