import {Pool, types} from 'pg';

// IDs and millisecond timestamps remain JSON numbers, just as in the old API.
types.setTypeParser(20, value => {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new Error('Database integer is outside the safe JSON range');
  return result;
});

export function connectionOptions(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error('DATABASE_URL is required. See .env.example.');
  const url = new URL(connectionString);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  // Do not let URI sslmode parameters override certificate verification.
  for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert']) url.searchParams.delete(key);
  return {
    connectionString: url.toString(),
    ssl: local ? false : {
      rejectUnauthorized: true,
      ...(process.env.DATABASE_CA_CERT ? {ca: process.env.DATABASE_CA_CERT.replaceAll('\\n', '\n')} : {}),
    },
    max: 3,
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 10000,
    statement_timeout: 15000,
    allowExitOnIdle: true,
  };
}

/** @returns {Pool} */
export function getPool() {
  // Keep one small pool per warm Vercel instance. Queries are unnamed, compatible
  // with Supabase's transaction pooler; no session state/search_path is assumed.
  if (!globalThis.__freeTimePool) {
    const pool = new Pool(connectionOptions());
    pool.on('error', () => console.error('Database connection error'));
    globalThis.__freeTimePool = pool;
  }
  return globalThis.__freeTimePool;
}
