import React, { useEffect, useMemo, useState } from 'react';
import { Dimensions, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import { cacheGet, Offer, Wallet } from '../api';
import { Spin, Breathe, Bar, Burst, CountUp, Pop, Sheen } from '../components/fx';
import { Button, Card, Muted } from '../components/ui';
import { MapView } from '../components/MapView';
import { Planet } from '../components/Planet';
import { KAMAI_PER_1000_STEPS } from '../config';
import { currentPlace, haversineM } from '../geo';
import { openHealthSettings } from '../health';
import { useT } from '../i18n';
import { F, useTheme } from '../theme';
import type { Pal } from '../theme';
import { useWalk } from '../useWalk';

const mmss = (ms: number) => {
  const m = Math.max(0, Math.floor(ms / 60000));
  const sec = Math.max(0, Math.floor((ms % 60000) / 1000));
  return `${m}:${String(sec).padStart(2, '0')}`;
};
const W = Dimensions.get('window').width;

function KeepAwake() { useKeepAwake(); return null; }

export function Walk({ wallet, refresh }: { wallet: Wallet | null; refresh: () => void }) {
  const { t, lang, setLang } = useT();
  const { C } = useTheme();
  const s = useMemo(() => mk(C), [C]);
  const w = useWalk(refresh);
  const [now, setNow] = useState(Date.now());
  const [view, setView] = useState<'planet' | 'map'>('planet');
  const [offers, setOffers] = useState<Offer[]>([]);
  const [me, setMe] = useState<{ lat: number; lng: number } | null>(null);
  useEffect(() => { currentPlace(false).then(setMe); }, [wallet?.kamai_balance]);
  useEffect(() => { cacheGet<Offer[]>('offers').then((o) => o && setOffers(o)); }, [wallet?.kamai_balance]);
  useEffect(() => {
    if (w.phase !== 'active') return;
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, [w.phase]);

  const bn = lang === 'bn';
  const digits = (v: string | number) => (bn ? String(v).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]) : String(v));
  const active = w.phase === 'active' || w.phase === 'ending';
  const perHole = KAMAI_PER_1000_STEPS * (wallet?.plus ? 2 : 1);
  const approx = ((w.steps / 1000) * perHole).toFixed(2);
  const cap = wallet?.daily_step_cap ?? 10000;
  const holes = Math.max(1, Math.round(cap / 1000));
  const used = (wallet?.steps_today ?? 0) + (active ? w.steps : 0);
  const punched = Math.min(holes, Math.floor(used / 1000));
  const balance = Number(wallet?.kamai_balance ?? 0);
  const km = useMemo(() => { let d = 0; for (let i = 1; i < w.trail.length; i++) d += haversineM(w.trail[i - 1], w.trail[i]); return d / 1000; }, [w.trail]);
  const hour = new Date().getHours();
  const greet = hour < 5 ? t('greetNight') : hour < 12 ? t('greetMorning') : hour < 17 ? t('greetAfternoon') : t('greetEvening');
  const target = offers.length ? (offers.filter((o) => Number(o.cost_kamai) > balance).sort((a, b) => Number(a.cost_kamai) - Number(b.cost_kamai))[0] ?? offers.slice().sort((a, b) => Number(a.cost_kamai) - Number(b.cost_kamai))[0]) : null;
  const pins = useMemo(() => { const seen = new Set<string>(); return offers.filter((o) => o.lat != null && o.lng != null && !seen.has(o.business_name) && seen.add(o.business_name)).map((o) => ({ lat: o.lat as number, lng: o.lng as number })); }, [offers]);
  const tc = target ? Number(target.cost_kamai) : 0;
  const errText =
    w.error === 'health_unavailable' || w.error === 'health_update' ? `${t('healthNeeded')} ${t('healthInstall')}`
    : w.error === 'health_denied' ? t('healthDenied')
    : w.error === 'ad_incomplete' ? t('adFailed')
    : w.error === 'ad_unavailable' ? t('adNotReady')
    : w.error === 'offline' ? t('offline')
    : w.error === 'other' ? (w.errorMsg ?? t('error')) : null;

  const errBlock = errText ? (
    <Card style={s.errCard}>
      <Text style={s.errText} accessibilityLiveRegion="polite">{errText}</Text>
      {w.error === 'health_denied' || w.error === 'health_unavailable' || w.error === 'health_update' ? (
        <Button label={t('openSettings')} kind="ghost" onPress={openHealthSettings} style={{ marginTop: 8, minHeight: 44 }} />
      ) : null}
    </Card>
  ) : null;

  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      {active ? <KeepAwake /> : null}
      {!active ? (
        <>
          <SafeAreaView edges={['top']} style={{ flex: 1 }}>
            <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 150, gap: 14 }}>
              <View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={s.greet}>{greet}</Text>
                  <Pressable accessibilityRole="button" onPress={() => setLang(bn ? 'en' : 'bn')} style={s.langBtn}><Text style={{ color: C.text, fontWeight: '800', fontSize: 13 }}>{bn ? 'EN' : 'বাংলা'}</Text></Pressable>
                </View>
                <View style={s.heroRow}>
                  <Spin><View style={s.coin}><View style={s.coinIn}><Text style={s.coinT}>ক</Text></View></View></Spin>
                  <View>
                    <CountUp value={balance} decimals={2} style={s.bal} format={digits} />
                    <Text style={s.balL}>{t('kamai')}</Text>
                  </View>
                </View>
                <View style={s.chip}><Text style={{ fontSize: 15 }}>🔥</Text><Text style={s.chipT}>{digits(wallet?.streak_days ?? 0)} {t('days')} · {t('streak')}</Text></View>
              </View>

              <View style={s.ticket}>
                <View style={{ flexDirection: 'row', height: 8 }}>
                  {Array.from({ length: 12 }).map((_, i) => <View key={i} style={{ flex: 1, backgroundColor: ['#12B5A0', '#FFB300', '#F2336D'][i % 3] }} />)}
                </View>
                <Sheen every={5200} strength={0.12} />
                <View style={s.notchL} /><View style={s.notchR} />
                <View style={{ padding: 18, paddingTop: 14 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <Text style={s.tTitle}>{t('ticketT')}</Text>
                    <Text style={s.tSub}>{t('punched', { n: digits(punched), m: digits(holes) })}</Text>
                  </View>
                  <View style={s.dash} />
                  <View style={s.holes}>
                    {Array.from({ length: holes }).map((_, i) => (
                      <Pop key={i} trigger={i < punched} size={1.3} style={s.holeBox}>
                        <View style={[s.hole, i < punched && s.holeOn]}>
                          <Text style={[s.holeT, i < punched && { color: '#101B3B', fontSize: 20 }]}>{i < punched ? 'ক' : digits(i + 1)}</Text>
                        </View>
                      </Pop>
                    ))}
                  </View>
                  <Text style={s.tNote}>{t('holeNote', { k: digits(perHole), m: digits(holes) })}</Text>
                </View>
              </View>

              {target ? (
                <Card style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={s.nTitle} numberOfLines={1}>{balance >= tc ? t('rewardReady', { title: target.title }) : t('toReward', { n: digits((tc - balance).toFixed(2)), title: target.title })}</Text>
                    <Text style={{ color: C.muted, fontWeight: '700' }}>{digits(balance.toFixed(1))} / {digits(tc)}</Text>
                  </View>
                  <Bar pct={(balance / Math.max(tc, 0.01)) * 100} color="#FFB300" track={C.soft} height={12} />
                  <Muted>{target.business_name}</Muted>
                </Card>
              ) : null}
              <View style={s.miniMap}>
                {!active ? <MapView me={me} pins={pins} interactive={false} /> : null}
                <View style={s.miniChip}><Text style={{ color: '#101B3B', fontWeight: '800', fontSize: 13 }}>{digits(pins.length)} {t('tabCafes')}</Text></View>
              </View>
              {errBlock}
            </ScrollView>
          </SafeAreaView>
          <View style={s.ctaWrap} pointerEvents="box-none">
            <Breathe>
            <Pressable accessibilityRole="button" onPress={w.start} disabled={w.phase === 'starting'} style={({ pressed }) => [s.cta, pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] }, w.phase === 'starting' && { opacity: 0.6 }]}>
              <View style={{ flex: 1 }}>
                <Text style={s.ctaT}>{t('startWalk')}</Text>
                <Text style={s.ctaS}>{t('startWalkSub')}</Text>
              </View>
              <View style={s.play}><Text style={{ fontSize: 22, color: '#F2336D', marginLeft: 3 }}>▶</Text></View>
              <View style={[StyleSheet.absoluteFill, { borderRadius: 34, overflow: 'hidden' }]} pointerEvents="none"><Sheen every={3000} strength={0.28} /></View>
            </Pressable>
            </Breathe>
          </View>
        </>
      ) : (
        <View style={{ flex: 1, backgroundColor: '#0C1235' }}>
          {view === 'map' ? <MapView trail={w.trail} me={me} follow /> : (
            <Svg style={StyleSheet.absoluteFill}>
              <Defs><LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#0C1235" /><Stop offset="0.55" stopColor="#3a2a78" /><Stop offset="1" stopColor="#d63a78" /></LinearGradient></Defs>
              <Rect width="100%" height="100%" fill="url(#sky)" />
              {[[40, 120], [300, 90], [330, 200], [70, 260], [200, 60], [150, 180]].map(([x, y], i) => <Circle key={i} cx={x} cy={y} r={1.2} fill="#fff" opacity={0.7} />)}
            </Svg>
          )}
          <SafeAreaView edges={['top']} style={s.liveTop} pointerEvents="box-none">
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={s.live}><View style={s.liveDot} /><Text style={s.liveT}>{t('walking')}</Text></View>
              <Text style={s.timer}>{w.startedAt ? mmss(now - w.startedAt) : '0:00'}</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View>
                <Pop trigger={Math.floor(w.steps / 100)} size={1.06}><Text style={[s.huge, view === 'map' && { color: '#101B3B', textShadowColor: '#ffffffcc', textShadowRadius: 6 }]}>{digits(w.steps)}</Text></Pop>
                <Text style={[s.hugeL, view === 'map' && { color: '#101B3B' }]}>{t('steps')}</Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
                {(['planet', 'map'] as const).map((k) => (
                  <Pressable key={k} accessibilityRole="button" accessibilityState={{ selected: view === k }} onPress={() => setView(k)} style={[s.vw, view === k && { backgroundColor: '#fff' }]}>
                    <Text style={{ color: view === k ? '#101B3B' : '#fff', fontWeight: '800', fontSize: 13 }}>{k === 'planet' ? t('viewPlanet') : t('viewMap')}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
            {w.notice ? <View style={s.notice}><Text style={{ color: '#101B3B', fontSize: 13 }}>{w.notice}</Text></View> : null}
          </SafeAreaView>
          <View style={StyleSheet.absoluteFill} pointerEvents="none"><Burst fire={punched} /></View>
          {view === 'planet' ? <View style={s.planetWrap} pointerEvents="none"><Planet steps={used} cap={cap} width={W} /></View> : null}

          <View style={s.sheet}>
            {errBlock}
            <View style={{ flexDirection: 'row' }}>
              <View style={s.sStat}><Text style={s.sV}>{digits(approx)}</Text><Text style={s.sL}>{t('kamai')} · {t('pending')}</Text></View>
              <View style={s.sStat}><Text style={s.sV}>{digits(punched)}/{digits(holes)}</Text><Text style={s.sL}>{t('ticketShort')}</Text></View>
              <View style={s.sStat}><Text style={s.sV}>{digits(km.toFixed(1))}</Text><Text style={s.sL}>{t('kmWord')}</Text></View>
            </View>
            <Bar pct={(used / cap) * 100} color="#FFB300" track="#ffffff22" style={{ marginTop: 14 }} />
            <Text style={s.diag}>{w.source ? `${t('steps')}: ${w.source}` : ''}</Text>
            <Pressable accessibilityRole="button" onPress={w.end} disabled={w.phase === 'ending'} style={({ pressed }) => [s.end, (pressed || w.phase === 'ending') && { opacity: 0.8 }]}>
              <Text style={s.endT}>{t('endWalk')}</Text>
              <Text style={s.endS}>{t('endWalkSub')}</Text>
            </Pressable>
          </View>
        </View>
      )}

      <Modal visible={w.summary !== null} transparent animationType="fade" onRequestClose={w.clearSummary}>
        <View style={s.scrim}>
          <Card style={s.summary}>
            <Text style={s.sheetTitle}>{t('walkDone')}</Text>
            <View><CountUp value={Number(w.summary?.credited ?? 0)} decimals={2} style={s.big} format={(x) => `+${digits(x)}`} /><Burst fire={w.summary?.credited ?? ''} size={26} /></View>
            <Muted style={{ textAlign: 'center' }}>{t('kamai')} · {digits(w.summary?.steps ?? 0)} {t('steps')} · {digits(w.summary?.minutes ?? 0)} {t('mn')}</Muted>
            {w.summary && Number(w.summary.bonus) > 0 ? <Text style={s.bonus}>{t('streakBonus')} +{digits(w.summary.bonus)} ({digits(w.summary.streak)} {t('days')})</Text> : null}
            <Text style={s.balance}>{t('balance')}: {digits(w.summary?.balance ?? '')}</Text>
            <Button label={t('great')} onPress={w.clearSummary} style={{ alignSelf: 'stretch', marginTop: 14 }} />
          </Card>
        </View>
      </Modal>
    </View>
  );
}

