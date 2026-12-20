import {readFile} from 'node:fs/promises';
import {Pool} from 'pg';
import {connectionOptions} from '../lib/server/connection.mjs';

const pool=new Pool(connectionOptions(process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL));
const client=await pool.connect();
try {
  const history=await client.query("SELECT to_regclass('free_time.schema_migrations') AS table_name");
  if (history.rows[0].table_name) {
    const applied=await client.query("SELECT 1 FROM free_time.schema_migrations WHERE version=$1",['0001_free_time']);
    if (!applied.rowCount) throw new Error('Unrecognized schema version');
    console.log('Application schema already applied.');
  } else {
    await client.query(await readFile(new URL('../supabase/migrations/20261220000100_free_time.sql',import.meta.url),'utf8'));
    console.log('Applied 0001_free_time.');
  }
  await client.query(await readFile(new URL('../supabase/migrations/20261220000200_avatars.sql',import.meta.url),'utf8'));
  console.log('Private avatars bucket configured.');
  const authMigration=await client.query("SELECT 1 FROM free_time.schema_migrations WHERE version=$1",['0003_supabase_auth']);
  if(!authMigration.rowCount){
    await client.query('BEGIN');
    await client.query(await readFile(new URL('../supabase/migrations/20261220000300_supabase_auth.sql',import.meta.url),'utf8'));
    await client.query('COMMIT');
    console.log('Supabase Auth identity mapping configured.');
  }
  const approvalMigration=await client.query("SELECT 1 FROM free_time.schema_migrations WHERE version=$1",['0004_member_approval']);
  if(!approvalMigration.rowCount){
    await client.query('BEGIN');
    await client.query(await readFile(new URL('../supabase/migrations/20261220000400_member_approval.sql',import.meta.url),'utf8'));
    await client.query('COMMIT');
    console.log('Membership approval and administrator management configured.');
  }
  const noEmailMigration=await client.query("SELECT 1 FROM free_time.schema_migrations WHERE version=$1",['0005_no_email_confirmation']);
  if(!noEmailMigration.rowCount){
    await client.query('BEGIN');
    await client.query(await readFile(new URL('../supabase/migrations/20261220000500_no_email_confirmation.sql',import.meta.url),'utf8'));
    await client.query('COMMIT');
    console.log('Approval-only registration configured. Disable email confirmations in Auth configuration separately.');
  }
  const freshMigration=await client.query("SELECT 1 FROM free_time.schema_migrations WHERE version=$1",['0006_fresh_registration_after_unban']);
  if(!freshMigration.rowCount){
    await client.query('BEGIN');
    await client.query(await readFile(new URL('../supabase/migrations/20261220000600_fresh_registration_after_unban.sql',import.meta.url),'utf8'));
    await client.query('COMMIT');
    console.log('Fresh registration after unban configured.');
  }
  const withdrawalMigration=await client.query("SELECT 1 FROM free_time.schema_migrations WHERE version=$1",['0007_self_withdrawal']);
  if(!withdrawalMigration.rowCount){
    await client.query('BEGIN');
    await client.query(await readFile(new URL('../supabase/migrations/20261220000700_self_withdrawal.sql',import.meta.url),'utf8'));
    await client.query('COMMIT');
    console.log('Self-service account withdrawal configured.');
  }
} catch(error) {
  await client.query('ROLLBACK').catch(()=>{});
  console.error('Migration failed. Check project connection and SQL Editor. Error code:',error.code || 'configuration');
  process.exitCode=1;
} finally {client.release();await pool.end();}
