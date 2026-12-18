import React, { useRef, useState } from 'react';
import { Dimensions, NativeScrollEvent, NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Planet } from '../components/Planet';
import { useT } from '../i18n';
import { F } from '../theme';

const W = Dimensions.get('window').width;

function Holes() {
  return (
    <View style={{ width: W - 80, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 }}>
      {Array.from({ length: 10 }).map((_, i) => (
        <View key={i} style={[s.hole, i < 4 && { backgroundColor: '#FFB300', borderBottomWidth: 4, borderBottomColor: '#C98C00' }]}>
          <Text style={{ color: i < 4 ? '#101B3B' : '#ffffff55', fontWeight: '800', fontSize: i < 4 ? 20 : 15 }}>{i < 4 ? 'ক' : i + 1}</Text>
        </View>
      ))}
    </View>
  );
}
function Pin() {
  return (
    <Svg width={150} height={170} viewBox="0 0 150 170">
      <Circle cx={75} cy={150} r={46} fill="#ffffff22" /><Circle cx={75} cy={150} r={26} fill="#ffffff33" />
      <Path d="M75 12c-27 0-45 20-45 44 0 32 45 84 45 84s45-52 45-84c0-24-18-44-45-44z" fill="#FFB300" />
      <Circle cx={75} cy={56} r={22} fill="#101B3B" />
    </Svg>
  );
}

/** Three short slides shown once, before sign-in. */
export function Intro({ onDone }: { onDone: () => void }) {
  const { t } = useT();
  const [i, setI] = useState(0);
  const ref = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const go = (n: number) => { ref.current?.scrollTo({ x: n * W, animated: true }); setI(n); };
  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => setI(Math.round(e.nativeEvent.contentOffset.x / W));
  const slides: [string, string, React.ReactNode][] = [
    [t('i1t'), t('i1b'), <Planet key="a" steps={4200} cap={10000} width={W} />],
    [t('i2t'), t('i2b'), <Holes key="b" />],
    [t('i3t'), t('i3b'), <Pin key="c" />],
  ];
  return (
    <View style={{ flex: 1, backgroundColor: '#0C1235' }}>
      <SafeAreaView style={{ flex: 1 }}>
        <View style={{ alignItems: 'flex-end', padding: 16 }}>
          <Pressable accessibilityRole="button" onPress={onDone}><Text style={{ color: '#ffffffb0', fontWeight: '700', fontSize: 15 }}>{t('iSkip')}</Text></Pressable>
        </View>
        <ScrollView ref={ref} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={onEnd} style={{ flex: 1 }}>
          {slides.map(([title, body, art], k) => (
            <View key={k} style={{ width: W, paddingHorizontal: 40, justifyContent: 'center', alignItems: 'center', gap: 24 }}>
              <View style={{ minHeight: 280, justifyContent: 'center', alignItems: 'center' }}>{art}</View>
              <Text style={s.title}>{title}</Text>
              <Text style={s.body}>{body}</Text>
            </View>
          ))}
        </ScrollView>
        <View style={{ padding: 24, gap: 18 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
            {slides.map((_, k) => <View key={k} style={{ width: k === i ? 24 : 8, height: 8, borderRadius: 4, backgroundColor: k === i ? '#FFB300' : '#ffffff44' }} />)}
          </View>
          <Pressable accessibilityRole="button" onPress={() => (i === 2 ? onDone() : go(i + 1))} style={s.btn}>
            <Text style={s.btnT}>{i === 2 ? t('iGo') : t('iNext')}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  hole: { width: '17.5%', aspectRatio: 1, borderRadius: 99, backgroundColor: '#1a2350', alignItems: 'center', justifyContent: 'center' },
  title: { color: '#fff', fontSize: 30, fontFamily: F.display, textAlign: 'center' },
  body: { color: '#ffffffb8', fontSize: 16.5, textAlign: 'center', lineHeight: 24 },
  btn: { backgroundColor: '#F2336D', borderRadius: 30, paddingVertical: 16, alignItems: 'center' },
  btnT: { color: '#fff', fontSize: 19, fontFamily: F.display },
});
