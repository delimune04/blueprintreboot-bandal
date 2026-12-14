// 로컬 테스트용: Worker를 Node에서 돌리고, Claude API는 가짜 서버로 대신한다.
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import worker from "../worker.js";

const PUBLIC = new URL("../public/", import.meta.url).pathname;
const MOCK_PORT = 8788, PORT = Number(process.env.PORT || 8787);

// 가짜 Anthropic: 질문 키워드로 캐릭터를 고르고 SSE로 조금씩 흘려 보낸다
export const lastRequests = [];
const mock = http.createServer(async (req, res) => {
  let body = ""; for await (const c of req) body += c;
  const j = JSON.parse(body); lastRequests.push({ headers: req.headers, body: j });
  const q = j.messages.at(-1).content;
  if (q.includes("에러")) { res.writeHead(500); return res.end("boom"); }
  const who = /날씨|장마|비/.test(q) ? "gisang" : /vs|역사/.test(q) ? "geonhwa" : /월급|저축|계산/.test(q) ? "changbeom" : "seungmin";
  const text = `[[${who}]]\n좋은 질문이에요!\n\n- **첫째**, 핵심부터 말하면 이래요.\n- 둘째, \`코드\`도 보여 줄게요.\n\n| 항목 | 값 |\n|---|---|\n| 모델 | ${j.model} |\n\n\`\`\`js\nconsole.log("hi <b>")\n\`\`\`\n끝이에요.`;
  res.writeHead(200, { "content-type": "text/event-stream" });
  const send = (o) => res.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`);
  send({ type: "message_start" });
  for (let i = 0; i < text.length; i += 6) {
    send({ type: "content_block_delta", delta: { type: "text_delta", text: text.slice(i, i + 6) } });
    await new Promise(r => setTimeout(r, 15));
  }
  send({ type: "message_delta", delta: { stop_reason: "end_turn" } });
  send({ type: "message_stop" }); res.end();
});

const env = {
  ANTHROPIC_API_KEY: process.env.NO_KEY ? "" : "test-key",
  ANTHROPIC_BASE_URL: `http://127.0.0.1:${MOCK_PORT}`,
  ASSETS: { async fetch(req) {
    let p = new URL(req.url).pathname; if (p.endsWith("/")) p += "index.html";
    try { const data = await fs.readFile(path.join(PUBLIC, p)); return new Response(data, { headers: { "content-type": p.endsWith(".html") ? "text/html; charset=utf-8" : "application/octet-stream" } }); }
    catch { return new Response("Not found", { status: 404 }); }
  } },
};

const server = http.createServer(async (req, res) => {
  let body = ""; for await (const c of req) body += c;
  const r = await worker.fetch(new Request(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: ["GET","HEAD"].includes(req.method) ? undefined : body }), env);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  if (!r.body) return res.end();
  const reader = r.body.getReader();
  for (;;) { const { value, done } = await reader.read(); if (done) break; res.write(value); }
  res.end();
});

export async function start() {
  await new Promise(r => mock.listen(MOCK_PORT, r));
  await new Promise(r => server.listen(PORT, r));
  return { stop: () => { mock.close(); server.close(); } };
}
if (process.argv[1] === new URL(import.meta.url).pathname) { await start(); console.log(`http://127.0.0.1:${PORT}/`); }
