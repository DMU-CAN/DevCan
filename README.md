# CAN 동아리 웹사이트

현재 운영 구성은 아래 **GitHub Pages + Decap CMS** 절을 참고하세요. 사진·포트폴리오·임원진·하단 정보는 Git에 저장하고, 모집 안내·접수 상태·지원서는 별도 `devcan-intake` Worker와 D1을 사용합니다. 앞부분의 D1/R2·Cloudflare Access 설명은 기존 홈페이지 Worker 빌드용입니다.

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

## GitHub Pages + Decap CMS (Git 저장소 기반 운영)

### 사전 점검 및 구조

- 작업 기준 브랜치: `main`, 원격 저장소: `DMU-CAN/DevCan`.
- 프레임워크 없는 HTML/CSS/ES Modules와 `scripts/build.mjs`를 사용하며 출력은 `dist/`입니다.
- 기존 `.github/workflows/deploy.yml`은 Cloudflare Workers 배포입니다. 기존 base 설정은 없었습니다.
- 기존 관리자는 `admin.html` + `js/admin.js`이며 `/api/admin/*` → D1/R2에 저장합니다. `activities`는 주요 활동 소개이고, 활동 사진은 `gallery`, 포트폴리오는 `projects`입니다.
- 기존 `npm run build`, Worker 및 관리자 API는 유지됩니다. **Pages는 `npm run build:pages`로 빌드**하며, 이 결과만 Pages에 올립니다. 두 빌드는 같은 `dist/`를 사용하므로 마지막 빌드 결과를 확인하세요.

### 경로와 데이터

- 기본 Pages 주소: `https://dmu-can.github.io/DevCan/`.
- 별도 관리자 UI: `/DevCan/admin/`. `/DevCan/admin.html`은 이 화면으로 이동합니다. Decap 기본 화면은 `/DevCan/admin/decap.html`에서 추가 도구로 사용할 수 있습니다.
- 설정 원본: `public/admin/config.yml`; Pages 산출물: `dist/admin/config.yml`.
- CMS `activities` → `content/gallery/*.json` → 기존 `galleryGrid`.
- CMS `portfolio` → `content/projects/*.json` → 기존 `projectsGrid`.
- 활동 사진의 `thumbnail`은 Decap 카드형 목록의 대표 이미지입니다. `public/admin/cms.js`가 저장할 때 같은 값을 기존 `imageUrl`에도 반영하므로 홈페이지와 카드 이미지가 함께 변경됩니다. 포트폴리오 카드 역시 선택 필드 `thumbnail`이 등록된 글에 이미지를 표시합니다.
- 기존 기본 데이터의 사진 8건과 프로젝트 6건을 JSON으로 이관했습니다. 새 글 추가·수정·삭제는 다음 빌드에서 자동 반영됩니다. 빈 컬렉션도 그대로 빈 목록을 표시하며 더미 데이터로 복원하지 않습니다.
- 기존 필드와 타입을 유지했습니다. `desc`는 요약/설명, `team`은 팀·인원·역할입니다. 선택 필드 `images`, `period`, `thumbnail`, `link`, `body`를 추가했습니다. 본문은 일반 텍스트이며 줄바꿈을 보존하고 HTML은 이스케이프합니다.
- 상세 경로는 `/DevCan/activities/<파일명>/`, `/DevCan/portfolio/<파일명>/`이며 기존 카드에서 접근합니다. 각각의 목록 경로도 제공합니다.
- `media_folder: assets/images`는 기존 사진과 신규 업로드를 함께 관리하는 저장소 경로입니다. `public_folder`는 기본 `/DevCan/assets/images`입니다. JSON에는 이 공개 경로를 저장해 관리자에서도 이미지가 표시되도록 합니다. 빌드는 배포 base를 반영하며 이미지 파일 누락은 빌드를 실패시킵니다.
- 커스텀 도메인에서는 GitHub Actions 변수 `PAGES_BASE_PATH=/`로 설정하세요. 기본 프로젝트 배포에서는 `/DevCan/`입니다. 경로 변경 시 JSON 이미지 경로는 자동 정규화됩니다(기본 `/DevCan/` 및 저장소 상대 `assets/` 지원). 다른 사용자 정의 base 사이에서 이전할 때는 저장된 이미지 접두사도 수정하세요.
- 임원진은 `content/members/*.json`, 하단 연락처·SNS·소개·제작자 문구는 `content/settings/site.json`에서 읽습니다. 기존 임원진 6명과 하단 정보를 이관했습니다. 주요 활동 소개·공지는 기존 정적 데이터를 유지합니다.
- 활동 사진과 포트폴리오는 대표 이미지 뒤에 `images` 배열의 사진을 순서대로 보여줍니다. 목록·상세 페이지에서 좌우 화살표, 사진 번호·선택 점, 키보드 방향키, 모바일 스와이프를 지원합니다. 한 장일 때는 넘기기 버튼을 표시하지 않습니다. 자동 재생은 없습니다.
- GitHub Pages의 지원서는 별도 `https://devcan-intake.dmu-can-1988.workers.dev` API에 제출합니다. 지원서 개인정보는 Git·정적 빌드·공개 콘텐츠 JSON에 넣지 않습니다.

