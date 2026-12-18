import React, { useEffect, useState, useMemo} from 'react';
import { Text, View } from 'react-native';
import { api, cacheGet, cacheSet } from '../api';
import { useT } from '../i18n';
import { useTheme } from '../theme';
import type { Pal } from '../theme';
import { Card, Muted } from './ui';

type Walk = { session_id: string; started_at: string; steps: number; kamai: string };
type Vch = { voucher_id: string; status: string; cost_kamai: string; created_at: string; title: string; business_name: string };

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export function History({ reloadKey }: { reloadKey: unknown }) {
  const { C } = useTheme();
  const { lang } = useT();
  const bn = lang === 'bn';
  const [h, setH] = useState<{ walks: Walk[]; vouchers: Vch[] } | null>(null);
  useEffect(() => {
    cacheGet<{ walks: Walk[]; vouchers: Vch[] }>('history').then((c) => c && setH((cur) => cur ?? c));
    api('GET', '/v1/history').then((r) => { setH(r); cacheSet('history', r); }).catch(() => {});
  }, [reloadKey]);
  const status = (v: Vch) => (v.status === 'REDEEMED' ? (bn ? 'ব্যবহৃত' : 'used') : v.status === 'EXPIRED' ? (bn ? 'মেয়াদ শেষ' : 'expired') : (bn ? 'চালু' : 'active'));
  return (
    <Card style={{ gap: 8 }}>
      <Text style={{ fontSize: 18, fontWeight: '800', color: C.text }}>{bn ? 'ইতিহাস' : 'History'}</Text>
      {h && h.walks.length === 0 && h.vouchers.length === 0 ? <Muted>{bn ? 'এখনো কোনো হাঁটা নেই। প্রথম হাঁটা শুরু করুন।' : 'No walks yet. Start your first walk.'}</Muted> : null}
      {h?.walks.slice(0, 8).map((w) => (
        <View key={w.session_id} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ color: C.text }}>{day(w.started_at)} · {w.steps} {bn ? 'পা' : 'steps'}</Text>
          <Text style={{ color: C.green, fontWeight: '800' }}>+{Number(w.kamai).toFixed(2)}</Text>
        </View>
      ))}
      {h && h.vouchers.length > 0 ? <Text style={{ fontWeight: '800', color: C.text, marginTop: 6 }}>{bn ? 'ভাউচার' : 'Vouchers'}</Text> : null}
      {h?.vouchers.slice(0, 6).map((v) => (
        <View key={v.voucher_id} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ color: C.text, flex: 1 }} numberOfLines={1}>{v.title} · {v.business_name}</Text>
          <Text style={{ color: C.muted }}>{status(v)}</Text>
        </View>
      ))}
    </Card>
  );
}
