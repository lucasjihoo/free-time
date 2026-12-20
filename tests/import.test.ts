import {it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {importLegacy} from '../lib/server/legacy-import.mjs';

it('rolls back invalid imports, preserves existing IDs/ownership/hashes and prevents overwriting a populated target',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
  await pg.exec(readFileSync(new URL('../supabase/migrations/20261220000100_free_time.sql',import.meta.url),'utf8'));
  const hash='$2b$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW';
  const source={format:'free-time-export-v1',tables:{
   profiles:[{uid:'existing-owner',handle:'jihoo_kwon',nickname:'방장',color:'#2465c4',avatar_key:'avatars/original'},{uid:'existing-member',handle:'friend',nickname:'친구',color:'#2465c4',avatar_key:''}],
   credentials:[{uid:'existing-owner',password_hash:hash,created_at:100}],
   rooms:[{id:'moa-original',name:'우리의 작은 공간',description:'',owner:'existing-owner',join_mode:'approval',created_at:100}],
   room_members:[{room_id:'moa-original',uid:'existing-owner',status:'member',joined_at:100},{room_id:'moa-original',uid:'existing-member',status:'pending',joined_at:100}],
   events:[{id:'old-event',owner:'existing-owner',title:'기존 일정',date:'2027-01-01',time:'',note:'',room_id:'moa-original'}],
   letters:[{id:'old-letter',sender:'existing-owner',recipient:'existing-member',title:'기존 편지',body:'내용',status:'pending',created:'2026-12-20T00:00:00.000Z',event_title:'',event_date:'',event_time:'',room_id:'moa-original'}],
   chat_messages:[{seq:123,sender:'existing-owner',recipient:'existing-member',body:'기존 대화',created_at:100,read_at:0,client_id:'old-client'}],
  }};
  const broken=structuredClone(source);broken.tables.events[0].owner='nonexistent';
  await expect(importLegacy(pg,broken)).rejects.toThrow();
  expect((await pg.query('SELECT * FROM free_time.profiles')).rows).toHaveLength(0);
  const counts=await importLegacy(pg,source);expect(counts.profiles).toBe(2);
  expect((await pg.query<{owner:string}>('SELECT owner FROM free_time.rooms')).rows[0].owner).toBe('existing-owner');
  expect((await pg.query<{password_hash:string}>('SELECT password_hash FROM free_time.credentials')).rows[0].password_hash).toBe(hash);
  expect((await pg.query('SELECT * FROM free_time.sessions')).rows).toHaveLength(0);
  const next=await pg.query<{seq:number}>("INSERT INTO free_time.chat_messages(sender,recipient,body,created_at,client_id) VALUES ('existing-owner','existing-member','new',200,'new-client') RETURNING seq");
  expect(Number(next.rows[0].seq)).toBe(124);
  await expect(importLegacy(pg,source)).rejects.toThrow('Target must be empty');
  expect((await pg.query('SELECT * FROM free_time.events')).rows).toHaveLength(1);
 }finally{await pg.close();}
});
