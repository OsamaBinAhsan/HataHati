import React, { useEffect, useState, useMemo} from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Wallet } from '../api';
import { Button, Card, Muted, Stat } from '../components/ui';
import { Ring } from '../components/Ring';
import { MapView } from '../components/MapView';
import { KAMAI_PER_1000_STEPS } from '../config';
import { openHealthSettings } from '../health';
import { useT } from '../i18n';
import { useTheme } from '../theme';
import type { Pal } from '../theme';
import { useWalk } from '../useWalk';

const mmss = (ms: number) => {
  const m = Math.max(0, Math.floor(ms / 60000));
  const sec = Math.max(0, Math.floor((ms % 60000) / 1000));
  return `${m}:${String(sec).padStart(2, '0')}`;
};

function KeepAwake() { useKeepAwake(); return null; }

export function Walk({ wallet, refresh }: { wallet: Wallet | null; refresh: () => void }) {
  const { C } = useTheme();
  const s = useMemo(() => mk(C), [C]);
  const { t } = useT();
  const w = useWalk(refresh);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (w.phase !== 'active') return;
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, [w.phase]);

  const active = w.phase === 'active' || w.phase === 'ending';
  const approx = ((w.steps / 1000) * KAMAI_PER_1000_STEPS * (wallet?.plus ? 2 : 1)).toFixed(2);
  const errText =
    w.error === 'health_unavailable' || w.error === 'health_update' ? `${t('healthNeeded')} ${t('healthInstall')}`
    : w.error === 'health_denied' ? t('healthDenied')
    : w.error === 'ad_incomplete' ? t('adFailed')
    : w.error === 'ad_unavailable' ? t('adNotReady')
    : w.error === 'offline' ? t('offline')
    : w.error === 'other' ? (w.errorMsg ?? t('error')) : null;

  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <MapView trail={w.trail} />
      {active ? <KeepAwake /> : null}

      <SafeAreaView edges={['top']} style={s.top} pointerEvents="box-none">
        <Card style={s.topCard}>
          {active ? (
            <View style={s.row}>
              <Stat value={String(w.steps)} label={`${t('steps')} · ${t('thisWalk')}`} />
              <Stat value={`≈${approx}`} label={`${t('kamai')} · ${t('pending')}`} />
              <Stat value={w.startedAt ? mmss(now - w.startedAt) : '0:00'} label={t('walking')} />
            </View>
          ) : (
            <View style={[s.row, { alignItems: 'center' }]}>
              <Ring value={wallet?.steps_today ?? 0} max={wallet?.daily_step_cap ?? 10000} />
              <Stat value={Number(wallet?.kamai_balance ?? 0).toFixed(2)} label={t('kamai')} />
              <Stat value={`${wallet?.steps_today ?? 0}`} label={`${t('steps')} · ${t('today')}`} />
              <Stat value={`${wallet?.streak_days ?? 0}`} label={`${t('streak')} (${t('days')})`} />
            </View>
          )}
        </Card>
        {w.notice ? <Card style={s.notice}><Text style={s.noticeText}>{w.notice}</Text></Card> : null}
      </SafeAreaView>

      <View style={s.bottom}>
        {errText ? (
          <Card style={s.errCard}>
            <Text style={s.errText} accessibilityLiveRegion="polite">{errText}</Text>
            {w.error === 'health_denied' || w.error === 'health_unavailable' || w.error === 'health_update' ? (
              <Button label={t('openSettings')} kind="ghost" onPress={openHealthSettings} style={{ marginTop: 8, minHeight: 44 }} />
            ) : null}
          </Card>
        ) : null}
        {active ? (
          <>
            <Muted style={{ textAlign: 'center', marginBottom: 6 }}>{t('pendingNote')}</Muted>
            <Button label={t('endWalk')} sub={t('endWalkSub')} kind="dark" onPress={w.end} busy={w.phase === 'ending'} />
          </>
        ) : (
          <>
            <Muted style={{ textAlign: 'center', marginBottom: 6 }}>{t('keepOpen')}</Muted>
            <Button label={t('startWalk')} sub={t('startWalkSub')} onPress={w.start} busy={w.phase === 'starting'} />
          </>
        )}
      </View>

      <Modal visible={w.summary !== null} transparent animationType="fade" onRequestClose={w.clearSummary}>
        <View style={s.scrim}>
          <Card style={s.sheet}>
            <Text style={s.sheetTitle}>{t('walkDone')}</Text>
            <Text style={s.big}>+{w.summary?.credited}</Text>
            <Muted style={{ textAlign: 'center' }}>{t('kamai')} · {w.summary?.steps} {t('steps')} · {w.summary?.minutes} min</Muted>
            {w.summary && Number(w.summary.bonus) > 0 ? <Text style={s.bonus}>{t('streakBonus')} +{w.summary.bonus} ({w.summary.streak} {t('days')})</Text> : null}
            <Text style={s.balance}>{t('balance')}: {w.summary?.balance}</Text>
            <Button label={t('great')} onPress={w.clearSummary} style={{ alignSelf: 'stretch', marginTop: 14 }} />
          </Card>
        </View>
      </Modal>
    </View>
  );
}

const mk = (C: Pal) => StyleSheet.create({
  top: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 12 },
  topCard: { padding: 14, marginTop: 8, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 8, elevation: 4 },
  row: { flexDirection: 'row', gap: 8 },
  notice: { marginTop: 8, backgroundColor: C.soft, padding: 10 },
  noticeText: { color: C.text, fontSize: 13 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, paddingBottom: 20, backgroundColor: C.paper + 'F5', borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  errCard: { marginBottom: 10, borderColor: C.red, padding: 12 },
  errText: { color: C.red, fontSize: 14 },
  scrim: { flex: 1, backgroundColor: 'rgba(15,31,61,0.6)', justifyContent: 'center', padding: 24 },
  sheet: { alignItems: 'center', padding: 24 },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: C.text },
  big: { fontSize: 56, fontWeight: '900', color: C.green, marginVertical: 6 },
  bonus: { color: C.greenDark, fontWeight: '700', marginTop: 8 },
  balance: { marginTop: 10, fontSize: 16, color: C.text, fontWeight: '700' },
});
