import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, ViewStyle } from 'react-native';
import { WebView } from 'react-native-webview';
import { DEFAULT_CENTER } from '../config';
import type { Fix } from '../geo';
import { useT } from '../i18n';
import { useTheme } from '../theme';

// CARTO's Voyager and Dark Matter styles: clean, muted streets that let the route stand out. Free for light use;
// switch to a paid tile plan before a big launch (set EXPO_PUBLIC_TILE_URL to override). OpenStreetMap is the backup.
const LIGHT = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
const DARK = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
const OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OVERRIDE = process.env.EXPO_PUBLIC_TILE_URL;
// Tile servers (OpenStreetMap in particular) refuse requests that carry no Referer. A page loaded from an inline string has
// none, so the page is given a real web address as its origin.
const ORIGIN = 'https://hatahati-api.onrender.com/';

export type Pin = { lat: number; lng: number; label?: string };
type Live = { trail?: Fix[]; me?: { lat: number; lng: number } | null; pins?: Pin[]; ringM?: number | null; follow?: boolean };

const html = (dark: boolean, interactive: boolean, c: { lat: number; lng: number }) => `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css">
<style>
html,body,#m{height:100%;margin:0;background:${dark ? '#0d1226' : '#e9e6f3'}}
.leaflet-container{font-family:system-ui,sans-serif}
.me{position:relative;width:20px;height:20px}
.me i{position:absolute;inset:0;border-radius:50%;background:#F2336D;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.4)}
.me b{position:absolute;inset:-10px;border-radius:50%;background:#F2336D;opacity:.35;animation:p 1.8s ease-out infinite}
@keyframes p{from{transform:scale(.4);opacity:.5}to{transform:scale(1.5);opacity:0}}
.pin{width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#101B3B;border:2px solid #FFB300;display:grid;place-items:center;box-shadow:0 3px 8px rgba(0,0,0,.35)}
.pin span{transform:rotate(45deg);color:#FFB300;font-weight:800;font-size:15px}
.leaflet-control-attribution{font-size:8px;background:rgba(255,255,255,.6)!important;border-radius:8px 0 0 0}
</style></head><body><div id="m"></div>
<script>
function post(x){try{window.ReactNativeWebView.postMessage(x)}catch(e){}}
window.onerror=function(m){post('js:'+m)};
var map,casing,line,me,ringL,pinsL,pending=null,errs=0,tl;
function boot(){
  map=L.map('m',{zoomControl:false,attributionControl:true,dragging:${interactive},touchZoom:${interactive},scrollWheelZoom:false,doubleClickZoom:${interactive},boxZoom:false,keyboard:false,tap:false}).setView([${c.lat},${c.lng}],16);
  var url=${JSON.stringify(OVERRIDE ?? (dark ? DARK : LIGHT))};
  tl=L.tileLayer(url,{maxZoom:19,subdomains:'abcd',referrerPolicy:'origin',crossOrigin:true,attribution:'© OpenStreetMap © CARTO'}).addTo(map);
  tl.on('tileerror',function(){post('err:'+errs);if(++errs===4){map.removeLayer(tl);tl=L.tileLayer(${JSON.stringify(OSM)},{maxZoom:19,referrerPolicy:'origin',crossOrigin:true,attribution:'© OpenStreetMap'}).addTo(map);}});
  tl.on('load',function(){post('tiles')});
  casing=L.polyline([],{color:'#fff',weight:11,opacity:${dark ? 0.12 : 0.9},lineCap:'round',lineJoin:'round'}).addTo(map);
  line=L.polyline([],{color:'#F2336D',weight:6,opacity:1,lineCap:'round',lineJoin:'round'}).addTo(map);
  me=L.marker([${c.lat},${c.lng}],{icon:L.divIcon({className:'',html:'<div class="me"><b></b><i></i></div>',iconSize:[20,20],iconAnchor:[10,10]})});
  ringL=L.layerGroup().addTo(map);pinsL=L.layerGroup().addTo(map);
  var fix=function(){map.invalidateSize()};setTimeout(fix,100);setTimeout(fix,600);setTimeout(fix,1800);window.addEventListener('resize',fix);
  post('ready');if(pending)window.setState(pending);
}
window.setState=function(s){
  if(!map){pending=s;return}
  var pts=(s.trail||[]);casing.setLatLngs(pts);line.setLatLngs(pts);
  var pos=pts.length?pts[pts.length-1]:(s.me?[s.me.lat,s.me.lng]:null);
  if(pos){me.setLatLng(pos);if(!map.hasLayer(me))me.addTo(map)}
  ringL.clearLayers();pinsL.clearLayers();
  (s.pins||[]).forEach(function(p){L.marker([p.lat,p.lng],{icon:L.divIcon({className:'',html:'<div class="pin"><span>ক</span></div>',iconSize:[30,30],iconAnchor:[8,30]})}).addTo(pinsL)});
  var group=[];
  if(s.ringM&&pos){var rc=L.circle(pos,{radius:s.ringM,color:'#12B5A0',weight:2.5,fillColor:'#12B5A0',fillOpacity:.12,dashArray:'6 6'}).addTo(ringL);map.fitBounds(rc.getBounds(),{padding:[20,20],animate:true,maxZoom:17})}
  else if(s.follow&&pos){map.panTo(pos,{animate:true,duration:.8})}
  else if(!s.follow&&pos&&!map._moved){var all=[pos].concat((s.pins||[]).map(function(p){return[p.lat,p.lng]}));map.fitBounds(all,{padding:[28,28],maxZoom:17,animate:false});map._moved=1}
};
function load(srcs,i){
  if(typeof L!=='undefined'){boot();return}
  if(i>=srcs.length){post('fail');return}
  var s=document.createElement('script');s.src=srcs[i];s.onload=boot;s.onerror=function(){load(srcs,i+1)};document.head.appendChild(s);
}
load(['https://unpkg.com/leaflet@1.9.4/dist/leaflet.js','https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js'],0);
</script></body></html>`;

