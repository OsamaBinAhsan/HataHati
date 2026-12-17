import { createSms } from './sms.js';
import { loadSecrets } from './config.js';
import { pgDb } from './db-pg.js';
import { migrate } from './migrate.js';
import { buildServer } from './server.js';
import { abandonStaleSessions } from './sessions.js';
import { expireVouchers } from './vouchers.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const db = pgDb(url);
await migrate(db);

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
