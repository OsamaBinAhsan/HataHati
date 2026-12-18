import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, ApiError, Wallet } from '../api';
import { Badges } from '../components/Badges';
import { Button, Card, H1, Muted } from '../components/ui';
import { ProfileCard } from '../components/ProfileCard';
import { readWorkouts } from '../workouts';
import { Settings } from './Settings';
import { History } from '../components/History';
import { useT } from '../i18n';
import { useTheme } from '../theme';
import type { Pal } from '../theme';

export function Me({ wallet, refresh, onSignedOut }: { wallet: Wallet | null; refresh: () => void; onSignedOut: () => void }) {
  const { C } = useTheme();
  const s = useMemo(() => mk(C), [C]);
  const { t, lang, setLang } = useT();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const apply = async () => {
    setBusy(true);
    try {
      await api('POST', '/v1/referral/apply', { referral_code: code.trim().toUpperCase() });
      setCode('');
      Alert.alert(t('applied'));
      refresh();
    } catch (e) {
      Alert.alert(t('error'), e instanceof ApiError ? e.message : t('error'));
    } finally { setBusy(false); }
  };

  const [open, setOpen] = useState(false);
  const [wo, setWo] = useState(0);
  useEffect(() => { readWorkouts().then((w) => setWo(w.length)); }, [open, wallet?.kamai_balance]);
  const streak = wallet?.streak_days ?? 0;
  const dayN = (new Date().getDay() + 6) % 7; // Monday = 0
  const days = lang === 'bn' ? ['সো', 'মঙ্গ', 'বুধ', 'বৃহ', 'শুক্র', 'শনি', 'রবি'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.paper }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 28 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <H1>{t('tabMe')}</H1>
          <Pressable accessibilityRole="button" accessibilityLabel={t('settings')} onPress={() => setOpen(true)} style={s.gear}>
            <Text style={{ fontSize: 22 }}>⚙️</Text>
          </Pressable>
        </View>

        <ProfileCard wallet={wallet} />

        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={s.h2}>{t('weekT')}</Text>
            <Text style={{ fontSize: 20, fontWeight: '800', color: C.pink }}>🔥 {streak}</Text>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 }}>
            {days.map((d, i) => {
              const done = i < dayN + (wallet?.streak_done_today ? 1 : 0) && i >= dayN + (wallet?.streak_done_today ? 1 : 0) - streak;
              return (
                <View key={i} style={{ alignItems: 'center', gap: 6 }}>
                  <View style={[s.dot, done && { backgroundColor: C.yellow, borderWidth: 0 }, i === dayN && !done && { borderColor: C.pink }]}>{done ? <Text style={{ fontWeight: '800', color: C.ink }}>ক</Text> : null}</View>
                  <Text style={{ fontSize: 12, color: C.muted }}>{d}</Text>
                </View>
              );
            })}
          </View>
          {wo > 0 ? <Muted style={{ marginTop: 10 }}>{t('woCount', { n: wo })}</Muted> : null}
        </Card>

        <Badges wallet={wallet} workouts={wo} />

        <History reloadKey={wallet?.kamai_balance} />

        <Card style={{ gap: 10 }}>
          <Text style={s.h2}>{t('invite')}</Text>
          <Muted>{t('inviteBody')}</Muted>
          <Text style={s.code} selectable>{wallet?.referral_code ?? '--------'}</Text>
          <Button label={t('share')} disabled={!wallet} onPress={() => Share.share({ message: `HataHati: ${wallet?.referral_code}` })} />
        </Card>

        <Card style={{ gap: 10 }}>
          <Text style={s.h2}>{t('haveCode')}</Text>
          <TextInput value={code} onChangeText={setCode} autoCapitalize="characters" maxLength={20} style={s.input} placeholder={t('inviteCode')} placeholderTextColor={C.muted} />
          <Button label={t('apply')} kind="dark" onPress={apply} busy={busy} disabled={code.trim().length < 4} />
        </Card>
      </ScrollView>
      <Settings visible={open} onClose={() => setOpen(false)} onSignedOut={onSignedOut} />
    </SafeAreaView>
  );
}

const mk = (C: Pal) => StyleSheet.create({
  gear: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderStyle: 'dashed', borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  h2: { fontSize: 18, fontWeight: '800', color: C.text },
  code: { fontSize: 32, fontWeight: '900', letterSpacing: 6, color: C.green, textAlign: 'center' },
  input: { borderWidth: 1.5, borderColor: C.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 18, color: C.text },
});