/** Street map. Shows your route, your position, cafe pins and a walking-distance ring. Needs internet for map tiles. */
export function MapView({ trail, me, pins, ringM, follow, interactive = true, style }: Live & { interactive?: boolean; style?: ViewStyle }) {
  const { isDark, C } = useTheme();
  const { lang } = useT();
  const ref = useRef<React.ComponentRef<typeof WebView>>(null);
  const ready = useRef(false);
  const [status, setStatus] = useState<'loading' | 'ok' | 'fail'>('loading');
  const [why, setWhy] = useState('');
  const source = useMemo(() => ({ html: html(isDark, interactive, me ?? DEFAULT_CENTER), baseUrl: ORIGIN }), [isDark, interactive]); // eslint-disable-line react-hooks/exhaustive-deps
  const state = useMemo(() => JSON.stringify({ trail: (trail ?? []).map((f) => [f.lat, f.lng]), me, pins, ringM, follow }), [trail, me, pins, ringM, follow]);
  useEffect(() => { if (ready.current) ref.current?.injectJavaScript(`window.setState(${state});true;`); }, [state]);
  useEffect(() => { ready.current = false; setStatus('loading'); const id = setTimeout(() => setStatus((s) => (s === 'loading' ? 'fail' : s)), 12000); return () => clearTimeout(id); }, [source]);
  return (
    <View style={[StyleSheet.absoluteFill, style]}>
      <WebView ref={ref} source={source} originWhitelist={['about:*', 'https://*']} javaScriptEnabled domStorageEnabled mixedContentMode="always"
        onMessage={(e) => {
          const m = e.nativeEvent.data;
          if (m === 'ready') { ready.current = true; ref.current?.injectJavaScript(`window.setState(${state});true;`); }
          if (m === 'tiles') setStatus('ok');
          if (m === 'fail') { setWhy('map library did not load'); setStatus('fail'); }
          if (m.startsWith('js:') || m.startsWith('err:')) setWhy(m);
        }}
        onError={(e) => { setWhy(`web view: ${e.nativeEvent.description}`); setStatus('fail'); }}
        style={{ backgroundColor: isDark ? '#0d1226' : '#e9e6f3' }} scrollEnabled={false} />
      {status === 'fail' ? (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: isDark ? '#0d1226' : '#e9e6f3', padding: 16 }]}>
          <Text style={{ color: C.text, fontWeight: '800', textAlign: 'center' }}>{lang === 'bn' ? 'ম্যাপ লোড হয়নি' : 'The map could not load'}</Text>
          <Text style={{ color: C.muted, textAlign: 'center', marginTop: 4 }}>{lang === 'bn' ? 'ইন্টারনেট দেখে আবার খুলুন।' : 'Check your internet and open this screen again.'}</Text>
          {why ? <Text style={{ color: C.muted, fontSize: 11, marginTop: 6 }}>{why}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}
