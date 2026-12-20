import {authContext,withAuthCookies,reportAuthError} from '../../../lib/server/supabase-auth';
export const runtime='nodejs';
export async function GET(req:Request){return withAuthCookies(req,async()=>{
 const url=new URL(req.url),code=url.searchParams.get('code');
 if(code){
  const {error}=await authContext(req).client.auth.exchangeCodeForSession(code);
  if(!error)return Response.redirect(new URL(url.searchParams.get('next')==='recovery'?'/?reset-password=1':'/?auth=confirmed',url.origin),303);
  reportAuthError('callback',error);
 }
 return Response.redirect(new URL('/?auth=error',url.origin),303);
});}
