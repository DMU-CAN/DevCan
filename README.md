# CAN 동아리 웹사이트

기존 HTML/CSS 화면에 Cloudflare Workers API, D1 데이터베이스, R2 사진 저장소를 연결합니다.
관리자는 Cloudflare Access의 Google 로그인으로 인증합니다. Firebase는 사용하지 않습니다.

## 로컬 실행

Node.js 22 이상이 필요합니다. Windows PowerShell에서 `npm` 실행 정책 오류가 나면 `npm.cmd`를 사용하세요.

```sh
npm ci
npm run db:local
npm run dev
```

- 메인: http://localhost:8787
- 관리자: http://localhost:8787/admin
- 파일 수정 후 정적 화면에 반영하려면 `npm run build`를 실행합니다. Worker 코드는 Wrangler가 자동으로 갱신합니다.
- 로컬 D1·R2 데이터는 `.wrangler/`에 보관되며 실제 운영 데이터와 분리됩니다.
- `npm run dev`는 루프백 주소에서만 개발 인증과 Turnstile 생략을 허용합니다. 화면에 `로컬 개발 모드`가 표시됩니다.
- 운영 배포에는 `DEV_AUTH`를 등록하지 마세요. 기본 설정은 인증 정보가 없으면 관리자 접근을 차단합니다.
- 기존 Python 정적 서버(8000번 포트)는 API를 실행하지 못합니다. 전체 기능은 8787번에서 테스트하세요.

## 최초 Cloudflare 설정

동아리 Google 계정으로 Cloudflare 계정을 만들고 R2에 담당자 결제수단을 등록합니다.
이 저장소는 사용자의 Cloudflare 계정으로 Wrangler를 통해 배포합니다. 별도 Sites 호스팅은 사용하지 않습니다.

```sh
npx wrangler login
npx wrangler d1 create devcan
npx wrangler r2 bucket create devcan-photos
```

1. D1 생성 결과의 `database_id`를 `wrangler.jsonc`에 입력합니다. 버킷 이름을 바꾸었다면 `bucket_name`도 변경합니다.
2. 도메인을 Cloudflare에 연결하고 Worker Custom Domain으로 사용할 주소를 정합니다(예: `devcan.site`). `wrangler.jsonc`에 다음을 추가하거나 대시보드에서 연결합니다.

   ```json
   "routes": [{ "pattern": "devcan.site", "custom_domain": true }]
   ```

3. Zero Trust → Integrations → Identity providers에서 Google을 연결합니다. Google OAuth 클라이언트에 Cloudflare가 안내하는 콜백 주소를 정확히 등록합니다. 개인 Gmail도 사용할 수 있습니다.
4. Access → Applications에 Self-hosted 애플리케이션을 만들고 다음 경로를 **같은 애플리케이션**에 추가합니다.

   - `devcan.site/admin`
   - `devcan.site/admin/*`
   - `devcan.site/admin.html`
   - `devcan.site/api/admin/*`

   Allow 정책은 동아리 관리자 이메일만 허용하고, 로그인 방식은 Google로 지정합니다. 메인 화면, `/api/content`, `/api/config`, `/api/applications`, `/media/*`는 공개 경로입니다.
5. 해당 애플리케이션의 AUD 태그와 팀 도메인으로 `wrangler.jsonc`의 변수를 설정합니다.

   ```json
   "ACCESS_TEAM_DOMAIN": "your-team.cloudflareaccess.com",
   "ACCESS_AUD": "애플리케이션 AUD 태그",
   "ADMIN_EMAILS": "club@gmail.com"
   ```

   여러 관리자는 이메일을 쉼표로 구분합니다. Access 정책과 서버의 `ADMIN_EMAILS` 모두 일치해야 합니다. 서버는 JWT 서명·발급자·대상·만료·이메일을 검증합니다. 이메일 헤더만으로 권한을 인정하지 않습니다.
6. Turnstile 위젯을 만들고 운영 호스트명을 등록합니다. 공개 사이트 키는 `TURNSTILE_SITE_KEY`에 입력하고 비밀 키는 아래 명령으로 등록합니다.

   ```sh
   npx wrangler secret put TURNSTILE_SECRET_KEY
   ```

7. 데이터베이스 초기화 후 배포합니다.

   ```sh
   npm run db:remote
   npm run deploy
   ```

8. 운영 도메인에서 공개 화면·Google 로그인·지원서 제출을 확인한 뒤 기존 GitHub Pages의 도메인 연결을 정리합니다. 기존 배포는 코드를 수정하는 것만으로 바뀌지 않습니다.
9. 운영은 Custom Domain을 사용하고, 설정 후 `workers_dev`를 `false`로 바꿔 기본 배포 주소를 비활성화하는 것을 권장합니다. 기본 주소를 남겨도 관리자 API는 JWT 검증을 통과해야 합니다.

