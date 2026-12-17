// In-process Postgres for tests. Not used in production.
import { PGlite } from '@electric-sql/pglite';
import type { Db, Queryable } from './db.js';

export async function pgliteDb(): Promise<Db> {
  const db = new PGlite();
  await db.waitReady;
  const wrap = (c: { query: (s: string, p?: any[]) => Promise<any>; exec: (s: string) => Promise<any> }): Queryable => ({
    async query(sql, params) {
      const r = await c.query(sql, params as any[]);
      return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
    },
    async exec(sql) {
      await c.exec(sql);
    },
  });
  return {
    ...wrap(db),
    tx: (fn) => db.transaction((t) => fn(wrap(t))),
    close: () => db.close(),
  };
}
