import {authContext,withAuthCookies,reportAuthError} from '../../../lib/server/supabase-auth';
import {authRedirect} from '../../../lib/server/auth-redirect';
export const runtime='nodejs';
export async function GET(req:Request){return withAuthCookies(req,async()=>{
 const url=new URL(req.url),code=url.searchParams.get('code');
 if(code){
  const {error}=await authContext(req).client.auth.exchangeCodeForSession(code);
  if(!error)return authRedirect(req,url.searchParams.get('next')==='recovery');
  reportAuthError('callback',error);
 }
 return Response.redirect(new URL('/?auth=error',url.origin),303);
});}
