// Usage: npm run grant-plus -- 01711000222 30
import { pgDb } from './db-pg.js';
import { normalizePhone } from './auth.js';
import { grantPlus } from './growth.js';

const [phone, days] = process.argv.slice(2);
if (!phone || !days || !process.env.DATABASE_URL) throw new Error('usage: DATABASE_URL=... npm run grant-plus -- <phone> <days>');
const db = pgDb(process.env.DATABASE_URL);
const u = await db.query<{ user_id: string }>('SELECT user_id FROM users WHERE phone = $1', [normalizePhone(phone)]);
if (!u.rows[0]) throw new Error('no such user');
console.log('Plus until', (await grantPlus(db, u.rows[0].user_id, Number(days))).toISOString());
await db.close();
