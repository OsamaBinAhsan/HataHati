import * as SecureStore from 'expo-secure-store';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

export type Pal = {
  ink: string; text: string; paper: string; card: string; line: string; muted: string;
  yellow: string; yellowDark: string; green: string; greenDark: string; red: string; pink: string;
  btnDark: string; soft: string; scrim: string;
};

export const light: Pal = {
  ink: '#101B3B', text: '#101B3B', paper: '#F5F2FB', card: '#FFFFFF', line: '#E3DEF0', muted: '#6B6785',
  yellow: '#FFB300', yellowDark: '#C98C00', green: '#0E8F7E', greenDark: '#0A6B5E', red: '#D9372B', pink: '#F2336D',
  btnDark: '#101B3B', soft: '#EFEAF8', scrim: 'rgba(16,27,59,0.6)',
};
export const dark: Pal = {
  ink: '#101B3B', text: '#F1F2FF', paper: '#0A0F24', card: '#141B38', line: '#262F57', muted: '#9AA3CC',
  yellow: '#FFB300', yellowDark: '#C98C00', green: '#3FD8C2', greenDark: '#7CEAD9', red: '#FF6A5C', pink: '#FF5C8E',
  btnDark: '#2B3770', soft: '#1B2448', scrim: 'rgba(3,6,18,0.75)',
};
export const R = { card: 22, button: 16 };
export const F = { display: 'BricolageGrotesque_800ExtraBold', bold: 'HindSiliguri_700Bold', body: 'HindSiliguri_500Medium' };

type Ctx = { C: Pal; isDark: boolean; lite: boolean; setDark: (v: boolean) => void; setLite: (v: boolean) => void };
const ThemeCtx = createContext<Ctx>({ C: light, isDark: false, lite: false, setDark: () => {}, setLite: () => {} });

/**
 * Dark mode and "Reduce effects". Reduce effects is on by default when the phone itself asks for less motion, and the
 * person can switch it either way in Settings. The choice is remembered.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [isDark, setIsDark] = useState(false);
  const [lite, setLiteState] = useState(false);
  useEffect(() => {
    let chosen = false;
    SecureStore.getItemAsync('prefs').then((raw) => {
      if (!raw) return;
      try { const p = JSON.parse(raw); setIsDark(!!p.dark); if (typeof p.lite === 'boolean') { chosen = true; setLiteState(p.lite); } } catch { /* ignore */ }
    }).catch(() => {}).finally(() => {
      AccessibilityInfo.isReduceMotionEnabled().then((m) => { if (m && !chosen) setLiteState(true); }).catch(() => {});
    });
  }, []);
  const save = (dark: boolean, l: boolean) => SecureStore.setItemAsync('prefs', JSON.stringify({ dark, lite: l })).catch(() => {});
  const value = useMemo<Ctx>(() => ({
    C: isDark ? dark : light, isDark, lite,
    setDark: (v) => { setIsDark(v); save(v, lite); },
    setLite: (v) => { setLiteState(v); save(isDark, v); },
  }), [isDark, lite]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}
export const useTheme = () => useContext(ThemeCtx);
