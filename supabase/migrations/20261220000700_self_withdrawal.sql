ALTER TABLE free_time.memberships DROP CONSTRAINT memberships_status_check;
ALTER TABLE free_time.memberships ADD CONSTRAINT memberships_status_check CHECK(status IN ('pending','approved','rejected','banned','withdrawn','withdrawing'));
ALTER TABLE free_time.memberships ADD COLUMN withdrawal_token uuid;
ALTER TABLE free_time.memberships ADD COLUMN withdrawal_started bigint;

CREATE FUNCTION free_time.start_self_withdrawal(actor_auth_id uuid,request_token uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE member free_time.memberships%ROWTYPE; stamp bigint=(extract(epoch FROM now())*1000)::bigint;
BEGIN
 -- Use the same lock as administrator role changes, preventing two last
 -- administrators from leaving or being demoted concurrently.
 LOCK TABLE free_time.memberships IN SHARE ROW EXCLUSIVE MODE;
 SELECT m.* INTO member FROM free_time.memberships m JOIN free_time.profiles p ON p.uid=m.uid
 WHERE p.auth_user_id=actor_auth_id;
 IF NOT FOUND OR member.status NOT IN ('approved','withdrawing') THEN
  RETURN jsonb_build_object('error','로그인한 회원만 탈퇴할 수 있습니다.','status',403);
 END IF;
 IF member.status='withdrawing' AND member.withdrawal_started>stamp-60000 THEN
  RETURN jsonb_build_object('error','회원탈퇴를 처리 중입니다. 잠시 후 다시 확인해주세요.','status',409);
 END IF;
 IF member.status='approved' AND member.role='admin' AND
  (SELECT count(*) FROM free_time.memberships m JOIN free_time.profiles p ON p.uid=m.uid JOIN auth.users u ON u.id=p.auth_user_id
   WHERE m.role='admin' AND m.status='approved' AND u.email_confirmed_at IS NOT NULL)<=1 THEN
  RETURN jsonb_build_object('error','마지막 관리자는 탈퇴할 수 없습니다. 다른 회원을 관리자로 지정한 뒤 탈퇴해주세요.','status',409);
 END IF;
 UPDATE free_time.memberships SET status='withdrawing',withdrawal_token=request_token,withdrawal_started=stamp WHERE uid=member.uid;
 RETURN jsonb_build_object('ok',true,'uid',member.uid);
END;
$$;
REVOKE ALL ON FUNCTION free_time.start_self_withdrawal(uuid,uuid) FROM PUBLIC,anon,authenticated;

-- Cleanup and Auth deletion commit together. Historical content keeps its old
-- UID, while the removed Auth identity no longer reserves an email or handle.
CREATE FUNCTION free_time.finish_self_withdrawal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE leaving_uid text;
BEGIN
 SELECT p.uid INTO leaving_uid FROM free_time.profiles p JOIN free_time.memberships m ON m.uid=p.uid
 WHERE p.auth_user_id=OLD.id AND m.status='withdrawing';
 IF leaving_uid IS NOT NULL THEN
  DELETE FROM free_time.user_presence WHERE uid=leaving_uid;
  DELETE FROM free_time.memberships WHERE uid=leaving_uid;
  INSERT INTO free_time.member_audit(actor,target,action) VALUES(leaving_uid,leaving_uid,'self_withdraw');
 END IF;
 RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION free_time.finish_self_withdrawal() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER free_time_self_withdrawal BEFORE DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION free_time.finish_self_withdrawal();
INSERT INTO free_time.schema_migrations(version) VALUES('0007_self_withdrawal');
