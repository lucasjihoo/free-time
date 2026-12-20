-- Add Supabase Auth identity mapping without deleting existing app records.
ALTER TABLE free_time.profiles ADD COLUMN auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE TABLE free_time.user_presence (
  uid text PRIMARY KEY REFERENCES free_time.profiles(uid),
  last_seen bigint NOT NULL DEFAULT 0,
  last_active bigint NOT NULL DEFAULT 0
);
ALTER TABLE free_time.user_presence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON free_time.user_presence FROM PUBLIC, anon, authenticated;

CREATE FUNCTION free_time.create_auth_profile() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO free_time.profiles(uid,auth_user_id,handle,nickname,color)
  VALUES (
    NEW.id::text, NEW.id,
    lower(COALESCE(NEW.raw_user_meta_data->>'handle','user_' || substr(replace(NEW.id::text,'-',''),1,12))),
    COALESCE(NEW.raw_user_meta_data->>'nickname','새 멤버'),
    COALESCE(NEW.raw_user_meta_data->>'color','#3478cb')
  );
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION free_time.create_auth_profile() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER free_time_auth_profile AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION free_time.create_auth_profile();

-- A private server-side username lookup; never expose emails to browser roles.
CREATE FUNCTION public.free_time_login_email(requested_handle text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT u.email FROM free_time.profiles p JOIN auth.users u ON u.id=p.auth_user_id
  WHERE p.handle=lower(requested_handle) LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.free_time_login_email(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.free_time_login_email(text) TO service_role;

-- Resolve only the verified Auth user's own app identity. Legacy UIDs can be
-- retained through an explicit administrator-approved mapping, never by handle.
CREATE FUNCTION public.free_time_identity() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT uid FROM free_time.profiles WHERE auth_user_id=(SELECT auth.uid()) LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.free_time_identity() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.free_time_identity() TO authenticated;

COMMENT ON TABLE free_time.credentials IS 'Legacy only. Supabase Auth owns passwords after migration 20261220000300.';
COMMENT ON TABLE free_time.sessions IS 'Legacy only. Not accepted for authentication after migration 20261220000300.';
INSERT INTO free_time.schema_migrations(version) VALUES ('0003_supabase_auth');
