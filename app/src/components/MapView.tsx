import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, LayoutChangeEvent, PanResponder, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { DEFAULT_CENTER } from '../config';
import type { Fix } from '../geo';
import { useT } from '../i18n';
import { useTheme } from '../theme';

/**
 * A small map drawn natively: street tiles are plain images placed on a grid, and the route, ring, pins and your dot
 * are drawn over them. No web view and no map library, so nothing else has to load.
 * Tiles: CARTO's Voyager and Dark Matter styles (free for light use) with OpenStreetMap as the backup. Move to a paid
 * tile plan before a big launch (EXPO_PUBLIC_TILE_URL overrides the style).
 */
const HEADERS = { Referer: 'https://hatahati-api.onrender.com/', 'User-Agent': 'HataHati/0.8 (Android)' };
const OVERRIDE = process.env.EXPO_PUBLIC_TILE_URL;
const SOURCES = (dark: boolean) => [
  (z: number, x: number, y: number) => OVERRIDE ? OVERRIDE.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)).replace('{s}', 'a').replace('{r}', '')
    : `https://${'abc'[(x + y) % 3]}.basemaps.cartocdn.com/${dark ? 'dark_all' : 'rastertiles/voyager'}/${z}/${x}/${y}@2x.png`,
  (z: number, x: number, y: number) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
];

export type Pin = { lat: number; lng: number; label?: string };
type Props = { trail?: Fix[]; me?: { lat: number; lng: number } | null; pins?: Pin[]; ringM?: number | null; follow?: boolean; interactive?: boolean; style?: ViewStyle };

