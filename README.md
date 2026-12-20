# 자유시간 · Free Time

공유 캘린더, 편지 초대, 방 가입 승인, 온라인 상태, 1:1 채팅을 제공하는 Next.js + Supabase 웹사이트입니다.

- 배포: https://free-time-livid.vercel.app
- 저장소: https://github.com/lucasjihoo/free-time
- **Supabase Auth**: 이메일 계정, 비밀번호 검증·재설정, 로그인 세션
- **Supabase PostgreSQL**: 프로필, 방, 일정, 편지, 채팅, 접속 상태
- **Supabase Storage**: 비공개 `avatars` 버킷

## 가입과 로그인

1. 이메일, 아이디, 닉네임, 색상, 비밀번호로 **가입신청**합니다.
2. 이메일 인증 없이 관리자 승인을 기다립니다.
3. 관리자 승인 후 **일반회원**으로 이용하며, 기존처럼 **아이디 + 비밀번호**로 로그인합니다.

## 관리자와 가입 승인

관리자 주소는 **https://free-time-livid.vercel.app/admin**입니다. 사이트 오른쪽 위의 관리자 버튼으로도 들어갈 수 있습니다. 관리자 로그인은 이메일 또는 아이디와 기존 비밀번호를 사용합니다.

- 등급: **관리자 / 일반회원** 두 가지
- 최초 관리자: **`resumetson@gmail.com`**의 기존 계정에 지정되어 있습니다. 이메일 인증을 없앤 뒤에는 입력한 이메일 주소만으로 관리자 권한을 자동 부여하지 않습니다. 모든 신규 계정은 일반회원 승인 대기로 시작하며, 기존 관리자가 등급을 변경합니다. 비밀번호를 코드에 만들거나 저장하지 않습니다.
- 전체 회원: 승인된 회원 목록·이메일·등급 표시, 등급 변경과 강제탈퇴
- 가입신청: 승인 대기·거부·재신청 가능 상태를 표시하고 승인 또는 거부. 승인하면 일반회원이 됩니다.
- 로그인: 미승인·거부·강제탈퇴 상태별 안내. 이메일 인증은 요구하지 않으며 관리자 승인이 이용 조건입니다.
- 강퇴명단: 이메일을 소문자/공백 제거 기준으로 차단합니다. 가입 API뿐 아니라 Auth 사용자 생성 트리거에서도 차단합니다. 다른 이메일을 사용하는 동일인을 식별하는 기능은 아닙니다.
- 강제탈퇴: 별도 `free_time.blocked_emails` 테이블에 이메일을 등록하고 회원 자격을 차단한 뒤 Supabase Auth 계정을 삭제합니다. Auth 삭제에 실패해도 차단은 유지되며 강퇴명단 해제 시 삭제를 다시 시도합니다.
- 강퇴명단 삭제: 남아 있는 기존 Auth 계정 삭제를 완료한 뒤 강퇴명단 레코드와 이전 회원 자격 레코드를 실제 삭제합니다. 일반 **가입신청** 화면에서 같은 이메일·아이디와 **새 비밀번호**로 새 계정을 신청할 수 있습니다. 기존 비밀번호는 필요하지 않으며 다시 관리자 승인을 받아야 합니다.
- 기존 세션이 남아 있어도 매 요청에서 회원 상태와 관리자 권한을 다시 확인합니다. 과거 방·일정·대화의 참조 무결성을 위해 이전 프로필 UID와 작성 기록은 보존하지만, 새 계정에는 새로운 Auth ID와 UID가 부여됩니다. 이전 계정의 개인 대화·방 권한을 새 계정에 연결하지 않습니다. 아이디 중복 검사는 살아 있는 Auth 계정에만 적용합니다.
- 마지막 유효 관리자 강제탈퇴/일반회원 전환을 차단합니다. 관리 작업은 DB 트랜잭션 안에서 재검증하고 기록합니다.

관련 테이블은 `free_time.memberships`, `free_time.blocked_emails`, `free_time.member_audit`입니다. 일반 회원/브라우저에는 직접 접근을 허용하지 않습니다. 이미 가입된 회원은 마이그레이션 시 승인 상태를 유지합니다.

회원은 Supabase **Authentication → Users**에서 관리합니다. 가입 시 DB 트리거가 `free_time.profiles`에 프로필을 만들며, `auth_user_id`로 Auth 회원과 연결합니다. 아이디가 중복되면 가입 트랜잭션이 실패합니다. 이메일 주소는 다른 회원에게 공개하지 않습니다.

