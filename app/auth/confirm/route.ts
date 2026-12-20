import {authContext,withAuthCookies,reportAuthError} from '../../../lib/server/supabase-auth';
export const runtime='nodejs';
export async function GET(req:Request){return withAuthCookies(req,async()=>{
 const url=new URL(req.url),token_hash=url.searchParams.get('token_hash'),type=url.searchParams.get('type');
 if(token_hash&&(type==='signup'||type==='recovery')){
  const {error}=await authContext(req).client.auth.verifyOtp({token_hash,type});
  if(!error)return Response.redirect(new URL(type==='recovery'?'/?reset-password=1':'/?auth=confirmed',url.origin),303);
  reportAuthError('confirm',error);
 }
 return Response.redirect(new URL('/?auth=error',url.origin),303);
});}
