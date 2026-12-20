import {readFile} from 'node:fs/promises';
import {Pool} from 'pg';
import {connectionOptions} from '../lib/server/connection.mjs';
import {importLegacy} from '../lib/server/legacy-import.mjs';

const file=process.argv[2];
if (!file || process.argv[3]!=='--confirm-empty-target') {
  console.error('Usage: npm run db:import -- PATH_TO_PRIVATE_EXPORT.json --confirm-empty-target');
  process.exit(1);
}
const pool=new Pool(connectionOptions(process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL));
const client=await pool.connect();
try {
  const source=JSON.parse(await readFile(file,'utf8'));
  const counts=await importLegacy(client,source);
  console.log('Import committed. Row counts:',counts);
  console.log('Sessions were not imported. Users must sign in again. Copy avatar objects separately with their existing keys.');
} catch(error) {
  // Never echo imported rows, password hashes, or connection credentials.
  console.error('Import failed; transaction rolled back. Check the export format, empty target and foreign keys. Error code:',error.code || 'validation');
  process.exitCode=1;
} finally {client.release();await pool.end();}
