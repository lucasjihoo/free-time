import {expect,it} from 'vitest';
import {connectionOptions} from '../lib/server/connection.mjs';
import {connectionError} from '../lib/server/connection-error';
it('rejects missing, placeholder and non-Postgres connection URLs without exposing them',()=>{
 for(const url of ['', 'postgresql://postgres.PROJECT_REF:PASSWORD@POOLER_HOST:6543/postgres','https://example.com','DATABASE_URL=postgresql://private:secret@db.example/postgres']){
  try{connectionOptions(url);throw Error('Unexpected success');}catch(error){expect(connectionError(error).code).toMatch(/^DATABASE_URL_(MISSING|INVALID)$/);expect(JSON.stringify(connectionError(error))).not.toContain('private:secret');}
 }
});
it('keeps TLS verification on and allows valid pooler URLs',()=>{
 const options=connectionOptions('postgresql://postgres.test:encoded%40password@pooler.example:6543/postgres?sslmode=require');
 expect(options.ssl).toMatchObject({rejectUnauthorized:true});expect(options.connectionString).not.toContain('sslmode');
});
it('adds the official CA only for Supabase hosts and retains hostname verification',()=>{
 const options=connectionOptions('postgresql://postgres.test:password@aws-0-ap-northeast-2.pooler.supabase.com:6543/postgres');
 expect(options.ssl).toMatchObject({rejectUnauthorized:true});
 expect(typeof options.ssl==='object'?options.ssl.ca:undefined).toEqual(expect.arrayContaining([expect.stringContaining('BEGIN CERTIFICATE')]));
 const other=connectionOptions('postgresql://user:password@pooler.supabase.com.attacker.example:6543/postgres');
 expect(typeof other.ssl==='object'?other.ssl.ca:undefined).toBeUndefined();
});
it('exposes only known codes and static messages, not raw database details',()=>{
 expect(connectionError({code:'28P01',message:'password=secret'}).code).toBe('28P01');
 expect(JSON.stringify(connectionError({code:'28P01',message:'password=secret'}))).not.toContain('secret');
 expect(connectionError({code:'secret_unknown_code',message:'private SQL'}).code).toBe('SERVER_CONNECTION_ERROR');
});
