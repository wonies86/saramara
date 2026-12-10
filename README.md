# 사라마라 · 캠핑 플래너

친구들과 **살까 말까** 투표하고, 캠핑 일정·사이트 자리·장보기까지 한 화면에서 정리하는 정적 웹앱입니다. 빌드 없이 `index.html` 하나로 동작하고, 데이터는 기본적으로 브라우저(localStorage)에 저장됩니다.

## 구성

```
index.html                      앱 전체 (HTML + CSS + JS)
assets/fonts/PretendardVariable.woff2
assets/demo-product.jpg         데모 상품 사진
assets/share.png                카톡 공유 카드 기본 이미지
assets/icon.svg                  파비콘
saramara_supabase.sql           (선택) 실시간 공유용 스키마
cloudflare-worker.js            (선택) 링크 정보 프록시 — Cloudflare Worker에 붙여넣기
```

## 화면

- **🛍️ 사라마라** — 상품 링크·사진·가격·장단점·AI 한 줄 판정으로 투표를 만들고, `?poll=<id>` 링크로 공유. 로그인 없이 브라우저마다 한 표(다시 누르면 취소), 한 줄 이유 등록.
- **🏕️ 캠핑 플래너** — 제목·날짜·캠핑장·D-day, 체크인/아웃 일정, 사이트 자리 최대 4개(번호·구역·태그), 메뉴, 장보기/준비물 체크리스트. 장보기 목록을 바로 투표로 보내고, 일정을 카톡으로 공유.
- **⚙️ 설정** — Supabase URL·anon key, Gemini API 키, 카카오 JavaScript 키, 공유 코드.

## 배포

정적 파일이므로 그대로 올리면 됩니다.

- **GitHub Pages**: 저장소 `main` 브랜치 루트에 이 파일들을 두고 Settings → Pages → Branch `main` / `/ (root)`.
- **Cloudflare Pages**: `saramara-app` 폴더(또는 zip)를 업로드. 빌드 명령 없이 출력 디렉터리 `/`로 지정.

## 실시간 공유 (선택)

1. supabase.com → **New project** (무료)
2. **SQL Editor** 에 `saramara_supabase.sql` 내용을 붙여넣고 **Run**
3. **Project Settings → API** 의 `Project URL` 과 `anon public` 키를 앱 ⚙️ 설정에 넣고 **연결하기**
4. **공유 코드 복사** → 카톡으로 친구에게. 공유 링크(`?poll=…`, `?camp=…`)에도 설정 코드가 함께 붙어, 링크만 열면 바로 연결됩니다.

연결하지 않아도 모든 기능이 이 기기에서 동작합니다.

> anon key는 공개되어도 되는 키입니다. 스키마는 링크를 아는 지인끼리 쓰는 것을 전제로 anon 읽기/쓰기를 허용합니다. 민감한 정보는 올리지 마세요.

## AI 자동 분석 (선택)

⚙️ 설정에 본인의 Gemini API 키를 넣으면 `✨ AI 장단점 분석`이 브라우저에서 Gemini Flash를 호출해 **상품명·가격·장점 2개·단점 2개·한 줄 판정**을 채워 줍니다. 키는 그 브라우저에만 저장되고 다른 곳으로 전송되지 않습니다.

- **사진만 올려도** 상품을 알아보고 빈 칸을 채웁니다.
- **링크만 넣어도** 페이지 제목·대표 이미지·설명을 읽어와 상품명·사진을 채우고, 그 정보로 분석합니다.
- 이미 직접 적은 칸은 덮어쓰지 않습니다.
- 링크를 못 읽는 사이트(쿠팡 등 봇 차단)는 지어내지 않고 "링크 사이트가 막혀 있어요 · 상품 캡처 사진이나 상품명을 같이 넣어 주세요"라고 알려 줍니다.

### 링크 정보 프록시 (선택)

링크 정보는 ① ⚙️ 설정의 **프록시 주소**(있을 때) → ② 공개 메타데이터 API `api.microlink.io` 순서로 시도합니다. 쿠팡처럼 막힌 사이트는 직접 만든 Worker가 더 잘 읽습니다.

1. dash.cloudflare.com → **Workers & Pages → Create → Worker**
2. `cloudflare-worker.js` 내용을 붙여넣고 **Deploy**
3. 나온 주소(`https://이름.계정.workers.dev`)를 앱 ⚙️ 설정 → **링크 정보 프록시**에 입력

Worker는 `GET ?url=<페이지주소>` 를 받아 `{title, description, image, price}` JSON을 돌려줍니다(CORS 허용).

## 카톡 공유 (선택)

카카오 JavaScript 키를 넣으면 `Kakao.Share.sendDefault` 피드 카드로 공유합니다. [developers.kakao.com] 앱 설정 → 플랫폼에 배포 도메인을 등록해야 카드가 표시됩니다. 키가 없으면 휴대폰 공유 시트(`navigator.share`)를 쓰고, 그것도 없으면 링크를 클립보드에 복사합니다.

## 개인정보

- 앱 코드에는 사용자 개인정보나 API 키가 들어 있지 않습니다. 키는 사용자가 설정 화면에서 넣고 브라우저에만 저장됩니다.
- 투표 사진은 올릴 때 브라우저에서 긴 변 1000px·JPEG로 줄여 저장합니다.
