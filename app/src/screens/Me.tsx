import React, { useState } from 'react';
import { Alert, Linking, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, ApiError, signOut, Wallet } from '../api';
import { Button, Card, H1, Muted, Stat } from '../components/ui';
import { History } from '../components/History';
import { StepCheck } from '../components/StepCheck';
import { API_URL } from '../config';
import { useT } from '../i18n';
import { C } from '../theme';

export function Me({ wallet, refresh, onSignedOut }: { wallet: Wallet | null; refresh: () => void; onSignedOut: () => void }) {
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

  const confirmDelete = () =>
    Alert.alert(t('deleteTitle'), t('deleteBody'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('delete'), style: 'destructive',
        onPress: async () => {
          try {
            await api('DELETE', '/v1/me');
            await signOut();
            onSignedOut();
          } catch (e) { Alert.alert(t('error'), e instanceof ApiError ? e.message : t('error')); }
        },
      },
    ]);

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.paper }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        <H1>{t('tabMe')}</H1>
        <Card>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Stat value={Number(wallet?.kamai_balance ?? 0).toFixed(2)} label={t('kamai')} />
            <Stat value={String(wallet?.streak_days ?? 0)} label={`${t('streak')} (${t('days')})`} />
            <Stat value={`${wallet?.steps_today ?? 0}`} label={`${t('dailyLimit')}: ${wallet?.daily_step_cap ?? 10000}`} />
          </View>
        </Card>

        <Card style={{ gap: 10 }}>
          <Text style={s.h2}>{t('invite')}</Text>
          <Muted>{t('inviteBody')}</Muted>
          <Text style={s.code} selectable>{wallet?.referral_code ?? '--------'}</Text>
          <Button label={t('share')} disabled={!wallet} onPress={() => Share.share({ message: `HataHati: ${wallet?.referral_code}` })} />
        </Card>

        <Card style={{ gap: 10 }}>
          <Text style={s.h2}>{t('haveCode')}</Text>
          <TextInput value={code} onChangeText={setCode} autoCapitalize="characters" maxLength={20} style={s.input} placeholder={t('inviteCode')} />
          <Button label={t('apply')} kind="dark" onPress={apply} busy={busy} disabled={code.trim().length < 4} />
        </Card>

        <History reloadKey={wallet?.kamai_balance} />

        <StepCheck />

        <Card style={{ gap: 6 }}>
          <Button label={`${t('language')}: ${lang === 'en' ? 'English → বাংলা' : 'বাংলা → English'}`} kind="ghost" onPress={() => setLang(lang === 'en' ? 'bn' : 'en')} />
          <Button label={t('privacy')} kind="ghost" onPress={() => Linking.openURL(`${API_URL}/privacy`)} />
          <Button label={t('terms')} kind="ghost" onPress={() => Linking.openURL(`${API_URL}/terms`)} />
          <Button label={t('logout')} kind="ghost" onPress={async () => { await signOut(); onSignedOut(); }} />
          <Button label={t('deleteAccount')} kind="danger" onPress={confirmDelete} />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  h2: { fontSize: 18, fontWeight: '800', color: C.ink },
  code: { fontSize: 32, fontWeight: '900', letterSpacing: 6, color: C.green, textAlign: 'center' },
  input: { borderWidth: 1.5, borderColor: C.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 18, color: C.ink },
});
