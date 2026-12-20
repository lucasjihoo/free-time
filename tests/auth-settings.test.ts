import {afterEach,beforeEach,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {authSettings,currentAuthUser,withAuthCookies} from '../lib/server/supabase-auth';
const variables=['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_ANON_KEY','NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY','NEXT_PUBLIC_SUPABASE_ANON_KEY'];
beforeEach(()=>{for(const name of variables)vi.stubEnv(name,'');});
afterEach(()=>vi.unstubAllEnvs());
it('names missing configuration without leaking environment values',async()=>{
 vi.stubEnv('SUPABASE_URL','https://example.supabase.co');
 const request=new Request('https://app.example/api/auth');
 const response=await withAuthCookies(request,async()=>{authSettings();return Response.json({});});
 expect(response.status).toBe(503);const body=await response.json();
 expect(body.code).toBe('AUTH_CONFIGURATION_ERROR');expect(body.error).toContain('SUPABASE_PUBLISHABLE_KEY');expect(JSON.stringify(body)).not.toContain('example.supabase.co');
});
it('supports standard Next.js public variable names and trims copied whitespace',()=>{
 vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL',' https://example.supabase.co ');
 vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',' sb_publishable_test ');
 expect(authSettings()).toEqual({url:'https://example.supabase.co',key:'sb_publishable_test'});
});
it('rejects placeholder URLs and secret keys used as publishable keys',()=>{
 vi.stubEnv('SUPABASE_URL','https://PROJECT_REF.supabase.co');expect(()=>authSettings()).toThrow('SUPABASE_URL');
 vi.stubEnv('SUPABASE_URL','https://example.supabase.co');vi.stubEnv('SUPABASE_PUBLISHABLE_KEY','sb_secret_not_for_user_auth');expect(()=>authSettings()).toThrow('Publishable key');
});
it('returns signed-out state through the real SSR SDK without a session cookie',async()=>{
 vi.stubEnv('SUPABASE_URL','https://example.supabase.co');vi.stubEnv('SUPABASE_PUBLISHABLE_KEY','sb_publishable_test');
 const req=new Request('https://app.example/api/auth');
 expect(await currentAuthUser(req)).toBeNull();
});
