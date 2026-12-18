import React, { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { DEFAULT_CENTER } from '../config';
import type { Fix } from '../geo';
import { useTheme } from '../theme';

// CARTO's Voyager and Dark Matter styles: clean, muted streets that let the route stand out. Free for light use;
// switch to a paid tile plan before a big launch (set EXPO_PUBLIC_TILE_URL to override).
const LIGHT = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
const DARK = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
const OVERRIDE = process.env.EXPO_PUBLIC_TILE_URL;

const html = (dark: boolean, c: { lat: number; lng: number }) => `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>
html,body,#m{height:100%;margin:0;background:${dark ? '#0d1226' : '#e9e6f3'}}
.leaflet-container{font-family:system-ui,sans-serif}
.me{position:relative;width:20px;height:20px}
.me i{position:absolute;inset:0;border-radius:50%;background:#F2336D;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.4)}
.me b{position:absolute;inset:-10px;border-radius:50%;background:#F2336D;opacity:.35;animation:p 1.8s ease-out infinite}
@keyframes p{from{transform:scale(.4);opacity:.5}to{transform:scale(1.5);opacity:0}}
.cafe{width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#101B3B;border:2px solid #FFB300;display:grid;place-items:center}
.cafe span{transform:rotate(45deg);color:#FFB300;font-weight:800;font-size:15px}
.leaflet-control-attribution{font-size:8px;background:rgba(255,255,255,.6)!important;border-radius:8px 0 0 0}
@media (prefers-reduced-motion:reduce){.me b{animation:none}}
</style></head><body><div id="m"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
var map=L.map('m',{zoomControl:false,attributionControl:true}).setView([${c.lat},${c.lng}],17);
L.tileLayer(${JSON.stringify(OVERRIDE ?? (dark ? DARK : LIGHT))},{maxZoom:19,subdomains:'abcd',attribution:'© OpenStreetMap © CARTO'}).addTo(map);
var casing=L.polyline([],{color:'#fff',weight:11,opacity:${dark ? 0.12 : 0.9},lineCap:'round',lineJoin:'round'}).addTo(map);
var line=L.polyline([],{color:'#F2336D',weight:6,opacity:1,lineCap:'round',lineJoin:'round'}).addTo(map);
var me=L.marker([${c.lat},${c.lng}],{icon:L.divIcon({className:'',html:'<div class="me"><b></b><i></i></div>',iconSize:[20,20],iconAnchor:[10,10]})}).addTo(map);
window.setTrail=function(pts){casing.setLatLngs(pts);line.setLatLngs(pts);if(pts.length){var p=pts[pts.length-1];me.setLatLng(p);map.panTo(p,{animate:true,duration:.8});}};
</script></body></html>`;

/** Street map with your walk drawn on it. Needs internet for map tiles. */
export function MapView({ trail }: { trail: Fix[] }) {
  const { isDark } = useTheme();
  const ref = useRef<React.ComponentRef<typeof WebView>>(null);
  const source = useMemo(() => ({ html: html(isDark, DEFAULT_CENTER) }), [isDark]);
  const push = (t: Fix[]) => ref.current?.injectJavaScript(`window.setTrail&&window.setTrail(${JSON.stringify(t.map((f) => [f.lat, f.lng]))});true;`);
  useEffect(() => { if (trail.length) push(trail); }, [trail]);
  return (
    <View style={StyleSheet.absoluteFill}>
      <WebView ref={ref} source={source} originWhitelist={['about:*', 'https://*']} javaScriptEnabled domStorageEnabled
        onLoadEnd={() => trail.length && push(trail)}
        style={{ backgroundColor: isDark ? '#0d1226' : '#e9e6f3' }} scrollEnabled={false} />
    </View>
  );
}
