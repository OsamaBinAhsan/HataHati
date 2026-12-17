import React, { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { DEFAULT_CENTER, TILE_ATTRIBUTION, TILE_URL } from '../config';
import type { Fix } from '../geo';

const html = (tile: string, attribution: string, c: { lat: number; lng: number }) => `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>html,body,#m{height:100%;margin:0;background:#dfe8e3}.me{width:18px;height:18px;border-radius:50%;background:#0a7b55;border:3px solid #fff;box-shadow:0 0 0 2px rgba(10,123,85,.35),0 2px 6px rgba(0,0,0,.35)}.leaflet-control-attribution{font-size:9px}</style>
</head><body><div id="m"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
var map=L.map('m',{zoomControl:false,attributionControl:true}).setView([${c.lat},${c.lng}],16);
L.tileLayer(${JSON.stringify(tile)},{maxZoom:19,attribution:${JSON.stringify(attribution)}}).addTo(map);
var line=L.polyline([],{color:'#0a7b55',weight:6,opacity:.9,lineCap:'round'}).addTo(map);
var me=L.marker([${c.lat},${c.lng}],{icon:L.divIcon({className:'',html:'<div class="me"></div>',iconSize:[18,18],iconAnchor:[9,9]})}).addTo(map);
window.setTrail=function(pts){line.setLatLngs(pts);if(pts.length){var p=pts[pts.length-1];me.setLatLng(p);map.panTo(p,{animate:true});}};
</script></body></html>`;

/** Street map with your walk drawn on it. Needs internet for map tiles. */
export function MapView({ trail }: { trail: Fix[] }) {
  const ref = useRef<React.ComponentRef<typeof WebView>>(null);
  const source = useMemo(() => ({ html: html(TILE_URL, TILE_ATTRIBUTION, DEFAULT_CENTER) }), []);
  useEffect(() => {
    if (trail.length === 0) return;
    ref.current?.injectJavaScript(`window.setTrail&&window.setTrail(${JSON.stringify(trail.map((f) => [f.lat, f.lng]))});true;`);
  }, [trail]);
  return (
    <View style={StyleSheet.absoluteFill}>
      <WebView ref={ref} source={source} originWhitelist={['about:*', 'https://*']} javaScriptEnabled domStorageEnabled
        style={{ backgroundColor: '#dfe8e3' }} scrollEnabled={false} />
    </View>
  );
}
