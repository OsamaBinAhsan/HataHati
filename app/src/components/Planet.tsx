import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../theme';

const STARS = [[30, 40, 1.6], [90, 90, 1], [150, 30, 1.4], [230, 70, 1], [280, 30, 1.8], [320, 110, 1.2], [60, 150, 1], [350, 60, 1], [200, 130, 1.1], [120, 60, 1]];

/** Night sky with a small planet that turns as you walk: one full turn is a full day's ticket. */
export function Planet({ steps, cap, width }: { steps: number; cap: number; width: number }) {
  const { lite } = useTheme();
  const turn = useRef(new Animated.Value(0)).current;
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(turn, { toValue: (steps / Math.max(cap, 1)) * 360, duration: lite ? 0 : 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [steps, cap, lite, turn]);
  useEffect(() => {
    if (lite) { bob.setValue(0); return; }
    const l = Animated.loop(Animated.sequence([
      Animated.timing(bob, { toValue: 1, duration: 420, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(bob, { toValue: 0, duration: 420, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    l.start();
    return () => l.stop();
  }, [lite, bob]);
  const spin = turn.interpolate({ inputRange: [0, 360], outputRange: ['0deg', '360deg'] });
  const hop = bob.interpolate({ inputRange: [0, 1], outputRange: [0, -5] });
  const size = Math.min(width * 0.92, 340);
  const pl = useMemo(() => (
    <Svg width={size} height={size} viewBox="0 0 300 300">
      <Circle cx={150} cy={150} r={134} fill="#ffffff" opacity={0.07} />
      <Circle cx={150} cy={150} r={112} fill="#12B5A0" />
      <Circle cx={150} cy={150} r={86} fill="#0E8F7E" />
      <Circle cx={150} cy={150} r={52} fill="#0B7468" />
      <Path d="M120 130c14-10 30-4 38 8s20 16 24 30" stroke="#ffffff55" strokeWidth={3} fill="none" strokeLinecap="round" />
      {[[30, 'tree'], [75, 'gate'], [125, 'flag'], [175, 'car'], [225, 'tree'], [275, 'cup'], [320, 'tree']].map(([a, k]) => (
        <G key={String(a)} rotation={a as number} origin="150, 150">
          {k === 'tree' ? <><Rect x={147} y={26} width={6} height={14} fill="#7a4a2a" /><Circle cx={150} cy={22} r={13} fill="#0e8f7e" /></> : null}
          {k === 'gate' ? <><Path d="M128 42v-16a22 22 0 0 1 44 0v16" stroke="#FFB300" strokeWidth={9} fill="none" strokeLinecap="round" /></> : null}
          {k === 'flag' ? <><Line x1={150} y1={40} x2={150} y2={14} stroke="#fff" strokeWidth={3} /><Path d="M150 14l16 6-16 6z" fill="#F2336D" /></> : null}
          {k === 'car' ? <><Rect x={136} y={28} width={28} height={12} rx={5} fill="#F2336D" /><Path d="M142 28l8-12 8 12z" fill="#FFB300" /><Circle cx={141} cy={42} r={4.5} fill="#101B3B" /><Circle cx={159} cy={42} r={4.5} fill="#101B3B" /></> : null}
          {k === 'cup' ? <><Path d="M141 22h18l-3 18h-12z" fill="#fff" /><Path d="M159 26h5a4 4 0 0 1 0 8h-6" stroke="#fff" strokeWidth={2.5} fill="none" /></> : null}
        </G>
      ))}
    </Svg>
  ), [size]);
  return (
    <View style={{ width, height: size * 0.82, alignItems: 'center', overflow: 'visible' }}>
      <Svg width={width} height={size * 0.82} style={StyleSheet.absoluteFill}>
        <Defs><LinearGradient id="m" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#ffe9a3" /><Stop offset="1" stopColor="#f0c451" /></LinearGradient></Defs>
        {STARS.map(([x, y, r], i) => <Circle key={i} cx={(x / 360) * width} cy={y} r={r} fill="#fff" opacity={0.75} />)}
        <Circle cx={width * 0.8} cy={size * 0.2} r={26} fill="url(#m)" />
      </Svg>
      <Animated.View style={{ position: 'absolute', top: size * 0.22, width: size, height: size, transform: [{ rotate: spin }] }}>{pl}</Animated.View>
      {/* The walker stands on top of the planet and stays put while it turns underneath. */}
      <Animated.View style={{ position: 'absolute', top: size * 0.347 - 58, transform: [{ translateY: hop }] }}>
        <Svg width={44} height={64} viewBox="0 0 44 64">
          <Line x1={22} y1={36} x2={17} y2={58} stroke="#E8E8F2" strokeWidth={7} strokeLinecap="round" />
          <Line x1={22} y1={36} x2={28} y2={58} stroke="#1B2A5E" strokeWidth={8} strokeLinecap="round" />
          <Line x1={22} y1={14} x2={22} y2={38} stroke="#F2336D" strokeWidth={13} strokeLinecap="round" />
          <Line x1={22} y1={18} x2={31} y2={30} stroke="#F0B089" strokeWidth={5} strokeLinecap="round" />
          <Line x1={22} y1={18} x2={13} y2={30} stroke="#F0B089" strokeWidth={5} strokeLinecap="round" />
          <Circle cx={22} cy={9} r={8} fill="#1B1B2F" />
          <Circle cx={24} cy={11} r={6.5} fill="#F0B089" />
        </Svg>
      </Animated.View>
    </View>
  );
}
