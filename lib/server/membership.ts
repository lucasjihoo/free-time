import 'server-only';
import {database} from './database';
import {currentAuthUser} from './supabase-auth';
export type Membership={uid:string;role:'admin'|'member';status:'pending'|'approved'|'rejected'|'banned'|'withdrawn'|'withdrawing'};
export const membershipForAuth=(id:string)=>database().prepare("SELECT p.uid,m.role,CASE WHEN EXISTS(SELECT 1 FROM blocked_emails b WHERE b.email=lower(trim(u.email))) THEN 'banned' ELSE m.status END AS status FROM profiles p JOIN memberships m ON m.uid=p.uid JOIN auth.users u ON u.id=p.auth_user_id WHERE p.auth_user_id=?").bind(id).first<Membership>();
export async function currentMembership(req:Request){const user=await currentAuthUser(req);return user?.email_confirmed_at?membershipForAuth(user.id):null;}
export const membershipMessage=(status:string)=>({withdrawing:'회원탈퇴를 처리 중입니다. 잠시 후 다시 확인해주세요.',pending:'관리자 승인이 필요합니다. 가입신청이 승인될 때까지 기다려주세요.',rejected:'관리자가 가입신청을 거부했습니다.',banned:'관리자에 의해 강제탈퇴된 계정입니다. 강퇴명단에서 해제되기 전에는 다시 신청할 수 없습니다.',withdrawn:'강퇴명단에서 해제되었습니다. 다시 가입신청한 후 관리자 승인을 받아주세요.'}[status]||'회원 정보를 확인할 수 없습니다.');