const worldPx = (lat: number, lng: number, z: number) => {
  const s = 256 * 2 ** z;
  const sin = Math.sin((lat * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * s, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s };
};
const fromPx = (x: number, y: number, z: number) => {
  const s = 256 * 2 ** z;
  const n = Math.PI - (2 * Math.PI * y) / s;
  return { lat: (180 / Math.PI) * Math.atan(Math.sinh(n)), lng: (x / s) * 360 - 180 };
};

export function MapView({ trail, me, pins, ringM, follow, interactive = true, style }: Props) {
  const { isDark, C, lite } = useTheme();
  const { lang } = useT();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [src, setSrc] = useState(0);
  const errs = useRef(0);
  const [loaded, setLoaded] = useState(0);
  const [dead, setDead] = useState(false);
  const [z, setZ] = useState(16);
  const [centre, setCentre] = useState<{ lat: number; lng: number } | null>(null);
  const moved = useRef(false);
  const pulse = useRef(new Animated.Value(0)).current;

  const pos = useMemo(() => {
    const last = trail && trail.length ? trail[trail.length - 1] : null;
    return last ? { lat: last.lat, lng: last.lng } : me ?? null;
  }, [trail, me]);
  const cos = Math.cos(((pos?.lat ?? DEFAULT_CENTER.lat) * Math.PI) / 180);

  // Choose the first view: the ring, or everything worth seeing, or just where you are.
  useEffect(() => {
    if (!size.w || moved.current) return;
    const base = pos ?? DEFAULT_CENTER;
    if (ringM && pos) {
      const fit = Math.log2((0.42 * Math.min(size.w, size.h) * 156543.03 * cos) / ringM);
      setZ(Math.max(12, Math.min(18, Math.floor(fit)))); setCentre(base); return;
    }
    if (follow) { setZ(17); setCentre(base); return; }
    const pts = [...(pos ? [pos] : []), ...(pins ?? [])];
    if (pts.length > 1) {
      const lats = pts.map((p) => p.lat), lngs = pts.map((p) => p.lng);
      const c = { lat: (Math.min(...lats) + Math.max(...lats)) / 2, lng: (Math.min(...lngs) + Math.max(...lngs)) / 2 };
      let best = 13;
      for (let zz = 17; zz >= 13; zz--) {
        const a = worldPx(Math.max(...lats), Math.min(...lngs), zz), b = worldPx(Math.min(...lats), Math.max(...lngs), zz);
        if (Math.abs(b.x - a.x) < size.w - 90 && Math.abs(b.y - a.y) < size.h - 90) { best = zz; break; }
      }
      setZ(best); setCentre(c); return;
    }
    setZ(16); setCentre(base);
  }, [size.w, size.h, ringM, pos?.lat, pos?.lng, pins?.length, follow]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { moved.current = false; }, [ringM]);
  useEffect(() => { if (follow && pos) setCentre(pos); }, [follow, pos?.lat, pos?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (lite) { pulse.setValue(0); return; }
    const l = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1800, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    l.start();
    return () => l.stop();
  }, [lite, pulse]);

  const c = centre ?? pos ?? DEFAULT_CENTER;
  const cpx = worldPx(c.lat, c.lng, z);
  const left0 = cpx.x - size.w / 2, top0 = cpx.y - size.h / 2;
  const tiles: { x: number; y: number }[] = [];
  if (size.w) {
    const n = 2 ** z;
    for (let tx = Math.floor(left0 / 256); tx <= Math.floor((left0 + size.w) / 256); tx++)
      for (let ty = Math.floor(top0 / 256); ty <= Math.floor((top0 + size.h) / 256); ty++)
        if (ty >= 0 && ty < n) tiles.push({ x: ((tx % n) + n) % n, y: ty, ...{ rx: tx } } as any);
  }
  const place = (lat: number, lng: number) => { const p = worldPx(lat, lng, z); return { x: p.x - left0, y: p.y - top0 }; };

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => interactive,
    onMoveShouldSetPanResponder: (_e, g) => interactive && (Math.abs(g.dx) > 4 || Math.abs(g.dy) > 4),
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_e, g) => {
      moved.current = true;
      const d = { x: g.dx - (last.current.x), y: g.dy - (last.current.y) };
      last.current = { x: g.dx, y: g.dy };
      setCentre((cur) => { const base = cur ?? DEFAULT_CENTER; const p = worldPx(base.lat, base.lng, zRef.current); return fromPx(p.x - d.x, p.y - d.y, zRef.current); });
    },
    onPanResponderRelease: () => { last.current = { x: 0, y: 0 }; },
    onPanResponderTerminate: () => { last.current = { x: 0, y: 0 }; },
  }), [interactive]);
  const last = useRef({ x: 0, y: 0 });
  const zRef = useRef(z);
  zRef.current = z;

  const onTileError = () => {
    errs.current += 1;
    if (errs.current === 6 && src === 0) { setSrc(1); }
    if (errs.current >= 14) setDead(true);
  };
  const url = SOURCES(isDark)[src];
  const bg = isDark ? '#0d1226' : '#e9e6f3';
  const mpp = (156543.03 * cos) / 2 ** z;

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: bg, overflow: 'hidden' }, style]} onLayout={(e: LayoutChangeEvent) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} {...pan.panHandlers}>
      {tiles.map((t: any) => {
        const key = `${z}/${t.rx}/${t.y}/${src}`;
        return (
          <Image key={key} source={{ uri: url(z, t.x, t.y), headers: HEADERS }} resizeMode="cover" fadeDuration={lite ? 0 : 200}
            style={{ position: 'absolute', left: t.rx * 256 - left0, top: t.y * 256 - top0, width: 256, height: 256 }}
            onLoad={() => setLoaded((n) => n + 1)} onError={onTileError} />
        );
      })}
      {size.w > 0 ? (
        <Svg width={size.w} height={size.h} style={StyleSheet.absoluteFill} pointerEvents="none">
          {ringM && pos ? (() => { const p = place(pos.lat, pos.lng); const r = ringM / mpp; return <><Circle cx={p.x} cy={p.y} r={r} fill="#12B5A0" fillOpacity={0.14} /><Circle cx={p.x} cy={p.y} r={r} fill="none" stroke="#12B5A0" strokeWidth={2.5} strokeDasharray="8 6" /></>; })() : null}
          {trail && trail.length > 1 ? (() => { const pts = trail.map((f) => { const p = place(f.lat, f.lng); return `${p.x},${p.y}`; }).join(' '); return <><Polyline points={pts} fill="none" stroke="#ffffff" strokeOpacity={isDark ? 0.14 : 0.95} strokeWidth={11} strokeLinecap="round" strokeLinejoin="round" /><Polyline points={pts} fill="none" stroke="#F2336D" strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" /></>; })() : null}
        </Svg>
      ) : null}
      {size.w > 0 ? (pins ?? []).map((p, i) => { const q = place(p.lat, p.lng); return (
        <View key={i} pointerEvents="none" style={{ position: 'absolute', left: q.x - 16, top: q.y - 36 }}>
          <View style={st.pin}><Text style={st.pinT}>ক</Text></View>
        </View>); }) : null}
      {size.w > 0 && pos ? (() => { const q = place(pos.lat, pos.lng); return (
        <View pointerEvents="none" style={{ position: 'absolute', left: q.x - 10, top: q.y - 10, width: 20, height: 20 }}>
          {!lite ? <Animated.View style={[st.halo, { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 2.6] }) }] }]} /> : null}
          <View style={st.me} />
        </View>); })() : null}
      {interactive ? (
        <View style={st.zoom}>
          <Pressable accessibilityRole="button" accessibilityLabel="Zoom in" onPress={() => { moved.current = true; setZ((v) => Math.min(18, v + 1)); }} style={st.zb}><Text style={st.zt}>+</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Zoom out" onPress={() => { moved.current = true; setZ((v) => Math.max(11, v - 1)); }} style={st.zb}><Text style={st.zt}>−</Text></Pressable>
        </View>
      ) : null}
      <Text style={st.attr} pointerEvents="none">© OpenStreetMap{src === 0 ? ' © CARTO' : ''}</Text>
      {dead && loaded === 0 ? (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: bg, padding: 16 }]}>
          <Text style={{ color: C.text, fontWeight: '800', textAlign: 'center' }}>{lang === 'bn' ? 'ম্যাপ লোড হয়নি' : 'The map could not load'}</Text>
          <Text style={{ color: C.muted, textAlign: 'center', marginTop: 4 }}>{lang === 'bn' ? 'ইন্টারনেট দেখে আবার খুলুন।' : 'Check your internet and open this screen again.'}</Text>
        </View>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  pin: { width: 32, height: 32, borderRadius: 16, borderBottomLeftRadius: 2, transform: [{ rotate: '-45deg' }], backgroundColor: '#101B3B', borderWidth: 2, borderColor: '#FFB300', alignItems: 'center', justifyContent: 'center', elevation: 4 },
  pinT: { color: '#FFB300', fontWeight: '800', fontSize: 15, transform: [{ rotate: '45deg' }] },
  me: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#F2336D', borderWidth: 3, borderColor: '#fff', elevation: 5 },
  halo: { position: 'absolute', left: 0, top: 0, width: 20, height: 20, borderRadius: 10, backgroundColor: '#F2336D' },
  zoom: { position: 'absolute', right: 10, top: 10, gap: 6 },
  zb: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', elevation: 3 },
  zt: { fontSize: 22, color: '#101B3B', fontWeight: '800', marginTop: -2 },
  attr: { position: 'absolute', right: 6, bottom: 3, fontSize: 9, color: '#101B3B', backgroundColor: '#ffffffaa', paddingHorizontal: 4, borderRadius: 4 },
});
