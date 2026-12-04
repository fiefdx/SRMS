/**
 * MySQL connection pool (mysql2/promise).
 *
 * - One pool per connection string, created lazily, reused by every request.
 * - `dateStrings: true` so DATE/TIME/TIMESTAMP come back as plain strings: a reservation made for
 *   19:00 must serialise as "19:00:00" regardless of the machine's timezone.
 * - Tests use a separate schema (MYSQL_TEST_URI) so they can be reset without touching dev data.
 * - `withTransaction` exists for the reservation availability check, which must lock the slot it is
 *   about to insert.
 */
import mysql from 'mysql2/promise';
import config from '../config/env.js';

const pools = new Map();

export function parseUri(uri) {
  const url = new URL(uri);
  return {
    host: url.hostname || '127.0.0.1',
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username || 'root'),
    password: decodeURIComponent(url.password || ''),
    database: url.pathname.replace(/^\//, '') || undefined,
  };
}

export function defaultUri() {
  return config.isTest ? config.db.testUri : config.db.uri;
}

export function getPool(uri = defaultUri()) {
  if (!pools.has(uri)) {
    pools.set(
      uri,
      mysql.createPool({
        ...parseUri(uri),
        waitForConnections: true,
        connectionLimit: config.db.poolSize,
        connectTimeout: config.db.connectTimeoutMs,
        dateStrings: true,
        charset: 'utf8mb4_unicode_ci',
      }),
    );
  }
  return pools.get(uri);
}

/** SELECT-style helper: returns the rows. */
export async function query(sql, params = [], uri) {
  const [rows] = await getPool(uri).query(sql, params);
  return rows;
}

/** SELECT one row, or null. */
export async function queryOne(sql, params = [], uri) {
  const rows = await query(sql, params, uri);
  return rows[0] ?? null;
}

/** INSERT / UPDATE / DELETE helper: returns { insertId, affectedRows, … }. */
export async function execute(sql, params = [], uri) {
  const [result] = await getPool(uri).execute(sql, params);
  return result;
}

/**
 * Run `work(conn)` inside a transaction; commit on success, roll back on any throw.
 * The callback receives the pinned connection, so it can use `conn.query(... FOR UPDATE)`.
 *
 * A deadlock is restarted rather than reported. Two people booking the same table in the same second both
 * ask MySQL "is anything booked here?", both find nothing (so both take a gap lock on the same hole), and
 * both then try to insert - MySQL kills one of them with ER_LOCK_DEADLOCK and says "try restarting
 * transaction". That is the correct advice, and it is also what makes the answer right for the customer:
 * by the time the loser runs again the winner has committed, so the conflict check returns a plain 409
 * "that table is already booked" instead of a 500 that tells nobody anything. The retry is only for lock
 * collisions; every other error still propagates untouched, and the work callback is re-run from the top
 * (a fresh BEGIN, not a continuation), so nothing half-applied survives into the second attempt.
 */
const RESTARTABLE_LOCK_ERRORS = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT']);
const TRANSACTION_ATTEMPTS = 3;

export async function withTransaction(work, uri) {
  for (let attempt = 1; ; attempt += 1) {
    const connection = await getPool(uri).getConnection();
    try {
      await connection.beginTransaction();
      const result = await work(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback().catch(() => {});
      if (!RESTARTABLE_LOCK_ERRORS.has(error?.code) || attempt >= TRANSACTION_ATTEMPTS) throw error;
      // A short backoff, otherwise the two sessions deadlock again on the next attempt.
      await new Promise((resolve) => setTimeout(resolve, 20 * attempt));
      console.warn(`restarting transaction after ${error.code} (attempt ${attempt}/${TRANSACTION_ATTEMPTS})`);
    } finally {
      connection.release();
    }
  }
}

/**
 * Availability probe. It opens its own short-lived connection rather than using the pool, because a
 * health probe (or a one-off script) must not leave an idle pool holding sockets open.
 */
export async function ping(uri) {
  const { host, port, user, password, database } = parseUri(uri ?? defaultUri());
  const connection = await mysql.createConnection({
    host,
    port,
    user,
    password,
    database,
    connectTimeout: config.db.connectTimeoutMs,
  });
  try {
    const [rows] = await connection.query('SELECT 1 AS ok');
    return rows[0]?.ok === 1;
  } finally {
    await connection.end();
  }
}

export async function closePools() {
  const all = [...pools.values()];
  pools.clear();
  await Promise.all(all.map((pool) => pool.end()));
}
