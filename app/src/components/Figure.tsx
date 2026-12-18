import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing } from 'react-native';
import Svg, { Circle, Line, Rect } from 'react-native-svg';
import { FIG } from '../data';
import { useTheme } from '../theme';

const ALine = Animated.createAnimatedComponent(Line);
const ACircle = Animated.createAnimatedComponent(Circle);
const ARect = Animated.createAnimatedComponent(Rect);

// Bones as pairs of joint indexes, and which are drawn in the accent colour (the arms).
const BONES: [number, number, number, boolean][] = [[2, 7, 9, false], [7, 8, 8, false], [2, 9, 9, false], [9, 10, 8, false], [1, 2, 12, false], [1, 3, 7, true], [3, 4, 7, true], [1, 5, 7, true], [5, 6, 7, true]];

/**
 * A stick figure that moves between the start and end pose of an exercise. With "Reduce effects" on, or when
 * `still` is set (list thumbnails), it shows the start pose and costs nothing.
 */
export function Figure({ name, height = 140, still, tint }: { name: string; height?: number; still?: boolean; tint?: string }) {
  const { C, lite } = useTheme();
  const f = FIG[name] ?? FIG.squat;
  const [A, B, dur, prop] = f;
  const t = useRef(new Animated.Value(0)).current;
  const moving = !lite && !still;
  useEffect(() => {
    if (!moving) { t.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(t, { toValue: 1, duration: dur * 500, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
      Animated.timing(t, { toValue: 0, duration: dur * 500, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [moving, dur, t]);
  const at = useMemo(() => (i: number, k: 0 | 1) => t.interpolate({ inputRange: [0, 1], outputRange: [A[i][k], B[i][k]] }), [t, A, B]);
  const ink = tint ?? C.text;
  const accent = C.pink;
  const bar = prop === 'bar';
  const db = prop === 'db';
  return (
    <Svg height={height} width={(height * 240) / 180} viewBox="0 0 240 180">
      <Line x1={14} y1={164} x2={226} y2={164} stroke={ink} strokeOpacity={0.18} strokeWidth={3} strokeLinecap="round" />
      {BONES.map(([i, j, w, ac], n) => (
        <ALine key={n} x1={at(i, 0)} y1={at(i, 1)} x2={at(j, 0)} y2={at(j, 1)} stroke={ac ? accent : ink} strokeWidth={w} strokeLinecap="round" />
      ))}
      <ACircle cx={at(0, 0)} cy={at(0, 1)} r={12} fill={ink} />
      {bar ? (
        <>
          <ALine x1={Animated.subtract(at(4, 0), 34)} y1={at(4, 1)} x2={Animated.add(at(4, 0), 34)} y2={at(4, 1)} stroke={ink} strokeWidth={5} strokeLinecap="round" />
          {[-30, 30].map((o) => <ARect key={o} x={Animated.add(at(4, 0), o - 5)} y={Animated.subtract(at(4, 1), 16)} width={10} height={32} rx={3} fill={C.yellow} />)}
        </>
      ) : null}
      {db ? [4, 6].map((k) => <ARect key={k} x={Animated.subtract(at(k, 0), 14)} y={Animated.subtract(at(k, 1), 5)} width={28} height={10} rx={4} fill={C.yellow} />) : null}
    </Svg>
  );
}
