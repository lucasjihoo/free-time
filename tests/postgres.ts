import {PGlite} from '@electric-sql/pglite';
export const pg = new PGlite();
let queue = Promise.resolve();
async function lock() {
  const previous=queue;
  let release!:()=>void;
  queue=new Promise<void>(resolve=>{release=resolve;});
  await previous;
  return release;
}
async function query(sql:string,values:unknown[]=[]){
  const result=await pg.query<Record<string,unknown>>(sql,values);
  const rows=result.rows.map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,typeof value==='bigint'?Number(value):value])));
  return {rows,rowCount:result.affectedRows||rows.length};
}
// Real embedded PostgreSQL SQL semantics, with a pg-compatible connection API.
export const testPool={
  async query(sql:string,values:unknown[]=[]){const release=await lock();try{return await query(sql,values);}finally{release();}},
  async connect(){const release=await lock();return {query,release};},
};
