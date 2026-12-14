// bandal.app — Cloudflare Worker (사이트 전체)
// 기존 hosting/worker.mjs의 경로 규칙(LabVium SPA, finance, moaflow, 디렉터리 index)을 그대로 쓰고,
// 그 앞에서 (1) 신원 헤더 제거, (2) 운관대AI API, (3) 예전 ChatGPT 로그인 경로 안내를 처리한다.
import legacy from "../hosting/worker.mjs";
import ungwandae from "../ungwandae/worker.js";

// OpenAI Sites에서는 플랫폼이 로그인한 사용자를 oai-* 헤더로 넘겨줬다. 여기에는 그 플랫폼이 없으므로
// 바깥에서 들어온 같은 이름의 헤더는 전부 지운다. (지우지 않으면 아무나 남의 계정인 척할 수 있다.)
function withoutIdentity(request) {
  const headers = new Headers(request.headers);
  for (const name of [...headers.keys()]) if (name.toLowerCase().startsWith("oai-")) headers.delete(name);
  return new Request(request, { headers });
}

function signInNotice(url) {
  let back = url.searchParams.get("return_to") || "/";
  if (!/^\/[A-Za-z0-9_\-/]*$/.test(back)) back = "/"; // 같은 사이트 안 경로만
  const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>로그인 준비 중 | BANDAL STUDIO</title><meta name="robots" content="noindex">
<link rel="stylesheet" href="/fonts/pretendard/pretendardvariable-dynamic-subset.css">
<style>body{margin:0;min-height:100svh;display:grid;place-items:center;background:linear-gradient(180deg,#0D1130,#262B66 70%,#553673);color:#F4F1E8;font-family:"Pretendard Variable",Pretendard,sans-serif;line-height:1.7;padding:24px}
main{max-width:460px;padding:36px;border-radius:28px;background:rgba(22,26,66,.5);border:1px solid rgba(255,255,255,.2);backdrop-filter:blur(24px)}
h1{font-size:26px;letter-spacing:-.03em;margin:0 0 12px;color:#F3EBD3}p{margin:0 0 22px;color:rgba(244,241,232,.78)}
a{display:inline-block;padding:12px 22px;border-radius:999px;background:#F3EBD3;color:#141733;font-weight:650;text-decoration:none}</style></head>
<body><main><h1>계정 로그인은 준비 중이에요</h1><p>사이트를 새 서버로 옮기면서 계정 로그인과 클라우드 저장을 잠시 쉬고 있어요. 그동안에는 이 브라우저에 저장하는 방식으로 그대로 쓸 수 있어요.</p><a href="${back}">돌아가기</a></main></body></html>`;
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}

function notFound() {
  const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>페이지를 찾을 수 없어요 | BANDAL STUDIO</title>
<link rel="stylesheet" href="/fonts/pretendard/pretendardvariable-dynamic-subset.css">
<style>body{margin:0;min-height:100svh;display:grid;place-items:center;background:linear-gradient(180deg,#0D1130,#262B66 70%,#553673);color:#F4F1E8;font-family:"Pretendard Variable",Pretendard,sans-serif;line-height:1.7;padding:24px;text-align:center}
h1{font-size:30px;letter-spacing:-.03em;margin:0 0 10px;color:#F3EBD3}p{margin:0 0 24px;color:rgba(244,241,232,.78)}a{display:inline-block;padding:12px 22px;border-radius:999px;background:#F3EBD3;color:#141733;font-weight:650;text-decoration:none}</style></head>
<body><main><h1>이 주소에는 페이지가 없어요</h1><p>주소가 바뀌었거나 잘못 입력됐을 수 있어요.</p><a href="/">반달 홈으로 가기</a></main></body></html>`;
  return new Response(html, { status: 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

export default {
  async fetch(incoming, env, ctx) {
    const request = withoutIdentity(incoming);
    const url = new URL(request.url);
    if (url.hostname === "www.bandal.app") { url.hostname = "bandal.app"; return Response.redirect(url.href, 308); }
    if (url.pathname === "/ungwandae/api" || url.pathname.startsWith("/ungwandae/api/")) {
      // API 키는 ungwandae Worker에만 있다. 서비스 바인딩으로 넘기고, 로컬 개발에서는 모듈을 직접 부른다.
      return env.UNGWANDAE ? env.UNGWANDAE.fetch(request) : ungwandae.fetch(request, env);
    }
    if (url.pathname === "/signin-with-chatgpt" || url.pathname === "/signout-with-chatgpt") return signInNotice(url);
    const response = await legacy.fetch(request, env, ctx);
    if (response.status === 404 && request.method === "GET" && request.headers.get("accept")?.includes("text/html")) return notFound();
    return response;
  },
};