## 관리자 사용

- `/admin`에서 Google 로그인 후 임원진·활동·프로젝트·공지사항·갤러리를 관리합니다.
- 임원진과 갤러리는 파일 선택 후 저장하면 됩니다. 사진은 브라우저에서 긴 변 1920px 이하, WebP로 압축됩니다. 서버는 JPG/PNG/WebP만 허용하고 파일당 2MiB, 업로드 사진 총 2GiB로 제한합니다. R2 버킷은 공개하지 않고 Worker `/media/` 경로로 제공합니다.
- 수정·삭제 후 사용하지 않는 R2 사진은 정리됩니다. 기본 사진은 `assets/images`의 정적 파일이므로 게시물 삭제로 원본 파일이 지워지지는 않습니다.
- 지원서는 관리자만 조회·삭제할 수 있으며 지원 동기와 접수 시간도 표시됩니다. 같은 학번은 D1의 고유 제약으로 중복 접수되지 않습니다. 공개 접수는 Turnstile, 입력 길이 검증, IP별 시간당 20회 시도 제한을 적용합니다. 학교 공용망에서는 여러 지원자가 같은 IP를 쓸 수 있습니다.
- `기본 콘텐츠 추가`는 누락된 초기 항목만 복원합니다. 기존 항목을 덮어쓰지 않으며, 의도적으로 삭제한 초기 항목도 다시 추가됩니다.
- `데이터 내보내기`는 지원서 개인정보를 포함한 JSON 백업입니다. 안전한 위치에 보관하세요. 사진 원본은 포함되지 않으므로 R2를 별도 백업해야 합니다. JSON 가져오기 기능은 제공하지 않습니다.
- 기존 Firestore 운영 데이터가 있다면 초기 샘플과 별개로 이전해야 합니다. 이 변경은 원격 Firebase 데이터를 자동 이전하거나 삭제하지 않습니다.

## 자동 배포

기존 GitHub Pages 워크플로를 Cloudflare 검증·배포 워크플로로 교체했습니다. 처음에는 검증만 실행합니다.

- GitHub Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
- GitHub Variables: `CLOUDFLARE_DEPLOY_ENABLED=true`
- 토큰에는 해당 계정의 Workers Scripts 편집, D1 편집, R2 편집 권한을 부여합니다. Custom Domain 배포에 필요한 도메인 권한도 추가합니다.
- `TURNSTILE_SECRET_KEY`는 Cloudflare Worker Secret에 보관합니다. 저장소나 브라우저 JS에 넣지 않습니다.
- Access와 Turnstile 설정 및 첫 수동 배포 확인 후 자동 배포를 활성화하세요.
- main push 시 검사 → 테스트 → 원격 마이그레이션 → 배포 순서입니다.

## 검증

```sh
npm run check
npm test
npm run build
npx wrangler deploy --dry-run
```

테스트는 격리된 로컬 D1·R2에서 인증 차단, CRUD, 이미지 업로드·교체·삭제, 빈 컬렉션, 지원서 중복·검증·개인정보 접근 차단을 확인합니다. 실제 Google OAuth·Access 정책·Turnstile 운영 키·과금은 운영 계정에서 확인해야 합니다.

## 인계

1. 동아리 Google 계정의 복구 이메일·전화번호·2단계 인증을 인계합니다. Cloudflare 계정은 별도로 생성된 계정이므로 실제 로그인을 확인합니다.
2. Cloudflare 결제수단을 후임자 카드로 교체하고 기존 카드는 삭제합니다. 미결제·처리 중 청구가 있으면 정산 후 삭제합니다. 청구 연락처와 사용량 알림도 변경합니다.
3. 도메인 등록기관 계정·자동 갱신 결제수단·갱신일을 확인합니다. 도메인 등록기관이 Cloudflare가 아니라면 별도 인계합니다.
4. GitHub 저장소 소유권·관리권한·배포 토큰을 인계합니다. Google 계정만으로 GitHub 권한까지 이전되지는 않습니다.
5. 관리자 이메일을 바꾸면 Access 정책과 `ADMIN_EMAILS`를 함께 갱신합니다. Google OAuth 프로젝트 관리권한도 확인합니다.
6. 콘텐츠·지원서 JSON과 R2 사진을 백업하고 새 담당자가 로그인·업로드·지원서 조회를 확인합니다.

R2는 무료 제공량이 있는 종량제입니다. 사진 용량 제한은 저장량을 제한하지만 읽기 요청 등의 비용까지 차단하는 과금 상한은 아닙니다. Cloudflare에서 사용량 알림을 설정하고 정기적으로 확인하세요.
