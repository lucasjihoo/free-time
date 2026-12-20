-- Email confirmation is disabled in Auth configuration. Preserve administrators
-- already assigned, but never grant administrator access based on a newly
-- supplied, unverified email address. All new applications require approval.
CREATE OR REPLACE FUNCTION free_time.create_auth_profile() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM free_time.blocked_emails WHERE email=lower(btrim(NEW.email))) THEN
  RAISE EXCEPTION 'Registration is blocked' USING ERRCODE='P0001';
 END IF;
 INSERT INTO free_time.profiles(uid,auth_user_id,handle,nickname,color)
 VALUES(NEW.id::text,NEW.id,
 lower(COALESCE(NEW.raw_user_meta_data->>'handle','user_'||substr(replace(NEW.id::text,'-',''),1,12))),
 COALESCE(NEW.raw_user_meta_data->>'nickname','새 멤버'),COALESCE(NEW.raw_user_meta_data->>'color','#3478cb'));
 INSERT INTO free_time.memberships(uid,role,status) VALUES(NEW.id::text,'member','pending');
 RETURN NEW;
END;
$$;
INSERT INTO free_time.schema_migrations(version) VALUES('0005_no_email_confirmation');
