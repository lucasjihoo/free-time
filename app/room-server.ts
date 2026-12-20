import {database} from './auth-server';
export type Room={id:string;name:string;description:string;owner:string;join_mode:'free'|'approval';created_at:number};
export const getRoom=(id:string)=>database().prepare('SELECT * FROM rooms WHERE id=?').bind(id).first<Room>();
export const isMember=async(room:string,uid:string)=>!!await database().prepare("SELECT 1 FROM room_members WHERE room_id=? AND uid=? AND status='member'").bind(room,uid).first();
export const allProfiles=()=>database().prepare("SELECT p.uid,p.handle,p.nickname,p.color,p.avatar_key,CASE COALESCE(s.level,0) WHEN 2 THEN 'online' WHEN 1 THEN 'idle' ELSE 'offline' END AS presence FROM profiles p LEFT JOIN (SELECT uid,MAX(CASE WHEN last_seen>? AND last_active>? THEN 2 WHEN last_seen>? THEN 1 ELSE 0 END) AS level FROM sessions WHERE expires_at>? GROUP BY uid) s ON p.uid=s.uid").bind(Date.now()-90000,Date.now()-300000,Date.now()-90000,Date.now()).all();
