import 'server-only';
import {createClient, type SupabaseClient} from '@supabase/supabase-js';
let client: SupabaseClient | undefined;

export function avatarStorage() {
  if (!client) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error('Supabase server URL and secret key are required');
    client = createClient(url, key, {
      auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false},
    });
  }
  return client.storage.from(process.env.SUPABASE_AVATAR_BUCKET || 'avatars');
}
