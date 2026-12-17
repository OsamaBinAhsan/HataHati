import type { Db } from '../src/db.js';
import { pgliteDb } from '../src/db-pglite.js';
import { createOwnedAccount, ownedAccount, post, systemAccount } from '../src/ledger.js';
import { migrate } from '../src/migrate.js';

export async function freshDb(): Promise<Db> {
  const db = await pgliteDb();
  await migrate(db);
  return db;
}

let counter = 0;

export async function makeUser(db: Db, fundCents = 0): Promise<string> {
  const phone = `+88017${String(10_000_000 + ++counter)}`;
  return db.tx(async (q) => {
    const u = await q.query<{ user_id: string }>('INSERT INTO users(phone) VALUES ($1) RETURNING user_id', [phone]);
    const id = u.rows[0].user_id;
    const wallet = await createOwnedAccount(q, 'USER_WALLET', id);
    if (fundCents > 0) {
      await post(q, {
        type: 'TEST_FUND',
        idempotencyKey: `fund:${id}`,
        entries: [
          { accountId: await systemAccount(q, 'MINT'), amountCents: -fundCents },
          { accountId: wallet, amountCents: fundCents },
        ],
      });
    }
    return id;
  });
}

export async function makeMerchant(db: Db, costKamai = '15.00') {
  return db.tx(async (q) => {
    const m = await q.query<{ merchant_id: string }>(
      `INSERT INTO merchants(business_name, address_text) VALUES ('Test Cafe', 'Block C') RETURNING merchant_id`,
    );
    const merchantId = m.rows[0].merchant_id;
    await createOwnedAccount(q, 'MERCHANT_REDEEMED', merchantId);
    const o = await q.query<{ offer_id: string }>(
      `INSERT INTO offers(merchant_id, title, cost_kamai) VALUES ($1, '20% off coffee', $2) RETURNING offer_id`,
      [merchantId, costKamai],
    );
    return { merchantId, offerId: o.rows[0].offer_id };
  });
}

export async function balanceOf(db: Db, userId: string): Promise<number> {
  const acc = await ownedAccount(db, 'USER_WALLET', userId);
  const r = await db.query<{ balance: string }>('SELECT balance FROM accounts WHERE account_id = $1', [acc]);
  return Math.round(Number(r.rows[0].balance) * 100);
}
