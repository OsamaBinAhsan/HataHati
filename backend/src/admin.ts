// Operator command line. Usage: DATABASE_URL=... npm run admin -- <command> [args]
import { pgDb } from './db-pg.js';
import { migrate } from './migrate.js';
import * as ops from './ops.js';

const [cmd, ...a] = process.argv.slice(2);
const actor = process.env.ADMIN_NAME ?? process.env.USER ?? 'operator';
const HELP = `Commands:
  merchant:create "<name>" "<address>" <staff phone> [commission %]
  merchant:add-staff <merchant id> <staff phone>
  offer:create <merchant id> "<title>" <cost in Kamai> [value in BDT]
  offer:on <offer id>        offer:off <offer id>
  user:suspend <phone> "<reason>"     user:unsuspend <phone>
  kamai:reverse <phone> <amount> "<reason>"
  fraud:report [days]
  stats`;

if (!cmd || cmd === 'help') {
  console.log(HELP);
  process.exit(0);
}
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const db = pgDb(process.env.DATABASE_URL);
try {
  await migrate(db);
  const need = (i: number, what: string) => {
    if (!a[i]) throw new Error(`missing ${what}\n${HELP}`);
    return a[i];
  };
  switch (cmd) {
    case 'merchant:create':
      console.log(await ops.createMerchant(db, actor, { name: need(0, 'name'), address: need(1, 'address'), staffPhone: need(2, 'staff phone'), commissionPct: a[3] ? Number(a[3]) : undefined }));
      break;
    case 'merchant:add-staff':
      await ops.addStaff(db, actor, need(0, 'merchant id'), need(1, 'phone'));
      console.log('ok');
      break;
    case 'offer:create':
      console.log(await ops.createOffer(db, actor, { merchantId: need(0, 'merchant id'), title: need(1, 'title'), costKamai: Number(need(2, 'cost')), refValueBdt: a[3] ? Number(a[3]) : undefined }));
      break;
    case 'offer:on':
    case 'offer:off':
      await ops.setOfferActive(db, actor, need(0, 'offer id'), cmd === 'offer:on');
      console.log('ok');
      break;
    case 'user:suspend':
      await ops.setSuspended(db, actor, need(0, 'phone'), true, need(1, 'reason'));
      console.log('suspended');
      break;
    case 'user:unsuspend':
      await ops.setSuspended(db, actor, need(0, 'phone'), false);
      console.log('unsuspended');
      break;
    case 'kamai:reverse':
      console.log(await ops.reverseKamai(db, actor, need(0, 'phone'), Number(need(1, 'amount')), need(2, 'reason')));
      break;
    case 'fraud:report': {
      const rows = await ops.fraudReport(db, a[0] ? Number(a[0]) : 7);
      console.table(rows);
      if (rows.length === 0) console.log('nothing to review');
      break;
    }
    case 'stats':
      console.table(await ops.stats(db));
      break;
    default:
      console.log(HELP);
      process.exitCode = 1;
  }
} finally {
  await db.close();
}
