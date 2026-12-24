import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { day, shift } from "../../lib/domain.ts";

test("관리자 발행부터 공개 캘린더와 판매처 연결과 발행 철회까지", async (t) => {
  const root = process.cwd();
  const dir = await mkdtemp(join(tmpdir(), "kidsdeal-"));
  t.after(async () => {
    process.chdir(root);
    await rm(dir, { recursive: true, force: true });
  });
  await mkdir(join(dir, "web"));
  await mkdir(join(dir, "admin"));
  await writeFile(join(dir, "admin/index.html"),
    '<script id="seed">{"brands":[{"brand":"테스트브랜드","url":"https://shop.example.org"},{"brand":"다음브랜드","url":"https://shop.example.org"}],"events":[]}</script>');
  process.chdir(join(dir, "web"));
  for (const path of [".next", "node_modules", "next.config.mjs"])
    await symlink(join(root, path), path);
  delete process.env.SUPABASE_URL;
  process.env.KIDSDEAL_DEMO = "0";
  process.env.NODE_ENV = "production";
  const { admin } = await import("../../admin-server.mjs");
  const { default: next } = await import("next");
  const app = next({ dev: false, dir: process.cwd() });
  await app.prepare();
  const web = createServer(app.getRequestHandler());
  async function listen(server) {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    return "http://127.0.0.1:" + server.address().port;
  }
  const origin = await listen(admin);
  const site = await listen(web);
  async function publish(rows, status = 200, source = origin) {
    const res = await fetch(origin + "/publish", {
      method: "POST", headers: { origin: source, "content-type": "application/json" },
      body: JSON.stringify(rows),
    });
    assert.equal(res.status, status);
  }
  async function get(path, status = 200) {
    const res = await fetch(site + path);
    const body = await res.text();
    assert.equal(res.status, status, path);
    assert.doesNotMatch(body, /PRIVATE_MEMO|HIDDEN_TITLE/);
    return body;
  }
  const today = day();
  const event = {
    id: crypto.randomUUID(), brand: "테스트브랜드", title: "WINTER_OFFER",
    terms: "패딩 20% 할인", state: "승인", memo: "PRIVATE_MEMO",
    url: "https://shop.example.org/winter", verified: today, start: today, end: today,
  };
  const future = { ...event, id: crypto.randomUUID(), brand: "다음브랜드",
    title: "FUTURE_OFFER", start: shift(today, 1), end: shift(today, 7) };
  const api = "/api/v1/events";
  const detail = "/events/" + event.id;
  try {
    await publish([event], 403, "https://foreign.example.org");
    assert.deepEqual(JSON.parse(await get(api)), []);
    await publish([event, future]);
    for (const invalid of [{ state: "보류" }, { end: "" }, { start: shift(today,-1), end: shift(today,-1) }])
      await publish([{ ...event, title: "HIDDEN_TITLE", ...invalid }], 400);
    await publish([event, event], 400);
    assert.match(await get("/"), /오늘 마감/);
    assert.match(await get("/week"), /WINTER_OFFER/);
    const page = await get("/week");
    assert.match(page, /패딩 20% 할인/);
    assert.ok(page.includes('href="' + event.url + '" target="_blank" rel="noopener noreferrer"'));
    assert.match(page, /WINTER_OFFER 공유하기/);
    await get(detail, 404);
    assert.equal(JSON.parse(await get(api + "/" + event.id)).url, event.url);
    const filtered = JSON.parse(await get(api + "?brand=" + event.brand));
    assert.deepEqual(filtered.map(x => x.id), [event.id]);
    await get(api + "?week=2026-02-30", 400);
    // Simulate a previously published snapshot after midnight in Korea.
    const yesterday = shift(today, -1);
    await writeFile(".published.json", JSON.stringify([{ ...filtered[0],
      start: yesterday, end: yesterday, verified: yesterday, title: "HIDDEN_TITLE" }]));
    assert.deepEqual(JSON.parse(await get(api)), []);
    await get("/");
    await get(detail, 404);
    await get(api + "/" + event.id, 404);
    await publish([event]);
    await get(detail, 404);
    await publish([]);
    assert.match(await get("/"), /공개된 행사가 없어요/);
    assert.deepEqual(JSON.parse(await get(api)), []);
    await get(api + "/" + event.id, 404);
    assert.doesNotMatch(await get(detail, 404), /WINTER_OFFER/);
  } finally {
    admin.close();
    web.close();
    await app.close();
  }
});
