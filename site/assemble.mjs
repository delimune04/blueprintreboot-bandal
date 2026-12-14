// site/public/ 을 다시 조립한다. 나중 단계가 앞 단계를 덮어쓴다.
//   1) assetdist/            저장소에 보관된 정적 페이지
//   2) frontend/dist-demo/   LabVium 소스 빌드 (있으면) → /ku-ai/
//   3) site/mirror/          2026-12-14에 공개 사이트에서 받아 둔 사본 (/LabVium/* → /ku-ai/*)
//   4) bandal-home/fonts/    글꼴 → /fonts/
//   5) ungwandae/public/     새 운관대AI → /ungwandae/
//   6) site/home/            새 홈페이지
import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url)), root = dirname(here), out = join(here, "public");
const exists = (p) => stat(p).then(() => true, () => false);
await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true });
await cp(join(root, "assetdist"), out, { recursive: true });
if (await exists(join(root, "frontend/dist-demo"))) await cp(join(root, "frontend/dist-demo"), join(out, "ku-ai"), { recursive: true });
const mirror = join(here, "mirror");
if (await exists(join(mirror, "manifest.json"))) {
  const manifest = JSON.parse(await readFile(join(mirror, "manifest.json"), "utf8"));
  let n = 0;
  for (const e of manifest) {
    if (e.status !== 200 || e.idx === undefined) continue;
    let file = e.file;
    if (/__q_/.test(file) || file.includes("..")) continue;
    if (file === "/LabVium/index.html") file = "/ku-ai/index.html";
    else if (file.startsWith("/LabVium/")) file = "/ku-ai/" + file.slice("/LabVium/".length);
    // SPA가 모든 경로에 같은 HTML을 돌려주는 경우: 확장자가 있는데 HTML이면 진짜 파일이 아니다
    if (/html/.test(e.type) && !/\.html?$/.test(file)) continue;
    if (file.startsWith("/ungwandae/")) continue; // 새 버전으로 교체
    const dest = join(out, file);
    await mkdir(dirname(dest), { recursive: true });
    const src = join(mirror, "f", String(e.idx).padStart(5, "0"));
    if (/html/.test(e.type)) {
      // 예전 호스팅(Cloudflare)이 응답에 끼워 넣은 봇 확인 스크립트는 원본이 아니므로 뺀다
      const html = (await readFile(src, "utf8")).replace(/<script>\(function\(\)\{function c\(\)\{var b=a\.contentDocument[\s\S]*?<\/script>/g, "");
      await writeFile(dest, html);
    } else await cp(src, dest);
    n++;
  }
  console.log("mirror files:", n);
}
await cp(join(root, "bandal-home/fonts"), join(out, "fonts"), { recursive: true });
await cp(join(root, "ungwandae/public"), join(out, "ungwandae"), { recursive: true });
{ // 사이트 안에서는 글꼴을 CDN 대신 같은 서버에서 받는다
  const p = join(out, "ungwandae/index.html");
  await writeFile(p, (await readFile(p, "utf8")).replace(/https:\/\/cdn\.jsdelivr\.net\/gh\/orioncactus\/pretendard@[^"]+/, "/fonts/pretendard/pretendardvariable-dynamic-subset.css"));
}
await cp(join(here, "home"), out, { recursive: true });
console.log("assembled", out);
