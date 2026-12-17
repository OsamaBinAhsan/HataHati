import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import { C, R } from '../theme';

export function Button({ label, sub, onPress, kind = 'primary', busy, disabled, style }: {
  label: string; sub?: string; onPress: () => void; kind?: 'primary' | 'ghost' | 'danger' | 'dark'; busy?: boolean; disabled?: boolean; style?: ViewStyle;
}) {
  const bg = kind === 'primary' ? C.yellow : kind === 'dark' ? C.ink : kind === 'danger' ? C.red : 'transparent';
  const fg = kind === 'primary' ? C.ink : kind === 'ghost' ? C.ink : '#fff';
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [s.btn, { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.85 : 1, borderWidth: kind === 'ghost' ? 1.5 : 0, borderColor: C.line }, style]}
    >
      {busy ? <ActivityIndicator color={fg} /> : (
        <>
          <Text style={[s.btnText, { color: fg }]}>{label}</Text>
          {sub ? <Text style={[s.btnSub, { color: fg }]}>{sub}</Text> : null}
        </>
      )}
    </Pressable>
  );
}

export const Card = ({ children, style }: { children: React.ReactNode; style?: ViewStyle }) => <View style={[s.card, style]}>{children}</View>;
export const H1 = ({ children, style }: { children: React.ReactNode; style?: TextStyle }) => <Text style={[s.h1, style]}>{children}</Text>;
export const Muted = ({ children, style }: { children: React.ReactNode; style?: TextStyle }) => <Text style={[s.muted, style]}>{children}</Text>;

export function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={s.statV}>{value}</Text>
      <Text style={s.statL}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  btn: { minHeight: 56, borderRadius: R.button, paddingHorizontal: 20, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  btnText: { fontSize: 18, fontWeight: '800' },
  btnSub: { fontSize: 12, opacity: 0.8, marginTop: 1 },
  card: { backgroundColor: C.card, borderRadius: R.card, padding: 16, borderWidth: 1, borderColor: C.line },
  h1: { fontSize: 28, fontWeight: '800', color: C.ink },
  muted: { fontSize: 14, color: C.muted },
  statV: { fontSize: 26, fontWeight: '800', color: C.ink },
  statL: { fontSize: 12, color: C.muted, marginTop: 2 },
});
