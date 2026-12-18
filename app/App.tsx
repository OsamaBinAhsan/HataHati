import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, cacheGet, cacheSet, loadTokens, warmUp, setSignedOutHandler, Wallet } from './src/api';
import { initAds } from './src/ads';
import { ErrorBoundary } from './src/crash';
import { LangProvider, useT } from './src/i18n';
import { Login } from './src/screens/Login';
import { Me } from './src/screens/Me';
import { Move } from './src/screens/Move';
import { Rewards } from './src/screens/Rewards';
import { Walk } from './src/screens/Walk';
import { ThemeProvider, useTheme } from './src/theme';

type Tab = 'walk' | 'move' | 'rewards' | 'me';

function Shell() {
  const { t } = useT();
  const { C, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [tab, setTab] = useState<Tab>('walk');
  const [wallet, setWallet] = useState<Wallet | null>(null);

  useEffect(() => {
    warmUp();
    setSignedOutHandler(() => { setSignedIn(false); setWallet(null); });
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

  if (!ready) return <View style={s.center}><ActivityIndicator color="#FFB300" size="large" /></View>;
  if (!signedIn) return <Login onDone={() => setSignedIn(true)} />;

  const tabs: { id: Tab; label: string; icon: string }[] = [
    { id: 'walk', label: t('tabWalk'), icon: '👣' },
    { id: 'move', label: t('tabMove'), icon: '💪' },
    { id: 'rewards', label: t('tabRewards'), icon: '🎟️' },
    { id: 'me', label: t('tabMe'), icon: '🙂' },
  ];
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={{ flex: 1 }}>
        {/* The walk screen stays mounted so an open walk keeps counting while you look at rewards. */}
        <View style={[StyleSheet.absoluteFill, tab !== 'walk' && s.hidden]} pointerEvents={tab === 'walk' ? 'auto' : 'none'}>
          <Walk wallet={wallet} refresh={refresh} />
        </View>
        {tab === 'move' ? <Move /> : null}
        {tab === 'rewards' ? <Rewards wallet={wallet} refresh={refresh} /> : null}
        {tab === 'me' ? <Me wallet={wallet} refresh={refresh} onSignedOut={() => { setSignedIn(false); setWallet(null); setTab('walk'); }} /> : null}
      </View>
      <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 8), backgroundColor: C.card, borderTopColor: C.line }]}>
        {tabs.map((x) => (
          <Pressable key={x.id} accessibilityRole="tab" accessibilityState={{ selected: tab === x.id }} onPress={() => { setTab(x.id); if (x.id !== 'walk') refresh(); }} style={s.tab}>
            <Text style={{ fontSize: 22 }}>{x.icon}</Text>
            <Text style={[s.tabText, { color: C.muted }, tab === x.id && { color: C.text, fontWeight: '800' }]}>{x.label}</Text>
            {tab === x.id ? <View style={s.dot} /> : null}
          </Pressable>
        ))}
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
  bar: { flexDirection: 'row', borderTopWidth: 1, paddingTop: 6 },
  tab: { flex: 1, alignItems: 'center', minHeight: 52, justifyContent: 'center' },
  tabText: { fontSize: 12, marginTop: 2 },
  dot: { width: 20, height: 3, borderRadius: 2, backgroundColor: '#FFB300', marginTop: 3 },
});
