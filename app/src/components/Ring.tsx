import React, { useMemo } from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useTheme } from '../theme';
import type { Pal } from '../theme';

/** Daily-goal ring: how much of today's step limit is used. */
export function Ring({ value, max, size = 64 }: { value: number; max: number; size?: number }) {
  const { C } = useTheme();
  const stroke = 7;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const frac = Math.min(1, Math.max(0, max > 0 ? value / max : 0));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={C.line} strokeWidth={stroke} fill="none" />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={frac >= 1 ? C.green : C.yellow} strokeWidth={stroke} fill="none"
          strokeDasharray={`${circ * frac} ${circ}`} strokeLinecap="round" />
      </Svg>
      <Text style={{ fontSize: 14, fontWeight: '800', color: C.text }}>{Math.round(frac * 100)}%</Text>
    </View>
  );
}
