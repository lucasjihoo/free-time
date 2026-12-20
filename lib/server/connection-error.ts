// Only known diagnostic codes become public messages. Never expose raw errors,
// which may contain database URLs, passwords, SQL parameters or user data.
const messages:Record<string,string>={
 DATABASE_URL_MISSING:'Vercel의 DATABASE_URL 환경변수가 없습니다. Supabase Connect의 PostgreSQL 연결 주소를 Production에 설정하고 재배포해주세요.',
 DATABASE_URL_INVALID:'Vercel의 DATABASE_URL 값이 올바르지 않습니다. 예시 값 대신 Supabase Connect의 Transaction pooler 주소와 실제 DB 비밀번호를 입력해주세요.',
 '28P01':'데이터베이스 비밀번호 인증에 실패했습니다. Vercel DATABASE_URL에 입력한 DB 비밀번호를 확인해주세요.',
 '28000':'데이터베이스 사용자 인증에 실패했습니다. Supabase Connect에서 사용자명과 연결 주소를 다시 확인해주세요.',
 ENOTFOUND:'데이터베이스 호스트를 찾지 못했습니다. Vercel DATABASE_URL의 호스트 주소를 확인해주세요.',
 EAI_AGAIN:'데이터베이스 호스트 조회가 일시적으로 실패했습니다. 잠시 후 다시 시도해주세요.',
 ENETUNREACH:'데이터베이스 네트워크에 연결할 수 없습니다. Supabase Connect의 Transaction pooler 주소를 사용해주세요.',
 ECONNREFUSED:'데이터베이스 연결이 거부되었습니다. 연결 주소, 포트와 Supabase 프로젝트 상태를 확인해주세요.',
 ETIMEDOUT:'데이터베이스 연결 시간이 초과되었습니다. 연결 주소와 네트워크 접근 설정을 확인해주세요.',
 SELF_SIGNED_CERT_IN_CHAIN:'데이터베이스 SSL 인증서를 확인할 수 없습니다. Supabase DB의 CA 인증서를 DATABASE_CA_CERT에 설정해주세요.',
 DEPTH_ZERO_SELF_SIGNED_CERT:'데이터베이스 SSL 인증서를 확인할 수 없습니다. Supabase DB의 CA 인증서를 DATABASE_CA_CERT에 설정해주세요.',
 UNABLE_TO_VERIFY_LEAF_SIGNATURE:'데이터베이스 SSL 인증서를 확인할 수 없습니다. Supabase DB의 CA 인증서를 DATABASE_CA_CERT에 설정해주세요.',
 '3D000':'연결한 데이터베이스를 찾을 수 없습니다. DATABASE_URL의 데이터베이스 이름을 확인해주세요.',
 '42P01':'연결한 데이터베이스에 필요한 테이블이 없습니다. Supabase 프로젝트와 마이그레이션 적용 여부를 확인해주세요.',
};
export function connectionError(error:unknown){
 const code=error&&typeof error==='object'&&'code' in error?String(error.code):'';
 return Object.hasOwn(messages,code)?{error:messages[code],code}:{error:'서버 연결 설정을 확인해주세요. 잠시 후 다시 시도해주세요.',code:'SERVER_CONNECTION_ERROR'};
}
