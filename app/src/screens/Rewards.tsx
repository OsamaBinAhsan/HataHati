import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Modal, RefreshControl, StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, ApiError, cacheGet, cacheSet, Offer, Voucher, Wallet } from '../api';
import { Button, Card, H1, Muted } from '../components/ui';
import { useT } from '../i18n';
import { C } from '../theme';

const KEY = 'voucher';

export function Rewards({ wallet, refresh }: { wallet: Wallet | null; refresh: () => void }) {
  const { t } = useT();
  const [offers, setOffers] = useState<Offer[]>([]);
  const [loading, setLoading] = useState(false);
  const [buying, setBuying] = useState<string | null>(null);
  const [voucher, setVoucher] = useState<Voucher | null>(null);
  const [shown, setShown] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { const o = (await api<{ offers: Offer[] }>('GET', '/v1/offers')).offers; setOffers(o); cacheSet('offers', o); } catch { /* shown as empty list */ } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    cacheGet<Offer[]>('offers').then((o) => o && setOffers((cur) => (cur.length ? cur : o)));
    load();
    SecureStore.getItemAsync(KEY).then((raw) => {
      if (!raw) return;
      const v = JSON.parse(raw) as Voucher;
      if (new Date(v.expires_at).getTime() > Date.now()) { setVoucher(v); setShown(true); }
    }).catch(() => {});
  }, [load]);

  const balance = Number(wallet?.kamai_balance ?? 0);

  const buy = (o: Offer) => {
    const cost = Number(o.cost_kamai);
    if (balance < cost) { Alert.alert(o.title, t('notEnough', { n: (cost - balance).toFixed(2) })); return; }
    Alert.alert(t('confirmBuyTitle'), `${o.title} · ${o.business_name}\n${t('confirmBuy', { n: o.cost_kamai })}`, [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('confirm'),
        onPress: async () => {
          setBuying(o.offer_id);
          try {
            const r = await api('POST', '/v1/marketplace/vouchers/purchase', { offer_id: o.offer_id });
            const v: Voucher = { ...r, title: o.title, business: o.business_name };
            await SecureStore.setItemAsync(KEY, JSON.stringify(v));
            setVoucher(v); setShown(true); refresh();
          } catch (e) {
            Alert.alert(t('error'), e instanceof ApiError ? (e.code === 'ERR_OFFLINE' ? t('offline') : e.message) : t('error'));
          } finally { setBuying(null); }
        },
      },
    ]);
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.paper }}>
      <View style={s.head}>
        <H1>{t('rewards')}</H1>
        <Text style={s.bal}>{balance.toFixed(2)} {t('kamai')}</Text>
      </View>
      <FlatList
        data={offers}
        keyExtractor={(o) => o.offer_id}
        contentContainerStyle={{ padding: 16, gap: 12 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { load(); refresh(); }} />}
        ListEmptyComponent={loading ? undefined : <Muted style={{ textAlign: 'center', marginTop: 40 }}>{t('offersEmpty')}</Muted>}
        ListHeaderComponent={voucher && !shown ? <Button label={`${t('yourVoucher')}: ${voucher.title}`} kind="dark" onPress={() => setShown(true)} style={{ marginBottom: 8 }} /> : undefined}
        renderItem={({ item }) => (
          <Card>
            <Text style={s.title}>{item.title}</Text>
            <Muted>{item.business_name} · {item.address_text}</Muted>
            <View style={s.foot}>
              <Text style={s.cost}>{Number(item.cost_kamai).toFixed(2)} {t('kamai')}</Text>
              <Button label={t('getVoucher')} onPress={() => buy(item)} busy={buying === item.offer_id} disabled={balance < Number(item.cost_kamai)} style={{ minHeight: 44, paddingVertical: 6 }} />
            </View>
          </Card>
        )}
      />
      <VoucherModal voucher={voucher} visible={shown && voucher !== null} onClose={() => setShown(false)} />
    </SafeAreaView>
  );
}

function VoucherModal({ voucher, visible, onClose }: { voucher: Voucher | null; visible: boolean; onClose: () => void }) {
  const { t } = useT();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!visible) return;
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, [visible]);
  if (!voucher) return null;
  const left = new Date(voucher.expires_at).getTime() - now;
  const live = left > 0;
  const m = Math.floor(left / 60000), sec = Math.floor((left % 60000) / 1000);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.scrim}>
        <Card style={s.ticket}>
          <Text style={s.tTitle}>{voucher.title}</Text>
          <Muted>{voucher.business}</Muted>
          <View style={[s.qr, !live && { opacity: 0.15 }]}>
            <QRCode value={voucher.qr_payload} size={210} />
          </View>
          <Text style={s.code} accessibilityLabel={`code ${voucher.short_code.split('').join(' ')}`}>{voucher.short_code}</Text>
          <Text style={[s.timer, !live && { color: C.red }]}>{live ? `${t('expiresIn')} ${m}:${String(sec).padStart(2, '0')}` : t('expired')}</Text>
          <Muted style={{ textAlign: 'center' }}>{t('showAtCounter')}</Muted>
          <Button label={t('close')} kind="ghost" onPress={onClose} style={{ alignSelf: 'stretch', marginTop: 12 }} />
        </Card>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  head: { paddingHorizontal: 16, paddingTop: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  bal: { fontSize: 18, fontWeight: '800', color: C.green },
  title: { fontSize: 18, fontWeight: '800', color: C.ink, marginBottom: 2 },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 },
  cost: { fontSize: 18, fontWeight: '800', color: C.ink },
  scrim: { flex: 1, backgroundColor: 'rgba(15,31,61,0.6)', justifyContent: 'center', padding: 20 },
  ticket: { alignItems: 'center', padding: 22, gap: 8 },
  tTitle: { fontSize: 22, fontWeight: '800', color: C.ink, textAlign: 'center' },
  qr: { padding: 14, backgroundColor: '#fff', borderRadius: 12, marginVertical: 10 },
  code: { fontSize: 38, fontWeight: '900', letterSpacing: 8, color: C.ink },
  timer: { fontSize: 18, fontWeight: '700', color: C.green },
});
