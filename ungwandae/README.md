# 운관대AI

질문하면 운항관제대 대기실의 가상 캐릭터 6명 중 딱 맞는 한 명이 답하는 AI 채팅.

- 화면: `public/index.html` (Claude·ChatGPT 같은 채팅형 UI, 대화 기록은 브라우저에만 저장)
- 서버: `worker.js` (Cloudflare Worker, `/api/chat`을 Claude API로 중계)
- 모델: `claude-haiku-5-5` (가장 저렴한 Claude 모델). 한 번의 호출로 캐릭터 선택 + 답변.
- 비용 제한: 답변 최대 700토큰, 최근 메시지 12개만 전송, 질문 2,000자 제한, IP당 분당 12회.

## 배포 (Cloudflare)

```bash
cd ungwandae
npx wrangler login
npx wrangler secret put ANTHROPIC_API_KEY   # console.anthropic.com에서 만든 키 붙여넣기
npx wrangler deploy                          # → https://ungwandae.<계정>.workers.dev
```

bandal.app 네임서버가 Cloudflare로 옮겨진 뒤 `wrangler.jsonc`의 `routes` 주석을 풀고 다시 배포하면
`https://bandal.app/ungwandae/`에 붙는다. 키가 없으면 화면은 뜨고 채팅만 "AI가 연결되지 않았어요"라고 안내한다.

## 테스트

```bash
npm test                 # Worker 테스트 (가짜 Claude API 사용)
node test/dev-server.mjs # http://127.0.0.1:8787/ 에서 화면 확인 (가짜 응답)
```