### 별도 관리자 UI와 Decap 기능 연결

`public/admin/index.html`, `app.css`, `app.js`가 화면을 담당합니다. `decap-runtime.js`가 설치된 Decap 모듈을 만들고 `decap-adapter.js`가 화면 동작을 연결합니다. GitHub API 클라이언트와 OAuth 흐름을 별도로 구현하지 않습니다.

| 관리자 UI | 재사용하는 Decap 기능 |
| --- | --- |
| GitHub 로그인 | `decap-cms-lib-auth`의 `NetlifyAuthenticator` → 기존 Cloudflare 프록시, `GitHubBackend.authenticate` |
| 기존 로그인 복원·로그아웃 | `GitHubBackend.restoreUser` / `logout`, Decap의 기존 `decap-cms-user` 세션 형식 |
| 사진·프로젝트 목록 | `GitHubBackend.allEntriesByFolder` |
| 미디어 선택·미리보기 | `GitHubBackend.getMedia` / `getMediaFile` |
| 글과 새 사진 저장 | `GitHubBackend.persistEntry`에 JSON과 이미지 자산을 함께 전달 |
| 글 삭제 | `GitHubBackend.deleteFiles`에 해당 JSON 경로만 전달 |

- 컬렉션과 필드는 기존 `config.yml` 하나로 관리합니다. 빌드가 같은 설정에서 `settings.json`과 브라우저용 JS 번들을 생성합니다. Secret은 포함하지 않습니다.
- 홈페이지와 관리자 HTML은 JS·CSS의 내용 해시를 버전 주소로 붙여 이전 접수 코드나 화면이 브라우저 캐시에 남는 것을 방지합니다. 공개 콘텐츠 JSON도 새로 조회합니다.
- Decap GitHub 백엔드 `3.10.0`, 인증 모듈 `3.4.0`을 고정했습니다. 기본 UI 전체를 대체하는 별도 UI이므로 버전 업데이트 시 어댑터 테스트와 실제 브라우저 연동을 확인하세요.
- 목록은 썸네일 카드·검색·분류를 제공합니다. 편집은 커뮤니티 글쓰기처럼 제목 → 본문 → 사진 첨부 → 등록 순서이며, 표시 순서·카드 크기 등은 추가 설정에 접어둡니다. 프로젝트 요약을 비우면 본문에서 자동 생성합니다. 활동 사진·포트폴리오 모두 여러 파일 선택, 드래그 업로드, 대표 사진 변경, 사진 순서 조정, 갤러리 미리보기, 이미지 제외를 지원합니다. 사진은 최대 1920px WebP, 파일당 2MiB, 게시물당 최대 20장입니다. 임원 프로필은 사진 한 장을 사용합니다.
- 사진은 저장 전까지 업로드하지 않고, 저장 시 Decap이 글과 새 사진을 한 커밋으로 처리합니다. 글 삭제나 사진 제외 시 공유될 수 있는 사진 원본은 저장소에 유지합니다.
- 편집 중 같은 글의 원본이 바뀌면 저장·삭제를 중단하고 새로고침을 안내합니다. 이후에 발생한 동시 커밋 충돌도 Decap의 일반 브랜치 갱신 정책을 따르며 강제로 덮어쓰지 않습니다.
- 로그인 정보는 Decap 기본 화면과 동일하게 브라우저 localStorage에 보관합니다. 공용 PC에서는 로그아웃하세요. 화면은 설치된 Decap 라이브러리를 정적 번들로 제공하며 기본 관리자 화면에는 외부 CDN 스크립트를 로드하지 않습니다.
- 포트폴리오 `icon` 등 기존 필드는 설정의 기본값 또는 기존 글의 값을 보존합니다. 새 화면에서 불러온 알 수 없는 추가 필드도 저장 시 보존합니다.

