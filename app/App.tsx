import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import Svg, { Circle, Path } from 'react-native-svg';
import { BricolageGrotesque_800ExtraBold } from '@expo-google-fonts/bricolage-grotesque';
import { HindSiliguri_500Medium, HindSiliguri_700Bold } from '@expo-google-fonts/hind-siliguri';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, cacheGet, cacheSet, loadTokens, warmUp, setSignedOutHandler, Wallet } from './src/api';
import { initAds } from './src/ads';
import { ErrorBoundary } from './src/crash';
import { LangProvider, useT } from './src/i18n';
import * as SecureStore from 'expo-secure-store';
import { Intro } from './src/screens/Intro';
import { Login } from './src/screens/Login';
import { Me } from './src/screens/Me';
import { Move } from './src/screens/Move';
import { Enter } from './src/components/fx';
import { LeagueScreen } from './src/screens/League';
import { Rewards } from './src/screens/Rewards';
import { Walk } from './src/screens/Walk';
import { ThemeProvider, useTheme } from './src/theme';

type Tab = 'walk' | 'move' | 'rewards' | 'league' | 'me';

function Shell() {
  const { t } = useT();
  const { C, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [fontsOk, fontErr] = useFonts({ BricolageGrotesque_800ExtraBold, HindSiliguri_500Medium, HindSiliguri_700Bold });
  const [intro, setIntro] = useState(false);
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [tab, setTab] = useState<Tab>('walk');
  const [wallet, setWallet] = useState<Wallet | null>(null);

  useEffect(() => {
    warmUp();
    setSignedOutHandler(() => { setSignedIn(false); setWallet(null); });
    SecureStore.getItemAsync('intro.seen').then((v) => setIntro(!v)).catch(() => {});
    loadTokens().then((ok) => { setSignedIn(ok); setReady(true); });
    initAds().catch(() => {});
  }, []);

  const refresh = useCallback(async () => {
    try { const w = await api<Wallet>('GET', '/v1/wallet'); setWallet(w); cacheSet('wallet', w); } catch { /* keep the last numbers on screen */ }
  }, []);
  useEffect(() => {
    if (!signedIn) return;
    cacheGet<Wallet>('wallet').then((w) => w && setWallet((cur) => cur ?? w));
    refresh();
  }, [signedIn, refresh]);

  if (!ready || (!fontsOk && !fontErr)) return <View style={s.center}><ActivityIndicator color="#FFB300" size="large" /></View>;
  if (!signedIn && intro) return <Intro onDone={() => { setIntro(false); SecureStore.setItemAsync('intro.seen', '1').catch(() => {}); }} />;
  if (!signedIn) return <Login onDone={() => setSignedIn(true)} />;

  const tabs: { id: Tab; label: string; icon: string[] }[] = [
    { id: 'walk', label: t('tabWalk'), icon: ['M13.5 4.5a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 0 1 3.2 0z','M9 21l2.2-6.5L9 12.5l1.3-5L13 10l3.2.8','M11.2 14.5l3 2.3.8 4.2'] },
    { id: 'move', label: t('tabMove'), icon: ['M3 12h4l2.2-6 4.2 12 2.2-6H21'] },
    { id: 'rewards', label: t('tabCafes'), icon: ['M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11z','dot'] },
    { id: 'league', label: t('tabLeague'), icon: ['M8 4h8v5a4 4 0 0 1-8 0V4z','M8 6H5v2a3 3 0 0 0 3 3','M16 6h3v2a3 3 0 0 1-3 3','M12 13v4','M8 21h8','M10 17h4'] },
    { id: 'me', label: t('tabMe'), icon: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z','M4 21c0-4 4-6 8-6s8 2 8 6'] },
  ];
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={{ flex: 1 }}>
        {/* The walk screen stays mounted so an open walk keeps counting while you look at rewards. */}
        <View style={[StyleSheet.absoluteFill, tab !== 'walk' && s.hidden]} pointerEvents={tab === 'walk' ? 'auto' : 'none'}>
          <Walk wallet={wallet} refresh={refresh} />
        </View>
        {tab === 'move' ? <Enter k="move"><Move /></Enter> : null}
        {tab === 'league' ? <Enter k="league"><LeagueScreen refresh={refresh} /></Enter> : null}
        {tab === 'rewards' ? <Enter k="rewards"><Rewards wallet={wallet} refresh={refresh} /></Enter> : null}
        {tab === 'me' ? <Enter k="me"><Me wallet={wallet} refresh={refresh} onSignedOut={() => { setSignedIn(false); setWallet(null); setTab('walk'); }} /></Enter> : null}
      </View>
      <View style={[s.barWrap, { paddingBottom: Math.max(insets.bottom, 10), backgroundColor: C.paper }]}>
        <View style={[s.bar, { backgroundColor: isDark ? '#1B2450' : '#101B3B' }]}>
          {tabs.map((x) => {
            const on = tab === x.id;
            return (
              <Pressable key={x.id} accessibilityRole="tab" accessibilityLabel={x.label} accessibilityState={{ selected: on }}
                onPress={() => { setTab(x.id); if (x.id !== 'walk') refresh(); }} style={[s.tab, on && s.tabOn]}>
                <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={on ? '#101B3B' : '#ffffffb0'} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  {x.icon.map((d, i) => (d === 'dot' ? <Circle key={i} cx={12} cy={10} r={2.5} /> : <Path key={i} d={d} />))}
                </Svg>
                {on ? <Text style={s.tabText}>{x.label}</Text> : null}
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <LangProvider>
          <ThemeProvider><Shell /></ThemeProvider>
        </LangProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, backgroundColor: '#101B3B', alignItems: 'center', justifyContent: 'center' },
  hidden: { opacity: 0 },
  barWrap: { paddingHorizontal: 12, paddingTop: 6 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 34, padding: 6 },
  tab: { height: 50, minWidth: 50, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 25 },
  tabOn: { backgroundColor: '#FFB300' },
  tabText: { fontSize: 14, fontWeight: '800', color: '#101B3B' },
  dot: { width: 20, height: 3, borderRadius: 2, backgroundColor: '#FFB300', marginTop: 3 },
});
