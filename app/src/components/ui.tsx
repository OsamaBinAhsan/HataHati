import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import { F, R, useTheme } from '../theme';

export function Button({ label, sub, onPress, kind = 'primary', busy, disabled, style }: {
  label: string; sub?: string; onPress: () => void; kind?: 'primary' | 'ghost' | 'danger' | 'dark'; busy?: boolean; disabled?: boolean; style?: ViewStyle;
}) {
  const { C } = useTheme();
  const bg = kind === 'primary' ? C.yellow : kind === 'dark' ? C.btnDark : kind === 'danger' ? C.red : 'transparent';
  const fg = kind === 'primary' ? C.ink : kind === 'ghost' ? C.text : '#fff';
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [s.btn, { transform: [{ scale: pressed ? 0.96 : 1 }], backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.85 : 1, borderWidth: kind === 'ghost' ? 1.5 : 0, borderColor: C.line }, style]}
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

export const Card = ({ children, style }: { children: React.ReactNode; style?: ViewStyle }) => {
  const { C } = useTheme();
  return <View style={[s.card, { backgroundColor: C.card, borderColor: C.line }, style]}>{children}</View>;
};
export const H1 = ({ children, style }: { children: React.ReactNode; style?: TextStyle }) => {
  const { C } = useTheme();
  return <Text style={[s.h1, { color: C.text }, style]}>{children}</Text>;
};
export const Muted = ({ children, style }: { children: React.ReactNode; style?: TextStyle }) => {
  const { C } = useTheme();
  return <Text style={[s.muted, { color: C.muted }, style]}>{children}</Text>;
};

export function Stat({ value, label }: { value: string; label: string }) {
  const { C } = useTheme();
  return (
    <View style={{ flex: 1 }}>
      <Text style={[s.statV, { color: C.text }]}>{value}</Text>
      <Text style={[s.statL, { color: C.muted }]}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  btn: { minHeight: 56, borderRadius: R.button, paddingHorizontal: 20, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  btnText: { fontSize: 18, fontWeight: '800' },
  btnSub: { fontSize: 12, opacity: 0.8, marginTop: 1 },
  card: { borderRadius: R.card, padding: 16, borderWidth: 1 },
  h1: { fontSize: 32, fontFamily: F.display },
  muted: { fontSize: 14 },
  statV: { fontSize: 26, fontFamily: F.display },
  statL: { fontSize: 12, marginTop: 2 },
});
