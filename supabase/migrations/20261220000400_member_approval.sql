CREATE TABLE free_time.memberships (
 uid text PRIMARY KEY REFERENCES free_time.profiles(uid),
 role text NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','banned','withdrawn')),
 requested_at bigint NOT NULL DEFAULT (extract(epoch FROM now())*1000)::bigint,
 reviewed_at bigint,
 reviewed_by text REFERENCES free_time.profiles(uid),
 reason text NOT NULL DEFAULT '' CHECK (char_length(reason)<=500)
);
CREATE TABLE free_time.blocked_emails (
 email text PRIMARY KEY CHECK (email=lower(btrim(email))),
 uid text REFERENCES free_time.profiles(uid),
 reason text NOT NULL DEFAULT '',
 blocked_at bigint NOT NULL DEFAULT (extract(epoch FROM now())*1000)::bigint,
 blocked_by text NOT NULL REFERENCES free_time.profiles(uid)
);
CREATE TABLE free_time.member_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor text NOT NULL REFERENCES free_time.profiles(uid),
 target text NOT NULL REFERENCES free_time.profiles(uid),
 action text NOT NULL,
 detail text NOT NULL DEFAULT '',
 created_at bigint NOT NULL DEFAULT (extract(epoch FROM now())*1000)::bigint
);
ALTER TABLE free_time.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE free_time.blocked_emails ENABLE ROW LEVEL SECURITY;
ALTER TABLE free_time.member_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON free_time.memberships,free_time.blocked_emails,free_time.member_audit FROM PUBLIC,anon,authenticated;
-- Existing users retain access; the designated initial administrator must still
-- verify their email through Supabase before any application access is granted.
INSERT INTO free_time.memberships(uid,role,status)
SELECT p.uid,CASE WHEN lower(u.email)='resumetson@gmail.com' THEN 'admin' ELSE 'member' END,'approved'
FROM free_time.profiles p LEFT JOIN auth.users u ON u.id=p.auth_user_id;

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
 INSERT INTO free_time.memberships(uid,role,status) VALUES(NEW.id::text,
 CASE WHEN lower(btrim(NEW.email))='resumetson@gmail.com' THEN 'admin' ELSE 'member' END,
 CASE WHEN lower(btrim(NEW.email))='resumetson@gmail.com' THEN 'approved' ELSE 'pending' END);
 RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.free_time_identity() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p.uid FROM free_time.profiles p
 JOIN free_time.memberships m ON m.uid=p.uid
 JOIN auth.users u ON u.id=p.auth_user_id
 WHERE p.auth_user_id=(SELECT auth.uid()) AND u.email_confirmed_at IS NOT NULL AND m.status='approved'
 AND NOT EXISTS(SELECT 1 FROM free_time.blocked_emails b WHERE b.email=lower(btrim(u.email))) LIMIT 1
$$;

