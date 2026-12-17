import type { Queryable } from './db.js';
import { AppError } from './db.js';
import { fromCents, toCents } from './money.js';

export class InsufficientFunds extends AppError {
  constructor() {
    super(402, 'INSUFFICIENT_KAMAI', 'Not enough Kamai');
  }
}

export interface Entry {
  accountId: string;
  amountCents: number; // positive credits the account, negative debits it
}

export interface PostInput {
  type: string;
  idempotencyKey: string;
  entries: Entry[];
  ref?: Record<string, unknown>;
}

/**
 * Posts one balanced transaction. Must run inside a db.tx() block.
 * Replaying the same idempotencyKey is a no-op and returns duplicate: true.
 */
export async function post(q: Queryable, input: PostInput): Promise<{ txnId: string; duplicate: boolean }> {
  const { entries } = input;
  if (entries.length < 2) throw new Error('ledger: a transaction needs at least two entries');
  for (const e of entries) {
    if (!Number.isInteger(e.amountCents) || e.amountCents === 0) throw new Error('ledger: bad entry amount');
  }
  if (entries.reduce((s, e) => s + e.amountCents, 0) !== 0) throw new Error('ledger: entries must sum to zero');

  const ins = await q.query<{ txn_id: string }>(
    `INSERT INTO transactions(type, idempotency_key, ref) VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (idempotency_key) DO NOTHING RETURNING txn_id`,
    [input.type, input.idempotencyKey, JSON.stringify(input.ref ?? {})],
  );
  if (ins.rows.length === 0) {
    const ex = await q.query<{ txn_id: string }>('SELECT txn_id FROM transactions WHERE idempotency_key = $1', [
      input.idempotencyKey,
    ]);
    return { txnId: ex.rows[0].txn_id, duplicate: true };
  }
  const txnId = ins.rows[0].txn_id;

  // Merge entries per account and lock accounts in a stable order to avoid deadlocks.
  const net = new Map<string, number>();
  for (const e of entries) net.set(e.accountId, (net.get(e.accountId) ?? 0) + e.amountCents);
  for (const accountId of [...net.keys()].sort()) {
    const delta = net.get(accountId)!;
    if (delta === 0) continue;
    const acc = await q.query<{ balance: string; kind: string }>(
      'SELECT balance, kind FROM accounts WHERE account_id = $1 FOR UPDATE',
      [accountId],
    );
    if (acc.rows.length === 0) throw new Error(`ledger: unknown account ${accountId}`);
    const next = toCents(acc.rows[0].balance) + delta;
    if (acc.rows[0].kind === 'USER_WALLET' && next < 0) throw new InsufficientFunds();
    await q.query('UPDATE accounts SET balance = $1 WHERE account_id = $2', [fromCents(next), accountId]);
    await q.query('INSERT INTO ledger_entries(txn_id, account_id, amount) VALUES ($1, $2, $3)', [
      txnId,
      accountId,
      fromCents(delta),
    ]);
  }
  return { txnId, duplicate: false };
}

export async function systemAccount(q: Queryable, kind: 'MINT' | 'ESCROW' | 'PLATFORM_FEE'): Promise<string> {
  const r = await q.query<{ account_id: string }>(
    'SELECT account_id FROM accounts WHERE kind = $1 AND owner_id IS NULL',
    [kind],
  );
  return r.rows[0].account_id;
}

export async function ownedAccount(
  q: Queryable,
  kind: 'USER_WALLET' | 'MERCHANT_REDEEMED',
  ownerId: string,
): Promise<string> {
  const r = await q.query<{ account_id: string }>('SELECT account_id FROM accounts WHERE kind = $1 AND owner_id = $2', [
    kind,
    ownerId,
  ]);
  if (r.rows.length === 0) throw new AppError(404, 'ACCOUNT_NOT_FOUND');
  return r.rows[0].account_id;
}

export async function createOwnedAccount(
  q: Queryable,
  kind: 'USER_WALLET' | 'MERCHANT_REDEEMED',
  ownerId: string,
): Promise<string> {
  const r = await q.query<{ account_id: string }>(
    `INSERT INTO accounts(kind, owner_id) VALUES ($1, $2)
     ON CONFLICT (kind, owner_id) WHERE owner_id IS NOT NULL DO UPDATE SET kind = EXCLUDED.kind
     RETURNING account_id`,
    [kind, ownerId],
  );
  return r.rows[0].account_id;
}

export async function balanceCents(q: Queryable, accountId: string): Promise<number> {
  const r = await q.query<{ balance: string }>('SELECT balance FROM accounts WHERE account_id = $1', [accountId]);
  return toCents(r.rows[0].balance);
}

/** Audit: returns a list of problems; an empty list means the books are consistent. */
export async function auditLedger(q: Queryable): Promise<string[]> {
  const problems: string[] = [];
  const unbalanced = await q.query<{ txn_id: string; total: string }>(
    'SELECT txn_id, SUM(amount)::text AS total FROM ledger_entries GROUP BY txn_id HAVING SUM(amount) <> 0',
  );
  for (const r of unbalanced.rows) problems.push(`transaction ${r.txn_id} sums to ${r.total}`);
  const drift = await q.query<{ account_id: string; balance: string; total: string }>(
    `SELECT a.account_id, a.balance::text AS balance, COALESCE(SUM(e.amount), 0)::text AS total
       FROM accounts a LEFT JOIN ledger_entries e USING (account_id)
      GROUP BY a.account_id, a.balance HAVING a.balance <> COALESCE(SUM(e.amount), 0)`,
  );
  for (const r of drift.rows) problems.push(`account ${r.account_id} balance ${r.balance} != entries ${r.total}`);
  const all = await q.query<{ total: string }>('SELECT COALESCE(SUM(balance), 0)::text AS total FROM accounts');
  if (toCents(all.rows[0].total) !== 0) problems.push(`all balances sum to ${all.rows[0].total}, expected 0`);
  return problems;
}
