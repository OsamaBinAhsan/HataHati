// One-shot voucher expiry run, for use from a scheduler instead of the in-process timer.
import { pgDb } from './db-pg.js';
import { expireVouchers } from './vouchers.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const db = pgDb(url);
console.log(`expired ${await expireVouchers(db)} vouchers`);
await db.close();