-- Only the application server may invoke this function. It passes an actor UID
-- resolved from getUser(), never a UID supplied by the request body.
CREATE FUNCTION free_time.admin_membership_action(actor_uid text,operation text,target_uid text,new_role text,review_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target_row free_time.memberships%ROWTYPE; target_email text; stamp bigint=(extract(epoch FROM now())*1000)::bigint;
BEGIN
 -- Serialize role/review decisions, including concurrent last-admin changes.
 LOCK TABLE free_time.memberships IN SHARE ROW EXCLUSIVE MODE;
 IF NOT EXISTS(SELECT 1 FROM free_time.memberships m JOIN free_time.profiles p ON p.uid=m.uid JOIN auth.users u ON u.id=p.auth_user_id
 WHERE m.uid=actor_uid AND m.status='approved' AND m.role='admin' AND u.email_confirmed_at IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM free_time.blocked_emails b WHERE b.email=lower(btrim(u.email)))) THEN
  RETURN jsonb_build_object('error','관리자만 사용할 수 있습니다.','status',403);
 END IF;
 SELECT * INTO target_row FROM free_time.memberships WHERE uid=target_uid FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','회원을 찾을 수 없습니다.','status',404); END IF;
 IF char_length(COALESCE(review_reason,''))>500 THEN RETURN jsonb_build_object('error','사유는 500자 이하로 입력해주세요.','status',400); END IF;
 SELECT lower(btrim(u.email)) INTO target_email FROM free_time.profiles p JOIN auth.users u ON u.id=p.auth_user_id WHERE p.uid=target_uid;
 IF operation IN ('approve','reject') THEN
  IF target_row.status<>'pending' THEN RETURN jsonb_build_object('error','이미 처리된 신청입니다. 새로고침해주세요.','status',409); END IF;
  IF operation='approve' AND EXISTS(SELECT 1 FROM free_time.blocked_emails WHERE email=target_email) THEN
   RETURN jsonb_build_object('error','강퇴명단을 먼저 해제해주세요.','status',409);
  END IF;
  UPDATE free_time.memberships SET status=CASE WHEN operation='approve' THEN 'approved' ELSE 'rejected' END,role='member',reviewed_at=stamp,reviewed_by=actor_uid,reason=COALESCE(review_reason,'') WHERE uid=target_uid;
 ELSIF operation IN ('role','ban') THEN
  IF target_row.status<>'approved' THEN RETURN jsonb_build_object('error','승인된 회원에게만 사용할 수 있습니다.','status',409); END IF;
  IF operation='role' AND (new_role IS NULL OR new_role NOT IN ('admin','member')) THEN RETURN jsonb_build_object('error','회원 등급을 확인해주세요.','status',400); END IF;
  IF target_row.role='admin' AND (operation='ban' OR new_role='member') AND
   (SELECT count(*) FROM free_time.memberships m JOIN free_time.profiles p ON p.uid=m.uid JOIN auth.users u ON u.id=p.auth_user_id WHERE m.role='admin' AND m.status='approved' AND u.email_confirmed_at IS NOT NULL)<=1 THEN
   RETURN jsonb_build_object('error','마지막 관리자는 강제탈퇴하거나 일반회원으로 변경할 수 없습니다.','status',409);
  END IF;
  IF operation='ban' THEN
   IF actor_uid=target_uid THEN RETURN jsonb_build_object('error','자신을 강제탈퇴시킬 수 없습니다.','status',409); END IF;
   IF target_email IS NULL THEN RETURN jsonb_build_object('error','연결된 인증 이메일이 없습니다.','status',409); END IF;
   INSERT INTO free_time.blocked_emails(email,uid,reason,blocked_by) VALUES(target_email,target_uid,COALESCE(review_reason,''),actor_uid)
   ON CONFLICT(email) DO UPDATE SET uid=excluded.uid,reason=excluded.reason,blocked_by=excluded.blocked_by,blocked_at=stamp;
   UPDATE free_time.memberships SET status='banned',role='member',reviewed_at=stamp,reviewed_by=actor_uid,reason=COALESCE(review_reason,'') WHERE uid=target_uid;
   DELETE FROM free_time.user_presence WHERE uid=target_uid;
  ELSE
   UPDATE free_time.memberships SET role=new_role,reviewed_at=stamp,reviewed_by=actor_uid WHERE uid=target_uid;
  END IF;
 ELSIF operation='unban' THEN
  IF target_row.status<>'banned' THEN RETURN jsonb_build_object('error','강퇴명단에 없는 회원입니다.','status',409); END IF;
  DELETE FROM free_time.blocked_emails WHERE uid=target_uid;
  UPDATE free_time.memberships SET status='withdrawn',role='member',reviewed_at=stamp,reviewed_by=actor_uid,reason='' WHERE uid=target_uid;
 ELSE RETURN jsonb_build_object('error','지원하지 않는 작업입니다.','status',400);
 END IF;
 INSERT INTO free_time.member_audit(actor,target,action,detail) VALUES(actor_uid,target_uid,operation,CASE WHEN operation='role' THEN new_role ELSE COALESCE(review_reason,'') END);
 RETURN jsonb_build_object('ok',true);
END;
$$;
REVOKE ALL ON FUNCTION free_time.admin_membership_action(text,text,text,text,text) FROM PUBLIC,anon,authenticated;
INSERT INTO free_time.schema_migrations(version) VALUES('0004_member_approval');
