import {currentMembership} from './membership';
export async function authRedirect(req:Request,recovery:boolean){
 const origin=new URL(req.url).origin;
 if(recovery)return Response.redirect(new URL('/?reset-password=1',origin),303);
 const member=await currentMembership(req);
 return Response.redirect(new URL(member&&member.status!=='approved'?'/?membership='+member.status:'/?auth=confirmed',origin),303);
}
