import {database} from './auth-server';
export type Room={id:string;name:string;description:string;owner:string;join_mode:'free'|'approval';created_at:number};
export const getRoom=(id:string)=>database().prepare('SELECT * FROM rooms WHERE id=?').bind(id).first<Room>();
export const isMember=async(room:string,uid:string)=>!!await database().prepare("SELECT 1 FROM room_members WHERE room_id=? AND uid=? AND status='member'").bind(room,uid).first();
export const allProfiles=()=>database().prepare("SELECT p.uid,p.handle,p.nickname,p.color,p.avatar_key,CASE WHEN s.last_seen>? AND s.last_active>? THEN 'online' WHEN s.last_seen>? THEN 'idle' ELSE 'offline' END AS presence FROM profiles p JOIN memberships m ON m.uid=p.uid AND m.status='approved' LEFT JOIN user_presence s ON p.uid=s.uid").bind(Date.now()-90000,Date.now()-300000,Date.now()-90000).all();
