# 사라마라 · 캠핑 플래너

친구들과 **살까 말까** 투표하고, 캠핑 일정·사이트 자리·장보기까지 한 화면에서 정리하는 정적 웹앱입니다. 빌드 없이 `index.html` 하나로 동작하고, 데이터는 기본적으로 브라우저(localStorage)에 저장됩니다.

## 구성

```
index.html                      앱 전체 (HTML + CSS + JS)
assets/fonts/PretendardVariable.woff2
assets/share.png                카톡 공유 카드 기본 이미지
assets/icon.svg                  파비콘
saramara_supabase.sql           (선택) 실시간 공유용 스키마
cloudflare-worker.js            (선택) 사진·상품명 AI 분석 Worker — Gemini 키를 Secret에 숨김
```

## 화면

- **🏠 홈** — 앱에 들어오면 큰 아이콘 카드 두 개(`🛍️ 사라마라`, `🏕️ 캠핑 플래너`)만 있는 심플한 화면. 카드를 누르면 해당 기능으로 들어가고, 상단 탭(🏠/🛍️/🏕️)이나 왼쪽 로고(홈)로 언제든 돌아옵니다. `?poll=<id>` · `?camp=<id>` 공유 링크로 열면 홈을 건너뛰고 그 투표/일정이 바로 펼쳐집니다.
- **🛍️ 사라마라** — 상품 사진(📷 카메라 / 🖼️ 앨범)과 상품명을 넣고 AI 분석으로 가격·장단점·한 줄 판정을 채운 뒤 투표를 만들고, `?poll=<id>` 링크로 공유. 로그인 없이 브라우저마다 한 표(다시 누르면 취소), 한 줄 이유 등록. 아직 투표가 없으면 “아직 등록된 투표가 없어요”와 `+ 새 투표 만들기` 버튼만 보입니다.
- **🏕️ 캠핑 플래너** — 제목·날짜·캠핑장·D-day, 체크인/아웃 일정, 사이트 자리 최대 4개(번호·구역·태그), 메뉴, 장보기/준비물 체크리스트. 장보기 목록을 바로 투표로 보내고, 일정을 카톡으로 공유. 일정이 없으면 “아직 캠핑 일정이 없어요”와 일정/사이트/메뉴/준비물 버튼이 바로 동작합니다.
- **⚙️ 설정** — Supabase URL·anon key, AI Worker 주소(사라마라 공용 주소가 기본값으로 들어 있음), Gemini API 키(개인용), 카카오 JavaScript 키, 공유 코드.

데이터는 저장 키 `v2`(`saramara.polls.v2`, `saramara.plan.v2`)에 저장합니다. 예전 `v1`에 남아 있던 데모 투표·캠핑 데이터는 첫 실행 때 한 번 지워지고 빈 상태로 시작하며, 설정(`cfg`)은 그대로 이어집니다.

## 배포

정적 파일이므로 그대로 올리면 됩니다.

- **GitHub Pages**: 저장소 `main` 브랜치 루트에 이 파일들을 두고 Settings → Pages → Branch `main` / `/ (root)`.
- **Cloudflare Pages**: `saramara-app` 폴더(또는 zip)를 업로드. 빌드 명령 없이 출력 디렉터리 `/`로 지정.

## 실시간 공유 (선택)

1. supabase.com → **New project** (무료)
2. **SQL Editor** 에 `saramara_supabase.sql` 내용을 붙여넣고 **Run**
3. **Project Settings → API** 의 `Project URL` 과 `anon public` 키(신형 프로젝트는 `Publishable key`, `sb_publishable_…`)를 앱 ⚙️ 설정에 넣고 **연결하기**
   - Data API 화면에서 복사한 주소에 `/rest/v1/…`이 붙어 있어도 자동으로 떼고 연결합니다. (`https://xxxx.supabase.co/rest/v1` → `https://xxxx.supabase.co`)
4. **공유 코드 복사** → 카톡으로 친구에게. 공유 링크(`?poll=…`, `?camp=…`)에도 설정 코드가 함께 붙어, 링크만 열면 바로 연결됩니다.

연결하지 않아도 모든 기능이 이 기기에서 동작합니다.

> anon key와 publishable key는 공개되어도 되는 키입니다. 스키마는 링크를 아는 지인끼리 쓰는 것을 전제로 anon 읽기/쓰기를 허용합니다. 민감한 정보는 올리지 마세요.

## AI 자동 분석

**상품명과 사진은 필수**입니다. 둘 다 넣고 `✨ AI 장단점 분석`을 누르면 **가격·장점 2개·단점 2개·한 줄 판정**을 채워 줍니다. 이미 직접 적은 칸은 덮어쓰지 않습니다.

동작 순서

1. **Worker 주소가 있으면**(설정에 미리 채워진 공용 주소, 또는 직접 넣은 내 Worker 주소) → Worker가 Gemini를 서버에서 호출해 결과만 돌려줍니다. 브라우저에는 Gemini 키가 없어도 됩니다. 설정에서 주소를 비우면 이 경로는 꺼집니다.
2. Worker 주소가 없고 **⚙️ 설정에 개인 Gemini 키가 있으면** → 브라우저가 직접 Gemini를 호출합니다.

