import { beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../src/db.js';
import { InsufficientFunds, auditLedger, ownedAccount, post, systemAccount } from '../src/ledger.js';
import { balanceOf, freshDb, makeUser } from './helpers.js';

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

describe('ledger', () => {
  it('posts a balanced transaction and updates both balances', async () => {
    const u = await makeUser(db);
    await db.tx(async (q) =>
      post(q, {
        type: 'T',
        idempotencyKey: 'l1',
        entries: [
          { accountId: await systemAccount(q, 'MINT'), amountCents: -500 },
          { accountId: await ownedAccount(q, 'USER_WALLET', u), amountCents: 500 },
        ],
      }),
    );
    expect(await balanceOf(db, u)).toBe(500);
  });

  it('rejects an unbalanced transaction', async () => {
    const u = await makeUser(db);
    await expect(
      db.tx(async (q) =>
        post(q, {
          type: 'T',
          idempotencyKey: 'l2',
          entries: [
            { accountId: await systemAccount(q, 'MINT'), amountCents: -500 },
            { accountId: await ownedAccount(q, 'USER_WALLET', u), amountCents: 400 },
          ],
        }),
      ),
    ).rejects.toThrow(/sum to zero/);
  });

  it('replaying an idempotency key changes nothing', async () => {
    const u = await makeUser(db);
    const run = () =>
      db.tx(async (q) =>
        post(q, {
          type: 'T',
          idempotencyKey: 'l3',
          entries: [
            { accountId: await systemAccount(q, 'MINT'), amountCents: -100 },
            { accountId: await ownedAccount(q, 'USER_WALLET', u), amountCents: 100 },
          ],
        }),
      );
    expect((await run()).duplicate).toBe(false);
    expect((await run()).duplicate).toBe(true);
    expect(await balanceOf(db, u)).toBe(100);
  });

  it('refuses to overdraw a wallet and leaves no partial writes', async () => {
    const u = await makeUser(db, 300);
    await expect(
      db.tx(async (q) =>
        post(q, {
          type: 'T',
          idempotencyKey: 'l4',
          entries: [
            { accountId: await ownedAccount(q, 'USER_WALLET', u), amountCents: -301 },
            { accountId: await systemAccount(q, 'ESCROW'), amountCents: 301 },
          ],
        }),
      ),
    ).rejects.toBeInstanceOf(InsufficientFunds);
    expect(await balanceOf(db, u)).toBe(300);
    const t = await db.query(`SELECT 1 FROM transactions WHERE idempotency_key = 'l4'`);
    expect(t.rows.length).toBe(0);
  });

  it('keeps the books consistent', async () => {
    expect(await auditLedger(db)).toEqual([]);
  });
});
