// Shared helpers for database tests. Not matched by `test/*.test.js`.
// Refuses to run on any database but `grimoire_test`; each test file uses its own schema
// so files that run at the same time never touch each other's tables.
// Connection settings come from DB_HOST / POSTGRES_USER / POSTGRES_PASSWORD / DB_PORT.
export const REQUIRED_DB = 'grimoire_test';

// Throws on a wrong database name (so a misconfigured run fails loudly at import time).
export function checkTestDatabase() {
  const name = process.env.TEST_DATABASE;
  if (name !== undefined && name !== REQUIRED_DB) {
    throw new Error(`Refusing to run: TEST_DATABASE must be "${REQUIRED_DB}", got "${name}".`);
  }
}

// Value for `describe(..., { skip })`: a reason string, or false when the DB test should run.
export function skipReason() {
  checkTestDatabase();
  return process.env.TEST_DATABASE ? false : 'TEST_DATABASE not set';
}

const conn = () => ({
  user: process.env.POSTGRES_USER,
  host: process.env.DB_HOST,
  password: process.env.POSTGRES_PASSWORD,
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.TEST_DATABASE,
});

// Drops and recreates `schema`, and returns a pool whose every connection uses it.
export async function openTestPool({ schema }) {
  checkTestDatabase();
  if (process.env.TEST_DATABASE !== REQUIRED_DB) throw new Error('TEST_DATABASE is not set.');
  if (typeof schema !== 'string' || !/^[a-z_]+$/.test(schema) || schema === 'public') {
    throw new Error(`Bad test schema name: ${schema}`);
  }
  const { default: pg } = await import('pg');   // lazy: a skipped run needs no node_modules
  const setup = new pg.Client(conn());
  await setup.connect();
  try {
    const cur = (await setup.query('SELECT current_database() AS d')).rows[0].d;
    if (cur !== REQUIRED_DB) throw new Error(`Connected to the wrong database: ${cur}`);
    await setup.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await setup.query(`CREATE SCHEMA ${schema}`);
  } finally {
    await setup.end();
  }
  const pool = new pg.Pool(conn());
  pool.on('connect', (c) => { c.query(`SET search_path TO ${schema}`); });
  return pool;
}

// Runs fn(client) in a transaction on its own pooled client.
export async function withTx(pool, fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
