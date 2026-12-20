import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
const base='http://127.0.0.1:3000',password=randomBytes(20).toString('hex'),stamp=Date.now();
async function req(path,cookie,body){const r=await fetch(base+path,{method:body?'POST':'GET',headers:{...(cookie?{cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
const members=[];for(const name of ['a','b','c']){const r=await req('/api/auth',null,{action:'register',handle:name+stamp,password,confirmPassword:password,nickname:name,color:'#8060ce'});assert.equal(r.status,200);members.push({cookie:r.cookie,uid:(await req('/api/data',r.cookie)).data.uid});}
const [a,b,c]=members,chat=(u,body)=>req('/api/chat',u.cookie,body),history=(u,peer,extra='')=>req('/api/chat?peer='+encodeURIComponent(peer)+extra,u.cookie);
assert.equal((await req('/api/chat',null)).status,401);
assert.equal((await history(a,a.uid)).status,404);
assert.equal((await chat(a,{action:'send',peer:b.uid,body:' ',clientId:randomUUID()})).status,400);
const clientId=randomUUID(),payload={action:'send',peer:b.uid,body:'Only A and B can read this',clientId};
const sent=await Promise.all([1,2,3].map(()=>chat(a,payload)));assert.ok(sent.every(r=>r.status===200));assert.equal(new Set(sent.map(r=>r.data.message.seq)).size,1);
const first=sent[0].data.message.seq;
assert.equal((await history(b,a.uid)).data.messages.length,1);
assert.equal((await history(c,b.uid)).data.messages.length,0);assert.equal((await chat(c)).data.conversations.length,0);
assert.equal((await chat(a,{...payload,body:'Different'})).status,409);
assert.equal((await chat(b)).data.conversations[0].unread,1);
await chat(c,{action:'read',peer:a.uid,through:first});assert.equal((await chat(b)).data.conversations[0].unread,1);
await chat(b,{action:'read',peer:a.uid,through:first});assert.equal((await chat(b)).data.conversations[0].unread,0);assert.equal((await history(a,b.uid)).data.peerReadThrough,first);
for(let i=0;i<52;i++)assert.equal((await chat(a,{action:'send',peer:b.uid,body:'Message '+i,clientId:randomUUID()})).status,200);
const page=(await history(b,a.uid)).data;assert.equal(page.messages.length,50);assert.equal(page.hasMore,true);assert.ok(page.messages.every((m,i)=>i===0||m.seq>page.messages[i-1].seq));
const earlier=(await history(b,a.uid,'&before='+page.messages[0].seq)).data;assert.equal(earlier.messages.length,3);assert.equal(earlier.hasMore,false);
const after=(await history(b,a.uid,'&after='+first)).data;assert.equal(after.messages.length,50);assert.equal(after.hasMore,true);
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=','base64');
async function upload(member,bytes,type='image/png'){const form=new FormData();form.append('photo',new Blob([bytes],{type}),'avatar.png');form.append('uid',b.uid);const r=await fetch(base+'/api/avatar',{method:'POST',headers:{cookie:member.cookie},body:form});return {status:r.status,data:await r.json()};}
assert.equal((await upload(a,Buffer.from('<svg><script>alert(1)</script></svg>'),'image/svg+xml')).status,400);
assert.equal((await upload(a,Buffer.from('not an image'))).status,400);
assert.equal((await upload(a,png)).status,200);
const profiles=(await req('/api/data',a.cookie)).data.users;const key1=profiles.find(u=>u.uid===a.uid).avatar_key;assert.ok(key1);assert.equal(profiles.find(u=>u.uid===b.uid).avatar_key,'');
let image=await fetch(base+'/api/avatar?user='+encodeURIComponent(a.uid),{headers:{cookie:b.cookie}});assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/png');assert.equal(image.headers.get('x-content-type-options'),'nosniff');assert.deepEqual(Buffer.from(await image.arrayBuffer()),png);
assert.equal((await fetch(base+'/api/avatar?user='+encodeURIComponent(a.uid))).status,401);
assert.equal((await upload(a,png)).status,200);assert.notEqual((await req('/api/data',a.cookie)).data.users.find(u=>u.uid===a.uid).avatar_key,key1);
assert.equal((await req('/api/avatar',a.cookie,{action:'remove',uid:b.uid})).status,200);
assert.equal((await fetch(base+'/api/avatar?user='+encodeURIComponent(a.uid),{headers:{cookie:b.cookie}})).status,404);
assert.equal((await upload(a,Buffer.alloc(2*1024*1024+70000))).status,413);
console.log('PASS: private direct messages, unread/read authorization, idempotent concurrent sends, ordered pagination, Supabase photo upload/read/replace/remove, owner-only changes, file format and size checks.');
