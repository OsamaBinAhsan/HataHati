import { createSms } from './sms.js';
import { loadSecrets } from './config.js';
import { pgDb } from './db-pg.js';
import { migrate } from './migrate.js';
import { buildServer } from './server.js';
import { abandonStaleSessions } from './sessions.js';
import { expireVouchers } from './vouchers.js';
import { createMerchant, createOffer } from './ops.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const db = pgDb(url);
await migrate(db);

// SEED_DEMO=1 (test servers): add one cafe with two offers if there are none, so the app has something to redeem.
if (process.env.SEED_DEMO === '1' && process.env.DEMO_STAFF_PHONE) {
  const n = await db.query<{ n: string }>('SELECT count(*)::text AS n FROM merchants');
  if (Number(n.rows[0].n) === 0) {
    const m = await createMerchant(db, 'seed', { name: 'Demo Cafe', address: 'Block D, NSU', staffPhone: process.env.DEMO_STAFF_PHONE, commissionPct: 10 });
    await createOffer(db, 'seed', { merchantId: m.merchantId, title: 'Free coffee', costKamai: 0.5, refValueBdt: 80 });
    await createOffer(db, 'seed', { merchantId: m.merchantId, title: '20% off any snack', costKamai: 0.2, refValueBdt: 40 });
    console.log('Seeded Demo Cafe with 2 offers');
  }
}

if (process.env.NODE_ENV === 'production' && process.env.ADS_PROVIDER !== 'admob') {
  console.warn('ADS_PROVIDER is not "admob": no walking session can start until a real ad network is connected');
}
const app = buildServer(db, loadSecrets(), createSms(), { logger: true, trustProxy: process.env.TRUST_PROXY === '1' });

// Refund expired vouchers once a minute. With several instances this is still safe (SKIP LOCKED + idempotency).
setInterval(() => expireVouchers(db).catch((e) => console.error('expire failed', e)), 60_000).unref();

setInterval(() => abandonStaleSessions(db).catch((e) => console.error('session sweep failed', e)), 10 * 60_000).unref();

const port = Number(process.env.PORT ?? 3000);
await app.listen({ port, host: '0.0.0.0' });
console.log(`HataHati backend listening on :${port}`);
