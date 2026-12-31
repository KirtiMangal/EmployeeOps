import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzleNodePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite, type PgliteDatabase } from 'drizzle-orm/pglite';
import pg from 'pg';
import * as schema from './schema.js';
import {
  M0_SCHEMA_SQL,
  M1_LEAVE_SCHEMA_SQL,
  M2_ATTENDANCE_SCHEMA_SQL,
  M3_USER_ACCESS_SCHEMA_SQL,
  M4_FEATURE_SCHEMA_SQL,
} from './migrate.js';

export type AppDb = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema>;

export interface DatabaseHandle {
  db: AppDb;
  ping: () => Promise<void>;
  close: () => Promise<void>;
}

export async function createDatabase(databaseUrl: string): Promise<DatabaseHandle> {
  if (databaseUrl.startsWith('pglite://')) {
    const target = databaseUrl.slice('pglite://'.length);
    let pglite: PGlite;
    if (target === 'memory' || target === '') {
      pglite = new PGlite();
    } else {
      const resolved = path.resolve(target);
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      pglite = new PGlite(resolved);
    }
    await pglite.exec(M0_SCHEMA_SQL);
    await pglite.exec(M1_LEAVE_SCHEMA_SQL);
    await pglite.exec(M2_ATTENDANCE_SCHEMA_SQL);
    await pglite.exec(M3_USER_ACCESS_SCHEMA_SQL);
    await pglite.exec(M4_FEATURE_SCHEMA_SQL);
    const db = drizzlePglite(pglite, { schema });
    return {
      db,
      ping: async () => {
        await pglite.query('SELECT 1');
      },
      close: async () => {
        await pglite.close();
      },
    };
  }

  const pool = new pg.Pool({ connectionString: databaseUrl });
  await pool.query(M0_SCHEMA_SQL);
  await pool.query(M1_LEAVE_SCHEMA_SQL);
  await pool.query(M2_ATTENDANCE_SCHEMA_SQL);
  await pool.query(M3_USER_ACCESS_SCHEMA_SQL);
  await pool.query(M4_FEATURE_SCHEMA_SQL);
  const db = drizzleNodePg(pool, { schema });
  return {
    db,
    ping: async () => {
      await pool.query('SELECT 1');
    },
    close: async () => {
      await pool.end();
    },
  };
}