- 사진은 브라우저에서 긴 변 1000px JPEG로 줄여 전송합니다.
- 400 응답이 **키 문제(`API_KEY_INVALID` / `API key not valid`)일 때만** “키가 올바르지 않아요”로 안내하고, 그 외 400(이미지 형식·크기 등)은 **이미지를 빼고 한 번 더 시도**한 뒤 실제 원인을 보여 줍니다.
- 분석할 재료가 하나도 없으면(상품명도 사진도 없이 막힌 링크만 온 경우) Worker가 **HTTP 422**로 `스마트스토어·쿠팡처럼 자동 읽기가 막힌 링크예요 · 상품 캡처 사진이나 상품명을 같이 넣어 주세요`를 돌려주고, 앱은 그 문구를 그대로 보여 줍니다.
- Worker는 Gemini 모델을 `cloudflare-worker.js` 상단 `MODELS` 순서로 시도하고, 404·5xx·연결 실패는 300ms 뒤 한 번 더 시도합니다. 모두 실패하면 **실패한 모델 이름과 Google이 준 에러 문구**를 그대로 메시지에 담아 돌려줍니다.
- 모델 이름이 바뀌었는지 확인할 때는 Worker의 `GET /models` — 지금 실제로 쓸 수 있는 모델 목록과 `MODELS` 중 맞는 것이 무엇인지 보여 줍니다.

### Worker로 단톡방 친구들과 키 없이 함께 쓰기 (기본 설정됨)

Gemini 키를 페이지에 넣으면 소스가 공개되어 키가 그대로 노출됩니다. 그래서 키는 **Cloudflare Worker의 Secret**에 두고, 페이지에는 Worker 주소만 넣습니다. 앱에는 사라마라 공용 Worker 주소가 **기본값으로 이미 채워져 있어서** 설정을 건드리지 않아도 AI 분석이 바로 됩니다. 내 Worker를 따로 쓰고 싶을 때만 아래를 따라 하세요.

1. dash.cloudflare.com → **Workers & Pages → Create → Worker**
2. `cloudflare-worker.js` 내용을 붙여넣고 **Deploy**
3. Worker → **Settings → Variables and Secrets** → **Secret** 추가
   - 이름 `GEMINI_API_KEY`, 값 aistudio.google.com에서 발급한 키
4. 나온 주소(`https://이름.계정.workers.dev`)를 앱 ⚙️ 설정 → **🤖 AI 분석 Worker 주소**에 덮어쓰기 (기본값을 지우면 AI 분석이 꺼지고, 다시 입력하면 켜집니다)
5. **공유 코드 복사** → 카톡방에 보내면 친구 폰에도 Worker 주소가 들어가 **각자 키 없이** AI 분석을 같이 씁니다. 공유 링크(`?poll=…`, `?camp=…`)에도 함께 붙습니다.

Worker API

- `POST /analyze` ← `{ name, price, listPrice, imageBase64, mimeType }` (+ 예전 호환용 `url`, `image`) → `{ name, price, image, pros:[2], cons:[2], verdict }`
- `GET /?url=<페이지주소>` → `{title, description, image, price}` — 앱에서는 쓰지 않는 서버용 링크 읽기(막는 사이트는 실패)
- `OPTIONS` → CORS preflight, `GET /` → 상태 확인
- `GEMINI_API_KEY`가 없으면 `POST /analyze`는 500과 `GEMINI_API_KEY 환경변수가 설정되지 않았습니다`를 돌려줍니다.

> Worker 주소는 비밀 키가 아닌 공개 엔드포인트입니다. 주소를 아는 사람은 누구나 분석을 요청할 수 있고 그만큼 Gemini 무료 할당량이 함께 쓰입니다(지인 단톡방 용도). Gemini 개인 키는 **공유 코드·공유 링크에 절대 담기지 않습니다**.

## 카톡 공유 (선택)

카카오 JavaScript 키를 넣으면 `Kakao.Share.sendDefault` 피드 카드로 공유합니다. [developers.kakao.com] 앱 설정 → 플랫폼에 배포 도메인을 등록해야 카드가 표시됩니다. 키가 없으면 휴대폰 공유 시트(`navigator.share`)를 쓰고, 그것도 없으면 링크를 클립보드에 복사합니다.

## 개인정보

- 앱 코드에는 사용자 개인정보나 API 키가 들어 있지 않습니다.
- Gemini 키는 ① Worker Secret(권장) 또는 ② ⚙️ 설정의 개인 키 중 하나입니다. 개인 키는 그 브라우저(localStorage)에만 저장되고 공유 코드·공유 링크에 담기지 않습니다.
- 공유 코드에는 Supabase URL·anon key(공개되어도 되는 키)와 Worker 주소만 담깁니다.
- 투표 사진은 올릴 때 브라우저에서 긴 변 1000px·JPEG로 줄여 저장합니다.