const mk = (C: Pal) => StyleSheet.create({
  langBtn: { backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 5 },
  notchL: { position: 'absolute', left: -11, top: 74, width: 22, height: 22, borderRadius: 11, backgroundColor: C.paper },
  notchR: { position: 'absolute', right: -11, top: 74, width: 22, height: 22, borderRadius: 11, backgroundColor: C.paper },
  dash: { height: 0, borderTopWidth: 2, borderColor: '#ffffff33', borderStyle: 'dashed', marginTop: 10 },
  miniMap: { height: 190, borderRadius: 26, overflow: 'hidden', borderWidth: 1.5, borderColor: C.line },
  miniChip: { position: 'absolute', left: 12, bottom: 12, backgroundColor: '#fff', borderRadius: 99, paddingHorizontal: 14, paddingVertical: 7, elevation: 3 },
  greet: { color: C.muted, fontSize: 15 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 6 },
  coin: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#FFB300', alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: '#C98C00' },
  coinIn: { width: 46, height: 46, borderRadius: 23, borderWidth: 2.5, borderColor: '#C98C00', borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  coinT: { fontSize: 26, fontWeight: '800', color: '#101B3B' },
  bal: { fontSize: 60, lineHeight: 64, fontFamily: F.display, color: C.text },
  balL: { color: C.muted, fontSize: 14, marginTop: -4 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 12, backgroundColor: C.card, borderColor: C.line, borderWidth: 1.5, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 6 },
  chipT: { color: C.text, fontWeight: '700', fontSize: 13.5 },
  ticket: { backgroundColor: '#101B3B', borderRadius: 26, overflow: 'hidden' },
  tTitle: { color: '#fff', fontSize: 20, fontFamily: F.display },
  tSub: { color: '#ffffffb0', fontSize: 13.5 },
  holes: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12, marginVertical: 16 },
  holeBox: { width: '17.5%' },
  hole: { width: '100%', aspectRatio: 1, borderRadius: 99, backgroundColor: '#0b1330', alignItems: 'center', justifyContent: 'center', borderBottomWidth: 0 },
  holeOn: { backgroundColor: '#FFB300', borderBottomWidth: 4, borderBottomColor: '#C98C00' },
  holeT: { color: '#ffffff55', fontStyle: 'italic', fontWeight: '700' },
  tNote: { color: '#ffffffa8', fontSize: 13.5, lineHeight: 19 },
  nTitle: { flex: 1, color: C.text, fontSize: 16.5, fontWeight: '800', paddingRight: 8 },
  track: { height: 12, borderRadius: 12, backgroundColor: C.soft, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 12, backgroundColor: '#FFB300' },
  ctaWrap: { position: 'absolute', left: 16, right: 16, bottom: 14 },
  cta: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F2336D', borderRadius: 34, paddingVertical: 16, paddingLeft: 24, paddingRight: 14, shadowColor: '#F2336D', shadowOpacity: 0.45, shadowRadius: 16, elevation: 8 },
  ctaT: { color: '#fff', fontSize: 20, fontFamily: F.display },
  ctaS: { color: '#ffffffd9', fontSize: 13.5, marginTop: 1 },
  play: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  errCard: { borderColor: C.red, padding: 12, marginBottom: 10 },
  errText: { color: C.red, fontSize: 14 },
  liveTop: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 18, paddingTop: 8, gap: 4 },
  live: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#101B3Bcc', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#F2336D' },
  liveT: { color: '#fff', fontWeight: '800', fontSize: 13 },
  timer: { color: '#fff', fontSize: 18, fontFamily: F.display, textShadowColor: '#0008', textShadowRadius: 4 },
  huge: { color: '#fff', fontSize: 84, lineHeight: 90, fontFamily: F.display },
  hugeL: { color: '#ffffffb0', fontSize: 15, marginTop: -4 },
  vw: { backgroundColor: '#101B3Bcc', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 99 },
  notice: { backgroundColor: '#FFE9A8', borderRadius: 12, padding: 8, marginTop: 6 },
  planetWrap: { position: 'absolute', left: 0, right: 0, top: '27%' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#101B3B', borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 18, paddingBottom: 18 },
  sStat: { flex: 1, alignItems: 'center' },
  sV: { color: '#fff', fontSize: 26, fontFamily: F.display },
  sL: { color: '#ffffffa0', fontSize: 12, textAlign: 'center' },
  sTrack: { height: 10, borderRadius: 10, backgroundColor: '#ffffff22', marginTop: 14, overflow: 'hidden' },
  sFill: { height: '100%', backgroundColor: '#FFB300', borderRadius: 10 },
  diag: { color: '#ffffff70', fontSize: 11, textAlign: 'center', marginTop: 8, minHeight: 14 },
  end: { backgroundColor: '#F2336D', borderRadius: 30, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  endT: { color: '#fff', fontSize: 19, fontFamily: F.display },
  endS: { color: '#ffffffd9', fontSize: 12.5 },
  scrim: { flex: 1, backgroundColor: C.scrim, justifyContent: 'center', padding: 24 },
  summary: { alignItems: 'center', padding: 24 },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: C.text },
  big: { fontSize: 64, fontFamily: F.display, color: C.green, marginVertical: 6 },
  bonus: { color: C.green, fontWeight: '700', marginTop: 8 },
  balance: { marginTop: 10, fontSize: 16, color: C.text, fontWeight: '700' },
});
