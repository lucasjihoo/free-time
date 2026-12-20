# 자유시간 · Free Time

공유 캘린더, 편지 초대, 방 가입 승인, 온라인 상태, 1:1 채팅을 제공하는 **Next.js + Supabase** 웹사이트입니다. GitHub 저장소 `lucasjihoo/free-time`과 Vercel 배포용으로 준비했습니다.

## 구성

- Next.js App Router / Node.js API Route Handlers
- Supabase **PostgreSQL**: 프로필, 로그인 자격 증명·세션, 방·멤버, 일정, 편지, 채팅
- Supabase **Storage**: 비공개 `avatars` 버킷
- 기존 **아이디·비밀번호 로그인** 유지. Supabase Auth의 이메일 로그인은 사용하지 않습니다. 따라서 회원은 Supabase의 Authentication > Users가 아니라 `free_time.profiles`에서 확인합니다.
- 비밀번호는 bcrypt 해시로 저장하고, 로그인은 HttpOnly 쿠키를 사용합니다. 비밀번호 변경 시 이전 세션을 폐기합니다.
- 모든 데이터 요청은 Next.js 서버에서 권한을 검사합니다. `free_time` 스키마는 브라우저용 `anon`/`authenticated` 역할에 공개하지 않습니다. 채팅·온라인 상태는 기존 폴링 방식이며 Supabase Realtime 설정은 필요하지 않습니다.

## 1. Supabase 준비

### Supabase CLI로 적용하기 (권장)

프로젝트에 Supabase CLI **3.7.0**이 설치·고정되어 있고 `supabase init`도 완료되어 있습니다. 전역 설치 없이 이 폴더에서 `npx supabase` 또는 `npm run supabase --`로 사용합니다.

새 Supabase 프로젝트를 만든 뒤 PowerShell에서 다음을 순서대로 실행합니다.

```powershell
cd "C:\Users\User\Downloads\플래너\free-time"
npx supabase login
npx supabase link --project-ref 여기에_프로젝트_REF
npm run db:plan
npm run db:push
npm run db:history
```

프로젝트 REF는 Supabase 프로젝트 URL `https://PROJECT_REF.supabase.co`의 `PROJECT_REF` 부분입니다. 로그인 토큰과 DB 비밀번호는 CLI가 요청할 때 입력하고, 저장소나 채팅에 붙여넣지 않습니다. `db:plan`은 예정된 변경 확인, `db:push`는 연결한 **원격 DB에 실제 적용**, `db:history`는 적용 이력 확인입니다. CLI 3에서는 원격 대상에 `--remote`가 필요하며 위 npm 명령에 포함되어 있습니다.

적용 파일:

- `20261220000100_free_time.sql`: 회원·세션·방·일정·편지·채팅 테이블과 접근 제한
- `20261220000200_avatars.sql`: 비공개 프로필 사진 버킷

**아래 SQL Editor 방식이나 기존 `npm run db:migrate`로 이미 테이블을 만들었다면 바로 `db:push`를 실행하지 마세요.** DB 구조를 확인하고 Supabase CLI의 마이그레이션 이력을 맞춘 뒤 사용해야 합니다. CLI 방식과 수동 방식 중 하나를 선택하세요. CLI 설치·초기화 자체는 원격 DB에 연결하거나 데이터를 이전하지 않습니다. 기존 회원·일정·사진 이전은 4절의 별도 절차입니다.

### SQL Editor로 적용하기 (대안)

1. 새 Supabase 프로젝트를 만듭니다.
2. **SQL Editor**에서 `supabase/migrations/20261220000100_free_time.sql` 전체를 한 번 실행합니다.
3. 이어서 `supabase/migrations/20261220000200_avatars.sql`을 실행합니다. `avatars` 버킷은 **Private**, 최대 2MB, JPG/PNG/WebP만 허용합니다.
4. **Connect → Transaction pooler**의 PostgreSQL URI를 복사합니다. 보통 포트는 `6543`입니다. 비밀번호의 특수문자는 URL 인코딩해야 합니다.
5. 프로젝트 URL과 서버용 **Secret key**를 확인합니다. 이전 프로젝트의 `service_role` 키를 쓰는 경우 `SUPABASE_SERVICE_ROLE_KEY` 이름도 지원합니다.

SQL Editor 대신 `.env.local`을 설정한 뒤 `npm run db:migrate`를 실행해도 됩니다. 마이그레이션은 빌드나 API 요청 때 자동 실행하지 않습니다. 이 초기 SQL은 기존의 다른 서비스 테이블 위에 덮어쓰는 용도가 아닙니다.

## 2. 로컬 실행

Node.js 22 또는 24에서 프로젝트 폴더를 열고:

```powershell
npm ci
Copy-Item .env.example .env.local
```

`.env.local`의 다음 값을 실제 Supabase 프로젝트 정보로 바꿉니다.

| 변수 | 값 |
| --- | --- |
| `DATABASE_URL` | Supabase Transaction pooler 연결 URI |
| `SUPABASE_URL` | `https://프로젝트ID.supabase.co` |
| `SUPABASE_SECRET_KEY` | 서버 전용 Secret key |
| `SUPABASE_AVATAR_BUCKET` | `avatars` |

