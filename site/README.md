# bandal.app 사이트 (Cloudflare Worker `bandal-site`)

2026-12-14에 OpenAI Sites 호스팅에서 본인 Cloudflare 계정으로 옮긴 사이트 전체.

- `worker.js` — 진입점. `oai-*` 신원 헤더 제거 → 운관대AI API(서비스 바인딩 `ungwandae`) → 나머지는 `../hosting/worker.mjs` 규칙 그대로.
- `home/` — 홈페이지 (v12, 달빛 유리 디자인).
- `mirror/` — 이전 당일 공개 사이트에서 받아 둔 사본(`manifest.json` + `f/번호`). 저장소의 `assetdist/`보다 새 파일이 여기 있다.
- `assemble.mjs` — `public/`을 조립: assetdist → LabVium 빌드 → mirror → 글꼴 → 운관대AI → 홈.

## 배포 (Cloudflare Workers Builds, 루트 디렉터리 `/site`)

- Build command: `npm run build` (LabVium을 `frontend/`에서 빌드한 뒤 `public/` 조립)
- Deploy command: `npx wrangler deploy`

## 이전하면서 달라진 점

- 계정 로그인(예전 ChatGPT 로그인)과 클라우드 저장(D1/R2)은 연결돼 있지 않다. LabVium·Finance·모아흐름은 브라우저 저장으로 동작하고, 로그인 버튼은 안내 페이지로 간다.
- 운관대AI는 `../ungwandae/`의 새 버전(Claude Haiku 5.5)으로 교체. 예전 답변 검토 페이지와 아이디어 제안 기능은 옮기지 않았다.

## 도메인 연결 기록 (2026-12-14)

- Cloudflare 영역 `bandal.app`에 Worker 사용자 지정 도메인 `bandal.app`, `www.bandal.app` 연결(`www`는 Worker가 루트로 308 이동).
- 네임서버: `jen.ns.cloudflare.com`, `rick.ns.cloudflare.com` (등록업체 Dynadot에서 지정).
- 연결 전에 지운 예전 호스팅(OpenAI Sites) A 기록: `162.159.143.30`, `172.66.3.26`. 되돌리려면 이 두 값을 DNS only A 기록으로 다시 만들면 된다.
- 메일용 MX·SPF·DMARC 기록은 그대로 유지.
