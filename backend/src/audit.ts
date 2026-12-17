// Run daily: confirms the books balance. Exit code 1 means a problem was found.
import { pgDb } from './db-pg.js';
import { auditLedger } from './ledger.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const db = pgDb(url);
const problems = await auditLedger(db);
if (problems.length) {
  console.error('LEDGER PROBLEMS:\n' + problems.join('\n'));
  process.exitCode = 1;
} else {
  const liab = await db.query<{ kamai: string; bdt: string }>(
    `SELECT COALESCE(SUM(balance), 0)::text AS kamai, '' AS bdt FROM accounts WHERE kind = 'USER_WALLET'`,
  );
  console.log(`ledger ok; Kamai held in user wallets: ${liab.rows[0].kamai}`);
}
await db.close();