변수에 `NEXT_PUBLIC_` 접두사를 붙이지 마세요. `.env.local`, DB 백업, 내보낸 데이터는 GitHub에 올리지 않습니다. 이 앱은 클라이언트에 Supabase 키를 전달하지 않습니다. DB TLS 인증서 검증을 끄지 않으며, 필요한 경우 `DATABASE_CA_CERT`에 Supabase의 CA 인증서를 지정합니다.

```powershell
npm run dev
```

`http://localhost:3000`에서 회원가입 → 방 만들기 → 입장 방식 변경을 사용할 수 있습니다. 새 DB에는 기존 사용자나 방이 자동 생성되지 않습니다. **기존 데이터를 유지하려면 회원가입을 시작하기 전에 아래 이전 절차를 진행하세요.**

## 3. GitHub와 Vercel

1. 이 폴더의 소스를 `lucasjihoo/free-time` 저장소에 올립니다. `.gitignore`와 `package-lock.json`, `.env.example`, `supabase/`도 포함합니다. 기존 `moa-calendar` 폴더는 별도의 ChatGPT Sites 버전입니다.
2. Vercel에서 **Add New → Project → Import Git Repository → lucasjihoo/free-time**을 선택합니다.
3. 프레임워크는 **Next.js**, Node.js는 **24.x**, Root Directory는 저장소 루트로 설정합니다. 코드를 하위 `free-time/` 폴더에 올렸다면 그 폴더를 Root Directory로 설정합니다.
4. Environment Variables에 위 네 변수를 설정한 뒤 Deploy 합니다. 설치 `npm ci`, 빌드 `npm run build`, Output Directory는 Next.js 기본값입니다.
5. Preview 배포에는 별도 테스트 Supabase 프로젝트를 연결하면 운영 데이터와 분리할 수 있습니다.

이 저장소를 올리는 것만으로 기존 ChatGPT Sites 데이터가 옮겨지지는 않습니다. Vercel·Supabase 계정 연결, 환경변수 입력, 실제 배포는 별도 작업입니다.

## 4. 기존 모아 데이터 이전

기존 운영 사이트의 DB/R2는 그대로 남아 있습니다. **이 코드 변경으로 운영 데이터를 옮기거나 삭제하지 않았습니다.**

1. 이전 시간 동안 기존 사이트의 쓰기를 중단하고, 운영 DB의 권한 있는 백업을 받습니다. 로컬 `moa-calendar/.wrangler`에는 테스트 데이터가 있으므로 운영 백업으로 사용하면 안 됩니다.
2. 이전에 ChatGPT로만 가입하고 비밀번호를 만들지 않은 사용자는 기존 사이트에서 먼저 비밀번호를 설정해야 합니다. 외부 배포에서는 요청 헤더를 이용해 기존 계정을 가져오는 기능을 제거했습니다.
3. SQLite 백업이 있다면 다음 명령으로 변환합니다. 다른 내보내기 형식이라면 `lib/server/legacy-import.mjs`의 테이블·열 목록에 맞춰 `{"format":"free-time-export-v1","tables":{...}}` 형태의 JSON을 준비합니다. 각 테이블은 빈 경우에도 배열로 있어야 합니다.

```powershell
node scripts/export-sqlite.mjs C:\private\live-backup.sqlite C:\private\free-time-export.json
npm run db:import -- C:\private\free-time-export.json --confirm-empty-target
```

4. 가져오기는 **비어 있는 대상 DB에만** 허용되며 실패 시 전체 롤백합니다. UID, 비밀번호 해시, 방장 UID, 일정·편지·채팅을 보존합니다. 현재 방 `moa-original`과 방장 `jihoo_kwon`의 실제 UID도 백업 데이터 그대로 이전하며, 아이디만 보고 임의로 방장을 새로 지정하지 않습니다.
5. 기존 사진 파일은 Supabase `avatars` 버킷에 **기존 `avatar_key`와 같은 경로**로 따로 복사합니다. JSON만 옮겨서는 사진 파일이 이전되지 않습니다.
6. 새 주소에서는 다시 로그인해야 합니다. 기존 세션·인증 제한 카운터는 가져오지 않습니다. 양쪽에서 회원 수·방 소유자·일정·편지·채팅·사진을 확인한 뒤 새 주소를 공유하세요.

## 검증

```powershell
npm run typecheck
npm test
npm run build
```

자동 검사는 실제 PostgreSQL 엔진인 PGlite를 사용해 SQL·권한·가입·비밀번호 변경·방 승인·일정 격리·동시 편지 응답·채팅·접속 상태를 검증합니다. 사진 API 검사는 Storage 인터페이스를 대체하므로 **실제 Supabase 네트워크·버킷 연결 검증은 아닙니다.**

실제 개발용 Supabase에 연결한 로컬 서버에서는 `node scripts/test-rooms.mjs`와 `node scripts/test-chat-avatar.mjs`로 HTTP 통합 검사를 실행할 수 있습니다. 테스트는 로컬 주소만 호출하며 테스트 계정과 방을 생성합니다. 운영 DB에 연결한 상태로 실행하지 마세요.

참고: [Supabase 연결](https://supabase.com/docs/guides/database/connecting-to-postgres), [Storage 권한](https://supabase.com/docs/guides/storage/security/access-control), [Vercel Next.js](https://vercel.com/docs/frameworks/full-stack/nextjs).
