import * as SecureStore from 'expo-secure-store';
import React, { useCallback, useEffect, useState, useMemo} from 'react';
import { Alert, FlatList, Modal, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import QRCode from 'react-native-qrcode-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, ApiError, cacheGet, cacheSet, Offer, Voucher, Wallet } from '../api';
import { Button, Card, H1, Muted } from '../components/ui';
import { Bar, Rise, Sheen } from '../components/fx';
import { currentPlace, haversineM } from '../geo';
import { MapView } from '../components/MapView';
import { useT } from '../i18n';
import { F, useTheme } from '../theme';
import type { Pal } from '../theme';

const KEY = 'voucher';

export function Rewards({ wallet, refresh }: { wallet: Wallet | null; refresh: () => void }) {
  const { C, isDark } = useTheme();
  const s = useMemo(() => mk(C), [C]);
  const { t } = useT();
  const [offers, setOffers] = useState<Offer[]>([]);
  const [loading, setLoading] = useState(false);
  const [buying, setBuying] = useState<string | null>(null);
  const [voucher, setVoucher] = useState<Voucher | null>(null);
  const [shown, setShown] = useState(false);
  const [me, setMe] = useState<{ lat: number; lng: number } | null>(null);
  const [lim, setLim] = useState<number | null>(null);
  const [locAsk, setLocAsk] = useState(false);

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

  const locate = async (ask: boolean) => {
    const p = await currentPlace(ask);
    if (p) { setMe(p); setLocAsk(false); } else setLocAsk(true);
  };
  useEffect(() => { locate(false); }, []);

  // About 80 m a minute, and streets are never a straight line, so add a third.
  const mins = (o: Offer) => (me && o.lat != null && o.lng != null
    ? Math.max(1, Math.ceil((haversineM({ ...me, t: 0 }, { lat: o.lat, lng: o.lng, t: 0 }) * 1.3) / 80)) : null);
  const pins = useMemo(() => {
    const seen = new Set<string>();
    return offers.filter((o) => o.lat != null && o.lng != null && !seen.has(o.business_name) && seen.add(o.business_name)).map((o) => ({ lat: o.lat as number, lng: o.lng as number, label: o.business_name }));
  }, [offers]);
  const shownOffers = offers
    .map((o) => ({ o, m: mins(o) }))
    .filter(({ m }) => lim === null || m === null || m <= lim)
    .sort((a, b) => (a.m ?? 9999) - (b.m ?? 9999));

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
        <H1>{t('tabCafes')}</H1>
        <Text style={s.bal}>{balance.toFixed(2)} {t('kamai')}</Text>
      </View>
      <FlatList
        data={shownOffers}
        keyExtractor={({ o }) => o.offer_id}
        contentContainerStyle={{ padding: 16, gap: 12 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { load(); refresh(); }} />}
        ListEmptyComponent={loading ? undefined : <Muted style={{ textAlign: 'center', marginTop: 40 }}>{offers.length && lim !== null ? t('nearNone') : t('offersEmpty')}</Muted>}
        ListHeaderComponent={<View style={{ gap: 10 }}>
          {voucher && !shown ? <Button label={`${t('yourVoucher')}: ${voucher.title}`} kind="dark" onPress={() => setShown(true)} /> : null}
          <View style={s.mapBox}>
            <MapView me={me} pins={pins} ringM={lim ? (lim * 80) / 1.3 : null} />
            <View style={s.mapChip}><Text style={{ color: '#101B3B', fontWeight: '800', fontSize: 13 }}>{pins.length} {t('tabCafes')}</Text></View>
          </View>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <RingGraphic lim={lim} />
            <View style={{ flex: 1, gap: 8 }}>
              <Text style={s.title}>{t('nearby')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {([5, 10, 15, 20, null] as (number | null)[]).map((n) => (
                  <Pressable key={String(n)} accessibilityRole="button" accessibilityState={{ selected: lim === n }} onPress={() => setLim(n)} style={[s.chip, lim === n && { backgroundColor: C.btnDark, borderColor: C.btnDark }]}>
                    <Text style={{ color: lim === n ? '#fff' : C.text, fontWeight: '700', fontSize: 12.5 }}>{n === null ? t('nearAll') : `${n} ${t('mn')}`}</Text>
                  </Pressable>
                ))}
              </View>
              {locAsk ? <Pressable onPress={() => locate(true)}><Text style={{ color: C.green, fontWeight: '700', fontSize: 13 }}>{t('nearLoc')} {t('nearAllow')}</Text></Pressable> : null}
            </View>
          </Card>
        </View>}
        renderItem={({ item: { o: item, m }, index }) => {
          const cost = Number(item.cost_kamai);
          const can = balance >= cost;
          const metres = m !== null ? m * 80 : null;
          const tint = Math.abs(item.title.length * 37) % 3;
          const body = isDark ? ['#2a1d4d', '#14304a', '#3a2a14'][tint] : ['#FFE3EB', '#D7F3EE', '#FFEFC2'][tint];
          return (
            <Rise i={index}>
            <View style={[s.stub, { backgroundColor: body, opacity: can ? 1 : 0.92 }]}>
              <View style={{ flex: 1, padding: 14, gap: 6 }}>
                <Text style={s.stubT}>{item.title}</Text>
                <Text style={s.stubB}>{item.business_name}</Text>
                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                  {metres !== null ? <View style={s.pill}><Text style={s.pillT}>{metres} m</Text></View> : null}
                  {m !== null ? <View style={s.pill}><Text style={s.pillT}>{t('walkMin', { n: m })}</Text></View> : null}
                </View>
                <Bar pct={(balance / Math.max(cost, 0.01)) * 100} color="#12B5A0" track="#00000018" height={6} style={{ marginTop: 2 }} />
              </View>
              <View style={s.notchTop} /><View style={s.notchBot} />
              <Pressable accessibilityRole="button" accessibilityLabel={`${t('getVoucher')} ${item.title}`} disabled={!can || buying === item.offer_id} onPress={() => buy(item)}
                style={[s.stubCost, { backgroundColor: can ? '#FFB300' : isDark ? '#2a3366' : '#ffffff99' }]}>
                <Text style={[s.costN, !can && { color: C.text }]}>{cost % 1 ? cost.toFixed(1) : cost}</Text>
                <Text style={[s.costL, !can && { color: C.muted }]}>{buying === item.offer_id ? '…' : can ? t('getVoucher') : t('kamai')}</Text>
                {can ? <Sheen every={2600} strength={0.4} /> : null}
              </Pressable>
            </View>
            </Rise>
          );
        }}
      />
      <VoucherModal voucher={voucher} visible={shown && voucher !== null} onClose={() => setShown(false)} />
    </SafeAreaView>
  );
}

/** Rings for 5, 10, 15 and 20 minutes of walking; the chosen one fills in. */
function RingGraphic({ lim }: { lim: number | null }) {
  const { C } = useTheme();
  return (
    <Svg width={78} height={78} viewBox="0 0 78 78">
      {[5, 10, 15, 20].map((n, k) => {
        const on = lim === null || n <= lim;
        return <Circle key={n} cx={39} cy={39} r={9 + k * 9.5} fill={on && lim === n ? C.green : 'none'} fillOpacity={0.18} stroke={on ? C.green : C.line} strokeWidth={on ? 2.5 : 1.5} />;
      })}
      <Circle cx={39} cy={39} r={4} fill={C.pink} />
    </Svg>
  );
}

function VoucherModal({ voucher, visible, onClose }: { voucher: Voucher | null; visible: boolean; onClose: () => void }) {
  const { C } = useTheme();
  const s = useMemo(() => mk(C), [C]);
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

const mk = (C: Pal) => StyleSheet.create({
  stub: { flexDirection: 'row', borderRadius: 24, overflow: 'hidden', minHeight: 112 },
  stubT: { fontSize: 20, fontFamily: F.display, color: C.text },
  stubB: { fontSize: 13.5, color: C.muted },
  pill: { backgroundColor: C.card, borderRadius: 99, paddingHorizontal: 9, paddingVertical: 3 },
  pillT: { fontSize: 12, fontWeight: '700', color: C.text },
  stubTrack: { height: 6, borderRadius: 6, backgroundColor: '#00000018', overflow: 'hidden', marginTop: 2 },
  stubFill: { height: '100%', backgroundColor: '#12B5A0', borderRadius: 6 },
  stubCost: { overflow: 'hidden', width: 92, alignItems: 'center', justifyContent: 'center', gap: 2 },
  costN: { fontSize: 34, fontFamily: F.display, color: '#101B3B' },
  costL: { fontSize: 12.5, fontWeight: '800', color: '#101B3B' },
  notchTop: { position: 'absolute', right: 80, top: -9, width: 18, height: 18, borderRadius: 9, backgroundColor: C.paper },
  notchBot: { position: 'absolute', right: 80, bottom: -9, width: 18, height: 18, borderRadius: 9, backgroundColor: C.paper },
  mapBox: { height: 230, borderRadius: 26, overflow: 'hidden', borderWidth: 1.5, borderColor: C.line },
  mapChip: { position: 'absolute', left: 12, bottom: 12, backgroundColor: '#fff', borderRadius: 99, paddingHorizontal: 14, paddingVertical: 7, elevation: 3 },
  chip: { borderWidth: 1.5, borderColor: C.line, borderRadius: 99, paddingHorizontal: 11, paddingVertical: 5, backgroundColor: C.card },
  head: { paddingHorizontal: 16, paddingTop: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  bal: { fontSize: 18, fontWeight: '800', color: C.green },
  title: { fontSize: 18, fontWeight: '800', color: C.text, marginBottom: 2 },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 },
  cost: { fontSize: 18, fontWeight: '800', color: C.text },
  scrim: { flex: 1, backgroundColor: 'rgba(15,31,61,0.6)', justifyContent: 'center', padding: 20 },
  ticket: { alignItems: 'center', padding: 22, gap: 8 },
  tTitle: { fontSize: 22, fontWeight: '800', color: C.text, textAlign: 'center' },
  qr: { padding: 14, backgroundColor: '#fff', borderRadius: 12, marginVertical: 10 },
  code: { fontSize: 38, fontWeight: '900', letterSpacing: 8, color: C.text },
  timer: { fontSize: 18, fontWeight: '700', color: C.green },
});
