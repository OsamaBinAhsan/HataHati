import React, { useState, useMemo} from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiError, googleLogin, requestOtp, verifyOtp } from '../api';
import { API_HOST, GOOGLE_WEB_CLIENT_ID, PHONE_LOGIN } from '../config';
import { googleIdToken } from '../google';
import { Button, H1, Muted } from '../components/ui';
import { useT } from '../i18n';
import { useTheme } from '../theme';
import type { Pal } from '../theme';

export function Login({ onDone }: { onDone: () => void }) {
  const { C } = useTheme();
  const s = useMemo(() => mk(C), [C]);
  const { t, lang, setLang } = useT();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [invite, setInvite] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const fail = (e: unknown) =>
    setErr(
      e instanceof ApiError
        ? e.code === 'ERR_OFFLINE' ? t('serverDown', { host: API_HOST })
        : e.code === 'ERR_GOOGLE_SETUP' ? `${t('googleSetup')} (${e.message})`
        : e.message
        : `${t('error')}: ${e instanceof Error ? e.message : String(e)}`,
    );

  const google = async () => {
    setBusy(true); setErr(null);
    try {
      const token = await googleIdToken();
      if (token) { await googleLogin(token, invite.trim().toUpperCase()); onDone(); }
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const send = async () => {
    setBusy(true); setErr(null);
    try { await requestOtp(phone.trim()); setSent(true); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const verify = async () => {
    setBusy(true); setErr(null);
    try { await verifyOtp(phone.trim(), code.trim(), invite.trim().toUpperCase()); onDone(); } catch (e) { fail(e); } finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={s.root}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => setLang(lang === 'en' ? 'bn' : 'en')} style={s.lang} accessibilityRole="button">
            <Text style={s.langText}>{lang === 'en' ? 'বাংলা' : 'English'}</Text>
          </Pressable>
          <View style={s.logo}><Text style={s.logoText}>HH</Text></View>
          <H1 style={{ color: '#fff' }}>HataHati</H1>
          <Text style={s.tag}>{t('tagline')}</Text>

          <View style={s.form}>
            {GOOGLE_WEB_CLIENT_ID && !sent ? (
              <>
                <Button label={t('google')} kind="dark" onPress={google} busy={busy} />
                {PHONE_LOGIN ? <Muted style={{ textAlign: 'center' }}>{t('or')}</Muted> : null}
                {!PHONE_LOGIN ? <TextInput value={invite} onChangeText={setInvite} autoCapitalize="characters" placeholder={t('inviteCode')} placeholderTextColor={C.muted} style={s.input} maxLength={20} /> : null}
              </>
            ) : null}
            {!PHONE_LOGIN && !GOOGLE_WEB_CLIENT_ID ? <Muted>Sign-in is not set up on this build.</Muted> : null}
            {PHONE_LOGIN && !sent ? (
              <>
                <Muted>{t('phone')}</Muted>
                <TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder={t('phoneHint')} placeholderTextColor={C.muted} style={s.input} maxLength={16} autoComplete="tel" />
                <TextInput value={invite} onChangeText={setInvite} autoCapitalize="characters" placeholder={t('inviteCode')} placeholderTextColor={C.muted} style={s.input} maxLength={20} />
                <Button label={t('sendCode')} onPress={send} busy={busy} disabled={phone.trim().length < 10} kind={GOOGLE_WEB_CLIENT_ID ? 'ghost' : 'primary'} />
              </>
            ) : null}
            {sent ? (
              <>
                <Muted>{t('codeSent')} {phone}</Muted>
                <TextInput value={code} onChangeText={setCode} keyboardType="number-pad" placeholder={t('code')} placeholderTextColor={C.muted} style={[s.input, s.code]} maxLength={6} autoComplete="sms-otp" />
                <TextInput value={invite} onChangeText={setInvite} autoCapitalize="characters" placeholder={t('inviteCode')} placeholderTextColor={C.muted} style={s.input} maxLength={20} />
                <Button label={t('verify')} onPress={verify} busy={busy} disabled={code.trim().length !== 6} />
                <Button label={t('changeNumber')} kind="ghost" onPress={() => { setSent(false); setCode(''); setErr(null); }} />
              </>
            ) : null}
            {err ? <Text style={s.err} accessibilityLiveRegion="polite">{err}</Text> : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const mk = (C: Pal) => StyleSheet.create({
  root: { flex: 1, backgroundColor: C.ink },
  body: { padding: 24, alignItems: 'center', flexGrow: 1, justifyContent: 'center' },
  lang: { position: 'absolute', top: 8, right: 8, padding: 12 },
  langText: { color: C.yellow, fontWeight: '700', fontSize: 15 },
  logo: { width: 84, height: 84, borderRadius: 42, backgroundColor: C.yellow, alignItems: 'center', justifyContent: 'center', marginBottom: 14, borderWidth: 5, borderColor: C.yellowDark },
  logoText: { fontSize: 30, fontWeight: '900', color: C.text },
  tag: { color: '#b9c6da', fontSize: 17, marginTop: 4, marginBottom: 28 },
  form: { width: '100%', maxWidth: 420, backgroundColor: C.card, borderRadius: 20, padding: 18, gap: 12 },
  input: { borderWidth: 1.5, borderColor: C.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 18, color: C.text },
  code: { letterSpacing: 6, textAlign: 'center', fontSize: 22 },
  err: { color: C.red, fontSize: 14 },
});