아이디 로그인 시 서버 전용 RPC가 이메일을 찾고, Supabase Auth의 `signInWithPassword`로 인증합니다. 클라이언트가 보낸 UID나 기존 세션 쿠키는 인증에 사용하지 않습니다. 요청마다 `getUser`로 확인하며 SDK가 갱신한 세션 쿠키를 응답에 반영합니다. 쿠키는 HttpOnly·SameSite=Lax이며 HTTPS에서는 Secure입니다. 비밀번호 변경 후 새 비밀번호로 다시 로그인합니다. 전역 로그아웃은 Supabase 세션 정책을 따르므로 이미 발급된 액세스 토큰은 만료 전까지 유효할 수 있습니다.

모든 일정·방·채팅 요청은 Next.js 서버에서 권한을 검사합니다. `free_time` 스키마는 브라우저 역할에 공개하지 않습니다. `free_time_login_email` RPC는 서버 역할에만 허용하고, `free_time_identity`는 로그인한 본인의 UID만 반환합니다. 접속 상태는 인증 세션과 별개인 `user_presence`에서 관리합니다.

## 회원탈퇴

프로필 관리 → **회원탈퇴**에서 현재 비밀번호와 `회원탈퇴` 확인 문구를 입력합니다. 서버가 비밀번호를 다시 확인하고 Supabase Admin API로 **현재 로그인한 본인의 Auth 계정만 삭제**합니다. Auth 삭제 트랜잭션의 트리거가 회원 등록정보·접속 상태도 함께 삭제하고 탈퇴를 기록합니다. 브라우저는 로그아웃 상태로 홈으로 돌아갑니다.

자진 탈퇴는 강퇴명단에 추가하지 않으며 같은 이메일·아이디와 새 비밀번호로 다시 신청할 수 있습니다. 새 계정은 이전 개인 대화나 방 권한을 승계하지 않습니다. 작성된 일정·편지·채팅의 참조 무결성을 위해 기존 프로필 UID와 과거 기록은 보존합니다. 마지막 관리자는 다른 관리자를 지정하기 전에는 탈퇴할 수 없습니다. Auth 삭제가 명확히 실패하면 정상 이용 상태로 복구합니다. 통신 장애로 삭제 결과가 불확실하면 탈퇴 처리 상태를 유지하며, 다시 로그인하여 1분 후 재시도할 수 있습니다.

## 환경변수

Node.js 22 또는 24에서 `npm ci` 후 `.env.example`을 `.env.local`로 복사하고 실제 값을 입력합니다. Vercel 프로젝트의 Settings → Environment Variables에도 동일하게 설정합니다.

| 변수 | Supabase에서 찾을 위치 / 값 |
| --- | --- |
| `DATABASE_URL` | Connect → Transaction pooler URI, 포트 6543. 비밀번호 특수문자는 URL 인코딩 |
| `SUPABASE_URL` | `https://huyofmjqvwhmwifsupxs.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Project Settings → API Keys → Publishable key (`sb_publishable_...`). 구형 anon 키는 `SUPABASE_ANON_KEY`로도 지원 |
| `SUPABASE_SECRET_KEY` | API Keys → Secret key. 서버 전용이며 구형 service_role은 `SUPABASE_SERVICE_ROLE_KEY`로도 지원 |
| `SUPABASE_AVATAR_BUCKET` | `avatars` |

새로 추가된 **`SUPABASE_PUBLISHABLE_KEY`가 필수**입니다. Secret key를 대신 넣지 마세요. 이 앱은 키를 브라우저에 전달하지 않으므로 `NEXT_PUBLIC_` 접두사가 필요하지 않습니다. 환경변수를 변경한 후 Vercel에서 **Redeploy**합니다. `.env.local`과 비밀번호·키·데이터 백업은 커밋하지 않습니다.

이미 Next.js 표준 이름으로 설정했다면 `NEXT_PUBLIC_SUPABASE_URL`과 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` 또는 `NEXT_PUBLIC_SUPABASE_ANON_KEY`도 지원합니다. 서버용 Secret key는 공개 접두사를 붙이지 않습니다. 인증 환경변수가 누락되거나 예시 값인 경우 화면에 해당 변수 이름을 표시하며 실제 키 값은 노출하지 않습니다.

`DATABASE_URL`은 방·일정·채팅에 계속 필요합니다. Supabase Auth 전환으로 잘못된 PostgreSQL 연결 설정까지 해결되는 것은 아닙니다. Supabase pooler/DB 호스트에는 공식 공개 CA 인증서를 기본으로 추가하며 TLS 인증서 및 호스트명 검증을 유지합니다. CA가 변경되거나 별도 인증서를 사용한다면 `DATABASE_CA_CERT`로 지정할 수 있습니다. 기본 CA 출처: https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt

## Supabase 마이그레이션 및 Auth 설정

CLI 3.7.0이 프로젝트에 설치되어 있습니다.

```powershell
npx supabase login
npx supabase link --project-ref huyofmjqvwhmwifsupxs
npm run db:plan
npm run db:push
npm run db:history
npx supabase config diff --remote
npx supabase config push --remote
```

