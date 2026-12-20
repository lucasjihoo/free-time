import 'server-only';
import {createServerClient,parseCookieHeader,serializeCookieHeader,type CookieOptions} from '@supabase/ssr';
import {createClient,type SupabaseClient,type User} from '@supabase/supabase-js';

type Context={client:SupabaseClient;cookies:Map<string,{name:string;value:string;options:CookieOptions}>;user?:Promise<User|null>};
const contexts=new WeakMap<Request,Context>();
export class AuthConfigurationError extends Error{
 readonly code='AUTH_CONFIGURATION_ERROR';
 constructor(message:string){super(message);this.name='AuthConfigurationError';}
}
export function authSettings(){
 const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||'').trim();
 const key=(process.env.SUPABASE_PUBLISHABLE_KEY||process.env.SUPABASE_ANON_KEY||process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY||'').trim();
 if(!url)throw new AuthConfigurationError('Vercel의 SUPABASE_URL 환경변수가 없습니다. Production에 설정한 뒤 재배포해주세요.');
 try{const parsed=new URL(url);if(!['https:','http:'].includes(parsed.protocol)||url.includes('PROJECT_REF'))throw Error();}
 catch{throw new AuthConfigurationError('Vercel의 SUPABASE_URL 값이 올바르지 않습니다. Supabase 프로젝트 URL을 입력하고 재배포해주세요.');}
 if(!key)throw new AuthConfigurationError('Vercel의 SUPABASE_PUBLISHABLE_KEY 환경변수가 없습니다. Production에 Publishable key를 추가하고 재배포해주세요.');
 if(key.startsWith('sb_secret_')||key.includes('YOUR_SUPABASE')||key.includes('PROJECT_REF'))throw new AuthConfigurationError('SUPABASE_PUBLISHABLE_KEY에는 예시 값이나 Secret key 대신 실제 Publishable key를 입력해주세요.');
 return {url,key};
}
export function authContext(req:Request):Context{
 const cached=contexts.get(req);if(cached)return cached;
 const {url,key}=authSettings(),pending:Context['cookies']=new Map();
 const incoming=parseCookieHeader(req.headers.get('cookie')||'').map(c=>({name:c.name,value:c.value||''}));
 const client=createServerClient(url,key,{
  cookieOptions:{httpOnly:true,secure:new URL(req.url).protocol==='https:',sameSite:'lax',path:'/'},
  cookies:{
   getAll:()=>incoming,
   setAll:values=>{for(const c of values){pending.set(c.name,c);const old=incoming.find(i=>i.name===c.name);if(old)old.value=c.value;else incoming.push({name:c.name,value:c.value});}},
  },
 });
 const result={client,cookies:pending};contexts.set(req,result);return result;
}
export async function currentAuthUser(req:Request){
 const context=authContext(req);
 context.user??=context.client.auth.getUser().then(({data,error})=>{
  if(error){if(error.status&&error.status>=500)throw error;return null;}
  return data.user;
 });
 return context.user;
}
export async function withAuthCookies(req:Request,handler:()=>Promise<Response>){
 let response:Response;
 try{response=await handler();}catch(error){
  reportAuthError('request',error);
  response=Response.json({error:error instanceof AuthConfigurationError?error.message:'서버 연결 설정을 확인해주세요. 잠시 후 다시 시도해주세요.',code:error instanceof AuthConfigurationError?error.code:'SERVER_CONNECTION_ERROR'},{status:503});
 }
 const headers=new Headers(response.headers);
 headers.set('Cache-Control','private, no-store');
 for(const cookie of contexts.get(req)?.cookies.values()||[]){headers.append('Set-Cookie',serializeCookieHeader(cookie.name,cookie.value,cookie.options));}
 return new Response(response.body,{status:response.status,headers});
}
export function anonymousAuthClient(){
 const {url,key}=authSettings();
 return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
}
export function reportAuthError(operation:string,error:unknown){
 const details=error&&typeof error==='object'?error as {name?:string;code?:string;status?:number}:{};
 // Log only diagnostic codes, never passwords, tokens, email addresses or DB URLs.
 console.error('[supabase-auth]',{operation,name:details.name||'Error',code:details.code||'configuration_or_connection',status:details.status});
}
