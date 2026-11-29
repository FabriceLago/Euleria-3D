import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const parsedPort = process.env.SQL_PORT ? Number(process.env.SQL_PORT) : undefined;
    const useSsl = process.env.SQL_SSL === 'true';

    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      port: Number.isFinite(parsedPort) ? parsedPort : undefined,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      ssl: useSsl
        ? { rejectUnauthorized: process.env.SQL_SSL_REJECT_UNAUTHORIZED !== 'false' }
        : undefined,
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });

/** Surveillance : la base répond-elle ? (aucune donnée lue) */
export async function pingDb(): Promise<void> {
  await pool.query('select 1');
}
