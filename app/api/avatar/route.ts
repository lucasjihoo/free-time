import {withAuthCookies} from '../../../lib/server/supabase-auth';
export const runtime = 'nodejs';
import {avatarStorage} from '../../../lib/server/storage';
import {database,sessionUser,sameOrigin,limit} from '../../auth-server';
export const dynamic='force-dynamic';

const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
async function GETImpl(req:Request){
 if(!await sessionUser(req))return reply({error:'로그인이 필요합니다.'},401);
 const uid=new URL(req.url).searchParams.get('user');if(!uid)return new Response(null,{status:404});
 const profile=await database().prepare('SELECT avatar_key FROM profiles WHERE uid=?').bind(uid).first<{avatar_key:string}>();
 if(!profile?.avatar_key)return new Response(null,{status:404});
 const {data:object,error}=await avatarStorage().download(profile.avatar_key);if(error||!object)return new Response(null,{status:404});
 return new Response(object,{headers:{'Content-Type':object.type||'image/jpeg','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
}
async function POSTImpl(req:Request){
 if(!sameOrigin(req))return reply({error:'허용되지 않은 요청입니다.'},403);
 const uid=await sessionUser(req);if(!uid)return reply({error:'로그인이 필요합니다.'},401);
 const old=await database().prepare('SELECT avatar_key FROM profiles WHERE uid=?').bind(uid).first<{avatar_key:string}>();if(!old)return reply({error:'프로필이 필요합니다.'},400);
 if(!await limit('avatar:'+uid,20,3600000))return reply({error:'사진 변경이 너무 잦습니다. 잠시 후 다시 시도해주세요.'},429);
 try{
 const type=req.headers.get('content-type')||'';
 if(type.includes('application/json')){
 const b=await req.json() as {action?:string};if(b.action!=='remove')return reply({error:'잘못된 요청입니다.'},400);
 await database().prepare("UPDATE profiles SET avatar_key='' WHERE uid=?").bind(uid).run();if(old.avatar_key)await avatarStorage().remove([old.avatar_key]);return reply({ok:true});
 }
 if(!type.startsWith('multipart/form-data;'))return reply({error:'사진 파일을 선택해주세요.'},400);
 const reader=req.body?.getReader();if(!reader)return reply({error:'사진 파일이 없습니다.'},400);
 const chunks:Uint8Array[]=[];let size=0;
 while(true){const next=await reader.read();if(next.done)break;size+=next.value.byteLength;if(size>2*1024*1024+65536){await reader.cancel();return reply({error:'사진은 2MB 이하로 올려주세요.'},413);}chunks.push(next.value);}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 const form=await new Response(bytes,{headers:{'Content-Type':type}}).formData(),file=form.get('photo');
 if(!(file instanceof File)||!file.size||file.size>2*1024*1024)return reply({error:'2MB 이하의 JPG, PNG, WebP 사진을 선택해주세요.'},400);
 const image=new Uint8Array(await file.arrayBuffer());
 const png=image.length>8&&[137,80,78,71,13,10,26,10].every((v,i)=>image[i]===v);
 const jpeg=image.length>3&&image[0]===255&&image[1]===216&&image[2]===255;
 const webp=image.length>12&&new TextDecoder().decode(image.slice(0,4))==='RIFF'&&new TextDecoder().decode(image.slice(8,12))==='WEBP';
 const mime=png?'image/png':jpeg?'image/jpeg':webp?'image/webp':null;
 if(!mime||mime!==file.type)return reply({error:'JPG, PNG, WebP 이미지 파일만 사용할 수 있어요.'},400);
 const key='avatars/'+crypto.randomUUID();const upload=await avatarStorage().upload(key,image,{contentType:mime,upsert:false});if(upload.error)throw upload.error;
 try{await database().prepare('UPDATE profiles SET avatar_key=? WHERE uid=?').bind(key,uid).run();}catch(e){await avatarStorage().remove([key]);throw e;}
 if(old.avatar_key)await avatarStorage().remove([old.avatar_key]);return reply({ok:true});
 }catch{return reply({error:'사진을 저장하지 못했습니다. 다시 시도해주세요.'},500);}
}

export async function GET(req:Request){return withAuthCookies(req,()=>GETImpl(req));}

export async function POST(req:Request){return withAuthCookies(req,()=>POSTImpl(req));}
