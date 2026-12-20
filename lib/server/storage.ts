import 'server-only';
import {supabaseAdmin} from './supabase-admin';
export function avatarStorage(){return supabaseAdmin().storage.from(process.env.SUPABASE_AVATAR_BUCKET||'avatars');}