### 인증: 별도 Cloudflare OAuth Worker

홈페이지·관리자는 GitHub Pages, 콘텐츠·사진은 GitHub 저장소에 둡니다. 로그인만 `oauth/index.js` Worker가 처리합니다. `backend.name: github`와 `branch: main`을 유지합니다. Netlify 계정이나 `DECAP_SITE_DOMAIN`은 사용하지 않습니다.

1. 로컬 터미널에서 `npx wrangler login`을 실행하고 브라우저에서 동아리 Cloudflare 계정으로 승인합니다.
2. `npm run deploy:oauth`로 **`oauth/wrangler.jsonc`**의 `devcan-cms-oauth`를 배포하고 출력된 `https://devcan-cms-oauth.<계정>.workers.dev` 주소를 확인합니다. 이때 아직 Secret이 없어 `/auth`는 503을 반환하는 것이 정상입니다. 홈페이지용 루트 `wrangler.jsonc`로 배포하지 마세요. D1/R2/정적 파일 바인딩은 필요하지 않습니다.
3. [GitHub OAuth 앱 생성](https://github.com/settings/applications/new): 이름 `DevCan CMS`, Homepage URL `https://dmu-can.github.io/DevCan/`, callback URL **`https://devcan-cms-oauth.<계정>.workers.dev/callback`**으로 등록합니다. 기존 앱을 재사용하면 callback을 이 주소로 바꿉니다.
4. 아래 명령을 각각 실행하고 프롬프트에 실제 값을 입력합니다. Client Secret은 채팅·저장소·Actions 변수에 넣지 않습니다.

   ```sh
   npx wrangler secret put GITHUB_CLIENT_ID --config oauth/wrangler.jsonc
   npx wrangler secret put GITHUB_CLIENT_SECRET --config oauth/wrangler.jsonc
   ```

5. 실제 배포 주소는 `https://devcan-cms-oauth.dmu-can-1988.workers.dev`이며 기본 config와 Actions 변수 `DECAP_OAUTH_URL`에 반영했습니다. GitHub OAuth callback은 **`https://devcan-cms-oauth.dmu-can-1988.workers.dev/callback`**을 사용합니다. 다른 Worker로 이전하면 이 변수도 변경합니다. 로컬 빌드 역시 동일한 환경 변수로 주소를 덮어쓸 수 있습니다.
6. 허용 관리자 origin은 `oauth/wrangler.jsonc`의 `CMS_ORIGIN=https://dmu-can.github.io`입니다. 커스텀 도메인으로 옮기면 이 값도 변경 후 재배포합니다. origin에는 `/DevCan/` 같은 경로를 넣지 않습니다. 기본 Workers URL에서 Secure/HttpOnly/SameSite=Lax 쿠키를 사용하므로 동일 브라우저에서 로그인 시작부터 콜백까지 완료해야 합니다.
7. Pages Source는 **GitHub Actions**로 확인했고 `PAGES_BASE_PATH=/DevCan/`도 등록했습니다. 편집자는 저장소 쓰기 권한과 조직 OAuth 앱 승인이 필요합니다. 현재 `higashiaka` 계정에는 관리자 권한이 있고 main 보호 규칙은 없습니다. 권한은 자동 확대하지 않았습니다. 프록시는 현재 공개 저장소에 맞춰 `public_repo` scope를 요청합니다. 비공개 저장소로 전환할 때는 scope와 운영 정책을 검토하세요.
8. 변경 코드를 main에 반영하고 `/DevCan/admin/`에서 로그인·업로드·추가·수정·삭제와 Actions 재배포를 확인합니다. 테스트는 GitHub 토큰 교환을 모의하며 실제 계정 인증은 별도 검증해야 합니다.

프록시 검증: `npm run test:oauth`, `npx wrangler deploy --config oauth/wrangler.jsonc --dry-run`.
기존 홈페이지 Worker 배포는 `CLOUDFLARE_DEPLOY_ENABLED=true`일 때만 별도로 실행됩니다. OAuth Worker에는 이 변수를 활성화할 필요가 없습니다. 기존 Custom Domain/DNS 이전은 별도 작업입니다.

공식 연동 규약: [Decap OAuth proxy](https://decapcms.org/docs/backends-overview/#using-github-with-an-oauth-proxy).

### 모집 안내·상태와 온라인 접수

- 관리자 메뉴 **모집 안내·상태**에서 제목·모집 내용·기간·지원 자격·전형 절차·회비·정보 제공 안내를 수정하고, 모집중/모집 완료를 선택해 저장합니다. 이 설정은 D1에 저장되므로 홈페이지 재배포 없이 바로 반영됩니다. **초기 상태는 모집 완료(마감)**이며 관리자에서 실제 모집 내용을 확인한 후 모집중으로 변경하세요.
- **온라인 지원서** 메뉴는 지원자 이름·학번·학과·연락처·관심 분야·지원 동기·접수 시각·지원 당시 모집 제목을 보여줍니다. 50건씩 조회하며 이전 지원서를 더 불러올 수 있습니다. 공개 콘텐츠 내보내기에 지원서는 포함하지 않습니다.
- 인증은 별도 로그인을 만들지 않고 Decap의 GitHub 토큰을 사용합니다. `intake/index.js`가 GitHub에 토큰과 해당 저장소 쓰기 권한을 매 요청 검증합니다. CORS는 실제 홈페이지 origin만 허용하고 관리자 응답은 캐시하지 않습니다.
- 공개 접수는 모집중에만 허용합니다. 서버에서 Turnstile의 성공·hostname·action을 확인하고, 정보 제공 동의·입력 길이·학번·전화번호를 검증합니다. 같은 학번의 중복 접수와 IP별 시간당 20회 초과 시도를 막습니다. 검증 도중 마감되어도 DB 삽입 시 상태를 다시 확인합니다.
- 접수 Worker 설정은 `intake/wrangler.jsonc`, DB 스키마는 `intake/migrations/`, 봇 방지 Secret은 해당 Worker의 `TURNSTILE_SECRET_KEY`입니다. Site key는 공개 설정입니다. OAuth 프록시나 기존 D1/R2 홈페이지 Worker와 별도 배포입니다.
- DB `devcan-applications`와 Turnstile 위젯 `DevCan applications`는 구성 및 배포했습니다. 코드 수정 시 `npm run deploy:intake`, 스키마 추가 시 `npx wrangler d1 migrations apply DB --remote --config intake/wrangler.jsonc`를 사용합니다. 이미 적용한 마이그레이션 파일은 수정하지 않고 새 파일을 추가하세요.
- `public/admin/config.yml`의 `applications_api`가 관리자와 홈페이지의 접수 API 주소입니다. 도메인 이전 시 접수 Worker의 `SITE_ORIGIN`, Turnstile 허용 도메인, OAuth Worker의 `CMS_ORIGIN`을 함께 맞춥니다.
- 지원서는 D1에서 별도 보관·백업하고 동아리의 보관·삭제 기준에 따라 관리하세요. 기존 홈페이지 Worker DB의 지원서는 새 DB에 자동 이관되지 않습니다.

### 로컬 검증

```sh
npm ci
npm run build:pages
npm run test:admin
npm run test:intake
node --test tests/pages/build.test.mjs
```

`dist/`를 정적 서버로 제공해 확인합니다. 기본 base `/DevCan/`를 그대로 시험하려면 `dist`를 서버의 `/DevCan/` 아래에 마운트하세요. 루트 경로 테스트는 PowerShell에서 `$env:BASE_PATH='/'; npm run build:pages; node --test tests/pages/build.test.mjs`로 빌드합니다. 이후 `Remove-Item Env:BASE_PATH`로 초기화합니다.