마이그레이션은 순서대로 적용합니다. 이미 수동 적용했다면 CLI 이력을 먼저 맞춥니다.

- `20261220000100_free_time.sql`: 앱 테이블과 접근 제한
- `20261220000200_avatars.sql`: 비공개 사진 버킷
- `20261220000300_supabase_auth.sql`: Auth 연결, 프로필 트리거, 로그인 RPC, 접속 상태
- `20261220000400_member_approval.sql`: 가입 승인, 관리자 등급, 강퇴명단, 관리 작업 기록
- `20261220000500_no_email_confirmation.sql`: 신규 계정의 이메일 기반 관리자 자동 부여 제거
- `20261220000600_fresh_registration_after_unban.sql`: 강퇴명단 삭제 후 새 Auth 계정·새 비밀번호로 가입할 수 있도록 변경
- `20261220000700_self_withdrawal.sql`: 본인 탈퇴, 마지막 관리자 보호, Auth 삭제 시 회원정보 정리

`supabase/config.jsonc`에는 이 앱이 관리하는 Auth 설정만 선언했습니다. 선언하지 않은 원격 설정은 유지합니다. Dashboard에서 확인할 설정:

- Email provider 활성화, **Confirm email 비활성화** (`auth.email.enable_confirmations=false`)
- Site URL: `https://free-time-livid.vercel.app`
- Redirect URLs: `https://free-time-livid.vercel.app/auth/callback`, `https://free-time-livid.vercel.app/auth/callback?next=recovery`
- 로컬 개발 시 `http://localhost:3000/auth/callback` 및 `?next=recovery` 버전도 허용
- 비밀번호 최소 길이: 10

가입 인증 메일은 발송하지 않습니다. Supabase Auth는 새 계정을 자동 확인 처리하지만, 앱의 승인 대기 상태는 유지되어 관리자가 승인하기 전에는 이용할 수 없습니다. 기존 미인증 신청도 관리자 승인 시 Admin API로 활성화합니다. Auth의 확인 상태는 실제 이메일 소유권 확인을 의미하지 않습니다.

비밀번호 찾기는 계속 이메일 링크를 사용합니다. 일반 사용자에게 재설정 메일을 보내려면 Custom SMTP 설정이 필요할 수 있습니다. [Supabase SMTP 안내](https://supabase.com/docs/guides/auth/auth-smtp)

## 실행·검증·배포

```powershell
npm run dev
npm run typecheck
npm test
npm run build
```

Vercel에서 저장소를 Import하고 Framework는 Next.js, Root Directory는 저장소 루트, Node.js는 24.x로 설정합니다. 빌드는 `npm run build`, 출력 디렉터리는 기본값입니다.

자동 테스트는 PGlite의 실제 PostgreSQL 엔진으로 프로필 트리거·RPC 접근 제한·방 승인·일정 격리·동시 편지 수락·채팅·접속 상태를 검증합니다. Supabase Auth 및 Storage 네트워크는 테스트 대역을 사용합니다. **실제 인증 메일 수신과 Vercel 로그인 성공을 보장하는 검사는 아닙니다.** 배포 후 가입신청 → 관리자 승인 → 아이디 로그인 → 방 만들기 → 비밀번호 재설정을 확인합니다.

## 기존 데이터

원본 `moa-calendar`의 ChatGPT Sites 데이터는 별도이며 자동 이전되지 않습니다. Auth 전환은 기존 프로필·방·일정을 삭제하지 않습니다. `credentials`, `sessions` 테이블은 이전 데이터 보존용으로 남기지만 앱 인증에는 사용하지 않습니다. 기존 쿠키 및 기존 비밀번호 해시만으로는 새 앱에 로그인할 수 없습니다.

`scripts/export-sqlite.mjs`와 `scripts/import-legacy.mjs`는 비어 있는 대상 DB에 기존 앱 데이터를 가져오는 도구입니다. UID와 방장 소유권, 일정·편지·채팅을 유지하고 실패 시 롤백합니다. 사진은 `avatars` 버킷에 원래 경로로 별도 복사해야 합니다. 이 도구는 **Supabase Auth 회원을 만들거나 연결하지 않습니다.** 기존 계정 이전 시 본인 확인을 거친 이메일로 Auth 회원을 준비하고, 관리자가 기존 프로필의 `auth_user_id`를 명시적으로 연결하는 별도 이전 작업이 필요합니다. 아이디가 같다는 이유만으로 기존 방장 계정을 연결하지 않습니다.

참고: [Supabase SSR](https://supabase.com/docs/guides/auth/server-side/creating-a-client), [이메일 템플릿](https://supabase.com/docs/guides/auth/auth-email-templates).
