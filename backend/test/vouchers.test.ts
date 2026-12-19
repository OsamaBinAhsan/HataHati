import { beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../src/db.js';
import { auditLedger } from '../src/ledger.js';
import { expireVouchers, purchaseVoucher, redeemVoucher, signToken, verifyToken } from '../src/vouchers.js';
import { balanceOf, freshDb, makeMerchant, makeUser } from './helpers.js';

const SECRET = 'test-voucher-secret-123456';
const NOW = new Date('2026-12-09T06:00:00Z');
const later = (min: number) => new Date(NOW.getTime() + min * 60_000);

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

describe('vouchers', () => {
  it('allows three vouchers a week and no more', async () => {
    const u = await makeUser(db, 10_000);
    const { offerId } = await makeMerchant(db, '1.00');
    for (let i = 0; i < 3; i++) await purchaseVoucher(db, SECRET, u, offerId, NOW);
    await expect(purchaseVoucher(db, SECRET, u, offerId, NOW)).rejects.toMatchObject({ code: 'ERR_WEEKLY_LIMIT' });
  });
  it('purchase debits the wallet into escrow and returns a signed QR', async () => {
    const u = await makeUser(db, 4500);
    const { merchantId, offerId } = await makeMerchant(db, '15.00');
    const v = await purchaseVoucher(db, SECRET, u, offerId, NOW);
    expect(v.remainingBalance).toBe('30.00');
    expect(await balanceOf(db, u)).toBe(3000);
    expect(v.shortCode).toMatch(/^\d{6}$/);
    expect(verifyToken(SECRET, v.qrPayload)?.voucherId).toBe(v.voucherId);
    expect(merchantId).toBeTruthy();
  });

  it('refuses to sell a voucher the user cannot afford', async () => {
    const u = await makeUser(db, 1000);
    const { offerId } = await makeMerchant(db, '15.00');
    await expect(purchaseVoucher(db, SECRET, u, offerId, NOW)).rejects.toMatchObject({ code: 'INSUFFICIENT_KAMAI' });
    expect(await balanceOf(db, u)).toBe(1000);
    const n = await db.query('SELECT 1 FROM vouchers WHERE user_id = $1', [u]);
    expect(n.rows.length).toBe(0);
  });

  it('redeems exactly once, by QR or by 6-digit code', async () => {
    const u = await makeUser(db, 3000);
    const { merchantId, offerId } = await makeMerchant(db, '15.00');
    const a = await purchaseVoucher(db, SECRET, u, offerId, NOW);
    expect((await redeemVoucher(db, SECRET, merchantId, a.qrPayload, later(1))).status).toBe('VALID');
    expect((await redeemVoucher(db, SECRET, merchantId, a.qrPayload, later(2))).status).toBe('ALREADY_REDEEMED');

    const b = await purchaseVoucher(db, SECRET, u, offerId, NOW);
    expect((await redeemVoucher(db, SECRET, merchantId, b.shortCode, later(1))).status).toBe('VALID');
    expect((await redeemVoucher(db, SECRET, merchantId, b.shortCode, later(2))).status).toBe('NOT_FOUND');
  });

  it('two simultaneous scans cannot both succeed', async () => {
    const u = await makeUser(db, 1500);
    const { merchantId, offerId } = await makeMerchant(db, '15.00');
    const v = await purchaseVoucher(db, SECRET, u, offerId, NOW);
    const results = await Promise.all([
      redeemVoucher(db, SECRET, merchantId, v.qrPayload, later(1)),
      redeemVoucher(db, SECRET, merchantId, v.qrPayload, later(1)),
    ]);
    expect(results.filter((r) => r.status === 'VALID').length).toBe(1);
  });

  it('rejects expired vouchers, forged tokens and other merchants', async () => {
    const u = await makeUser(db, 3000);
    const m1 = await makeMerchant(db, '15.00');
    const m2 = await makeMerchant(db, '15.00');
    const v = await purchaseVoucher(db, SECRET, u, m1.offerId, NOW);
    expect((await redeemVoucher(db, SECRET, m1.merchantId, v.qrPayload, later(11))).status).toBe('EXPIRED');

    const v2 = await purchaseVoucher(db, SECRET, u, m1.offerId, NOW);
    expect((await redeemVoucher(db, SECRET, m2.merchantId, v2.qrPayload, later(1))).status).toBe('WRONG_MERCHANT');
    expect((await redeemVoucher(db, SECRET, m2.merchantId, v2.shortCode, later(1))).status).toBe('NOT_FOUND');

    const forged = signToken('some-other-secret-value', v2.voucherId, Math.floor(later(5).getTime() / 1000));
    expect((await redeemVoucher(db, SECRET, m1.merchantId, forged, later(1))).status).toBe('NOT_FOUND');
    const tampered = v2.qrPayload.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
    expect((await redeemVoucher(db, SECRET, m1.merchantId, tampered, later(1))).status).toBe('NOT_FOUND');
  });

  it('refunds expired vouchers minus the 5% fee, once', async () => {
    const solo = await freshDb(); // isolated: the sweep counts every due voucher in the database
    const u = await makeUser(solo, 2000);
    const { offerId } = await makeMerchant(solo, '15.00');
    await purchaseVoucher(solo, SECRET, u, offerId, NOW);
    expect(await balanceOf(solo, u)).toBe(500);
    expect(await expireVouchers(solo, later(5))).toBe(0); // not due yet
    expect(await expireVouchers(solo, later(11))).toBe(1);
    expect(await balanceOf(solo, u)).toBe(500 + 1425); // 15.00 minus 0.75 fee
    expect(await expireVouchers(solo, later(30))).toBe(0); // no second refund
    expect(await balanceOf(solo, u)).toBe(1925);
    expect(await auditLedger(solo)).toEqual([]);
  });

  it('keeps the books consistent through all of the above', async () => {
    expect(await auditLedger(db)).toEqual([]);
  });
});
