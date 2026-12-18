import React, { useMemo } from 'react';
import { Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, ApiError, signOut } from '../api';
import { StepCheck } from '../components/StepCheck';
import { API_URL } from '../config';
import { useT } from '../i18n';
import { useTheme } from '../theme';
import type { Pal } from '../theme';

export function Settings({ visible, onClose, onSignedOut }: { visible: boolean; onClose: () => void; onSignedOut: () => void }) {
  const { t, lang, setLang } = useT();
  const { C, isDark, lite, setDark, setLite } = useTheme();
  const s = useMemo(() => mk(C), [C]);

  const confirmDelete = () =>
    Alert.alert(t('deleteTitle'), t('deleteBody'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('delete'), style: 'destructive',
        onPress: async () => {
          try { await api('DELETE', '/v1/me'); await signOut(); onClose(); onSignedOut(); }
          catch (e) { Alert.alert(t('error'), e instanceof ApiError ? e.message : t('error')); }
        },
      },
    ]);

  const Row = ({ label, value, onPress, danger }: { label: string; value?: string; onPress: () => void; danger?: boolean }) => (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}>
      <Text style={[s.rowT, danger && { color: C.red }]}>{label}</Text>
      {value ? <Text style={s.rowV}>{value}</Text> : null}
    </Pressable>
  );
  const Toggle = ({ label, sub, value, onChange }: { label: string; sub: string; value: boolean; onChange: (v: boolean) => void }) => (
    <View style={s.row}>
      <View style={{ flex: 1, paddingRight: 12 }}><Text style={s.rowT}>{label}</Text><Text style={s.sub}>{sub}</Text></View>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: C.green, false: C.line }} thumbColor="#fff" />
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.paper }}>
        <View style={s.head}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('back')} onPress={onClose} style={s.back}><Text style={{ fontSize: 26, color: C.text, marginTop: -3 }}>‹</Text></Pressable>
          <Text style={s.title}>{t('settings')}</Text>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 8 }}>
          <Text style={s.sec}>{t('prefs')}</Text>
          <Row label={t('language')} value={lang === 'en' ? 'English → বাংলা' : 'বাংলা → English'} onPress={() => setLang(lang === 'en' ? 'bn' : 'en')} />
          <Toggle label={t('reduce')} sub={t('reduceS')} value={lite} onChange={setLite} />
          <Toggle label={t('dark')} sub={t('darkS')} value={isDark} onChange={setDark} />
          <StepCheck />
          <Text style={s.sec}>{t('legal')}</Text>
          <Row label={t('privacy')} onPress={() => Linking.openURL(`${API_URL}/privacy`)} />
          <Row label={t('terms')} onPress={() => Linking.openURL(`${API_URL}/terms`)} />
          <Text style={s.sec}>{t('account')}</Text>
          <Row label={t('logout')} onPress={async () => { await signOut(); onClose(); onSignedOut(); }} />
          <Row label={t('deleteAccount')} danger onPress={confirmDelete} />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const mk = (C: Pal) => StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, paddingBottom: 4 },
  back: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 28, fontWeight: '800', color: C.text },
  sec: { fontSize: 15, fontWeight: '700', color: C.muted, marginTop: 14, marginLeft: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 15, minHeight: 56 },
  rowT: { fontSize: 16, fontWeight: '700', color: C.text },
  rowV: { fontSize: 14, color: C.muted },
  sub: { fontSize: 13, color: C.muted, marginTop: 2 },
});
