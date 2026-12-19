// Demo data for local development: one cafe, two offers, and a merchant staff login.
import { createOwnedAccount } from './ledger.js';
import { pgDb } from './db-pg.js';
import { migrate } from './migrate.js';
import { normalizePhone } from './auth.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const staffPhone = normalizePhone(process.env.SEED_STAFF_PHONE ?? '01711000111');

const db = pgDb(url);
await migrate(db);
await db.tx(async (q) => {
  const m = await q.query<{ merchant_id: string }>(
    `INSERT INTO merchants(business_name, address_text, lat, lng) VALUES ('Campus Brew Cafe', 'Block C, Bashundhara R/A', 23.8165, 90.4262) RETURNING merchant_id`,
  );
  const merchantId = m.rows[0].merchant_id;
  await createOwnedAccount(q, 'MERCHANT_REDEEMED', merchantId);
  await q.query(`INSERT INTO users(phone, role, merchant_id) VALUES ($1, 'MERCHANT', $2) ON CONFLICT (phone) DO NOTHING`, [staffPhone, merchantId]);
  await q.query(
    `INSERT INTO offers(merchant_id, title, cost_kamai, ref_value_bdt) VALUES
       ($1, 'Free coffee', 15, 60), ($1, '20% off a snack', 6, 30), ($1, 'Cha, buy one get one', 18, 40)`,
    [merchantId],
  );
});
console.log(`Seeded Campus Brew Cafe. Merchant staff phone: ${staffPhone}`);
await db.close();
