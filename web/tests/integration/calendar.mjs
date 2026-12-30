import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { day, shift, monday } from "../../lib/domain.ts";

test("관리자 발행부터 공개 캘린더와 판매처 연결과 발행 철회까지", async (t) => {
  const root = process.cwd();
  const dir = await mkdtemp(join(tmpdir(), "kidsdeal-"));
  t.after(async () => {
    process.chdir(root);
    await rm(dir, { recursive: true, force: true });
  });
  await mkdir(join(dir, "web"));
  await mkdir(join(dir, "admin"));
  await writeFile(join(dir, "admin/catalog.json"),
    '{"brands":[{"brand":"테스트브랜드","url":"https://shop.example.org"},{"brand":"다음브랜드","url":"https://shop.example.org"}],"events":[]}');
  process.chdir(join(dir, "web"));
  for (const path of [".next", "node_modules", "next.config.mjs", "public"])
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
    assert.equal((await fetch(site+"/api/brand-requests",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:"   "})})).status,400);
    const subscription = { endpoint:"https://fcm.googleapis.com/fcm/send/test",keys:{auth:"a".repeat(22),p256dh:"b".repeat(87)} };
    const preferences = {scope:"favorites",brands:["다음브랜드"],fresh:true,closing:false,frequency:"daily",hour:14};
    const push = async (action,settings) => {
      const response = await fetch(site+"/api/push",{method:"POST",headers:{"sec-fetch-site":"same-origin","content-type":"application/json"},body:JSON.stringify({action,subscription,preferences:settings})});
      assert.equal(response.status,200);
      return response.json();
    };
    assert.equal((await push("add",preferences)).active,true);
    assert.deepEqual((await push("status")).preferences,preferences);
    assert.deepEqual((await push("update",{...preferences,scope:"all",closing:false})).preferences.brands,[]);
    assert.equal((await push("remove")).active,false);
    await publish([event], 403, "https://foreign.example.org");
    assert.deepEqual(JSON.parse(await get(api)), []);
    await publish([event, future]);
    for (const invalid of [{ state: "보류" }, { end: "" }, { start: shift(today,-1), end: shift(today,-1) }])
      await publish([{ ...event, title: "HIDDEN_TITLE", ...invalid }], 400);
    await publish([event, event], 400);
    const home = await get("/");
    assert.match(home, /오늘 마감/);
    const head = home.split("</head>")[0];
    assert.match(head, /property="og:image" content="https?:\/\/[^"]+\/kkomafit-og.png"/);
    assert.match(head, /name="twitter:card" content="summary_large_image"/);
    const canonical = head.match(/<link rel="canonical" href="([^"]+)"\/>/)?.[1];
    assert.ok(canonical);
    for (const path of ["/?utm_source=kakao", "/week", "/?notify=1"]) {
      assert.ok((await get(path)).includes('rel="canonical" href="' + canonical + '"'));
    }
    const office = (await get("/?view=admin")).split("</head>")[0];
    assert.match(office, /name="robots" content="noindex, nofollow"/);
    assert.doesNotMatch(office, /property="og:image"/);
    const links = home.match(/<link [^>]*rel="manifest"[^>]*>/gi);
    assert.equal(links?.length, 1);
    assert.match(links[0], /crossorigin="use-credentials"/i);
    const manifest = await fetch(site + "/manifest.webmanifest");
    assert.match(manifest.headers.get("content-type"), /application\/manifest\+json/);
    const appInfo = await manifest.json();
    assert.equal(appInfo.display, "standalone");
    assert.equal(appInfo.start_url, "/");
    assert.deepEqual(appInfo.icons.map(icon => icon.sizes), ["192x192", "512x512", "512x512"]);
    assert.equal(appInfo.icons[2].purpose, "maskable");
    assert.match(await get("/week"), /WINTER_OFFER/);
    const page = await get("/week");
    assert.match(page, /패딩 20% 할인/);
    assert.ok(page.includes('href="' + event.url + '" target="_blank" rel="noopener noreferrer"'));
    assert.match(page, /WINTER_OFFER 공유하기/);
    const shared = await get("/share/event/" + event.id);
    assert.ok(shared.includes("/share-image/event/" + event.id));
    assert.ok(shared.includes('data-shared="true"'));
    const week = await get("/share/week/" + monday(today));
    assert.ok(week.includes("/share-image/week/" + monday(today)));
    await get("/share/week/2026-02-30", 404);
    const brandPath = "/brands/" + encodeURIComponent(event.brand);
    const brandPage = await get(brandPath);
    assert.match(brandPage, /테스트브랜드 할인 행사/);
    assert.match(brandPage, /WINTER_OFFER/);
    assert.doesNotMatch(brandPage, /FUTURE_OFFER/);
    await get("/brands/unknown-brand", 404);
    for (const path of ["brand/"+encodeURIComponent(event.brand), "week/"+monday(today), "event/"+event.id]) {
      const response = await fetch(site + "/share-image/" + path);
      assert.equal(response.status, 200);
      assert.match(response.headers.get("content-type"), /image\/png/);
      const png = Buffer.from(await response.arrayBuffer());
      assert.equal(png.readUInt32BE(16), 1200);
      assert.equal(png.readUInt32BE(20), 630);
    }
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
    assert.match(await get("/share/event/" + event.id), /공개가 끝난 행사/);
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
