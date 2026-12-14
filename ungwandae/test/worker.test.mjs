import test from "node:test";
import assert from "node:assert/strict";
import { start, lastRequests } from "./dev-server.mjs";
import { cleanHistory } from "../worker.js";

const base = "http://127.0.0.1:8787";
let srv;
test.before(async () => { srv = await start(); });
test.after(() => srv.stop());

test("화면이 루트와 /ungwandae/ 둘 다에서 열린다", async () => {
  for (const p of ["/", "/ungwandae/"]) {
    const r = await fetch(base + p); assert.equal(r.status, 200);
    assert.match(await r.text(), /운관대AI/);
  }
});

test("채팅이 Haiku 5.5로 가고 스트림으로 돌아온다", async () => {
  const r = await fetch(base + "/ungwandae/api/chat", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "장마는 왜 생겨?" }] }) });
  assert.equal(r.status, 200);
  const text = await r.text();
  const chunks = text.split("\n\n").filter(Boolean).map(l => JSON.parse(l.slice(5)));
  const joined = chunks.map(c => c.t || "").join("");
  assert.ok(joined.startsWith("[[gisang]]"));
  assert.ok(chunks.at(-1).done);
  const sent = lastRequests.at(-1);
  assert.equal(sent.body.model, "claude-haiku-5-5");
  assert.equal(sent.body.stream, true);
  assert.ok(sent.body.max_tokens <= 700);
  assert.equal(sent.headers["x-api-key"], "test-key");
});

test("잘못된 입력·업스트림 오류는 친절한 오류로", async () => {
  let r = await fetch(base + "/api/chat", { method: "POST", body: "{}" });
  assert.equal(r.status, 400);
  r = await fetch(base + "/api/chat", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: "x".repeat(2001) }] }) });
  assert.equal(r.status, 400);
  r = await fetch(base + "/api/chat", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: "에러 내줘" }] }) });
  assert.equal(r.status, 502);
  assert.match((await r.json()).error, /AI/);
});

test("대화 기록 정리: 최근 12개, 역할 번갈아, 마지막은 user", () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "m" + i }));
  many.push({ role: "user", content: "last" });
  const out = cleanHistory(many);
  assert.ok(out.length <= 12);
  assert.equal(out[0].role, "user");
  assert.equal(out.at(-1).role, "user");
  for (let i = 1; i < out.length; i++) assert.notEqual(out[i].role, out[i - 1].role);
  assert.equal(cleanHistory([{ role: "assistant", content: "hi" }]), null);
});
