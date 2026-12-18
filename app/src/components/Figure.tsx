import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing } from 'react-native';
import Svg, { Circle, Line, Rect } from 'react-native-svg';
import { FIG } from '../data';
import { useTheme } from '../theme';

const ALine = Animated.createAnimatedComponent(Line);
const ACircle = Animated.createAnimatedComponent(Circle);
const ARect = Animated.createAnimatedComponent(Rect);

// Drawn back to front: [from joint, to joint, width, colour]. Joints: 0 head, 1 neck, 2 hip, 3-4 left elbow/hand,
// 5-6 right elbow/hand, 7-8 left knee/foot, 9-10 right knee/foot.
const SKIN = '#F0B089', SKIN_D = '#D99468', SHIRT = '#F2336D', SHIRT_D = '#C21F55', SHORTS = '#1B2A5E', SHORTS_D = '#131E47', HAIR = '#1B1B2F', SHOE = '#FFFFFF';
const BACK: [number, number, number, string][] = [[9, 10, 11, SKIN_D], [2, 9, 15, SHORTS_D], [5, 6, 9, SKIN_D], [1, 5, 11, SHIRT_D]];
const FRONT: [number, number, number, string][] = [[7, 8, 11, SKIN], [2, 7, 15, SHORTS], [1, 2, 23, SHIRT], [3, 4, 9, SKIN], [1, 3, 11, SHIRT]];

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
  const bar = prop === 'bar';
  const db = prop === 'db';
  return (
    <Svg height={height} width={(height * 240) / 180} viewBox="0 0 240 180">
      <Line x1={14} y1={164} x2={226} y2={164} stroke={ink} strokeOpacity={0.14} strokeWidth={4} strokeLinecap="round" />
      {BACK.map(([i, j, w, col], n) => <ALine key={`b${n}`} x1={at(i, 0)} y1={at(i, 1)} x2={at(j, 0)} y2={at(j, 1)} stroke={col} strokeWidth={w} strokeLinecap="round" />)}
      <ACircle cx={at(6, 0)} cy={at(6, 1)} r={5.5} fill={SKIN_D} />
      <ACircle cx={at(10, 0)} cy={at(10, 1)} r={7.5} fill="#E8E8F2" />
      {FRONT.map(([i, j, w, col], n) => <ALine key={`f${n}`} x1={at(i, 0)} y1={at(i, 1)} x2={at(j, 0)} y2={at(j, 1)} stroke={col} strokeWidth={w} strokeLinecap="round" />)}
      <ACircle cx={at(8, 0)} cy={at(8, 1)} r={7.5} fill={SHOE} />
      <ACircle cx={at(4, 0)} cy={at(4, 1)} r={5.5} fill={SKIN} />
      <ALine x1={at(1, 0)} y1={at(1, 1)} x2={at(0, 0)} y2={at(0, 1)} stroke={SKIN} strokeWidth={9} strokeLinecap="round" />
      <ACircle cx={at(0, 0)} cy={at(0, 1)} r={14} fill={HAIR} />
      <ACircle cx={Animated.add(at(0, 0), 2)} cy={Animated.add(at(0, 1), 3)} r={11.5} fill={SKIN} />
      <ACircle cx={Animated.add(at(0, 0), 6)} cy={Animated.add(at(0, 1), 1)} r={1.6} fill={HAIR} />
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
