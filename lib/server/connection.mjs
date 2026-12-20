import {Pool, types} from 'pg';
import {rootCertificates} from 'node:tls';
import {supabaseRootCA} from './supabase-ca.mjs';

// IDs and millisecond timestamps remain JSON numbers, just as in the old API.
types.setTypeParser(20, value => {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new Error('Database integer is outside the safe JSON range');
  return result;
});

export function connectionOptions(connectionString = process.env.DATABASE_URL) {
  if (!connectionString?.trim()) throw Object.assign(new Error('Database URL missing'),{code:'DATABASE_URL_MISSING'});
  let url;
  try{
    url=new URL(connectionString.trim());
    if(!['postgres:','postgresql:'].includes(url.protocol)||!url.hostname||/PROJECT_REF|POOLER_HOST|PASSWORD/.test(connectionString))throw Error();
  }catch{throw Object.assign(new Error('Database URL invalid'),{code:'DATABASE_URL_INVALID'});}
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const supabaseHost=url.hostname.endsWith('.pooler.supabase.com')||/^db\.[a-z0-9]+\.supabase\.co$/.test(url.hostname);
  const ca=process.env.DATABASE_CA_CERT?.replaceAll('\\n','\n')||(supabaseHost?[...rootCertificates,supabaseRootCA]:undefined);
  // Do not let URI sslmode parameters override certificate verification.
  for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert']) url.searchParams.delete(key);
  return {
    connectionString: url.toString(),
    ssl: local ? false : {
      rejectUnauthorized: true,
      ...(ca ? {ca} : {}),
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
