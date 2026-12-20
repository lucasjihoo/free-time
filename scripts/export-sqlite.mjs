import {DatabaseSync} from 'node:sqlite';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {legacyColumns} from '../lib/server/legacy-import.mjs';

// Run only on an explicitly obtained SQLite backup of the old site's database.
// The old project's .wrangler database contains local TEST data, not live data.
const [source,target]=process.argv.slice(2);
if (!source || !target) {
  console.error('Usage: node scripts/export-sqlite.mjs PRIVATE_BACKUP.sqlite PRIVATE_EXPORT.json');
  process.exit(1);
}
if(resolve(source)===resolve(target))throw new Error('Source and destination must differ');
const db=new DatabaseSync(source,{readOnly:true});
try {
  const tables=Object.fromEntries(Object.entries(legacyColumns).map(([table,columns])=>[table,db.prepare('SELECT '+columns.join(',')+' FROM '+table).all()]));
  await writeFile(target,JSON.stringify({format:'free-time-export-v1',tables}),{flag:'wx',mode:0o600});
  console.log('Export created. Keep this file private: it contains personal data and password hashes.');
}finally{db.close();}
