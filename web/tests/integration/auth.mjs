import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";

test("운영자 인증, 세션 격리, 변경 충돌, 로그아웃", async (t) => {
  async function listen(server) {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    return "http://127.0.0.1:" + server.address().port;
  }
  const fake = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    res.setHeader("Content-Type", "application/json");
    if (req.url.startsWith("/auth/v1/token")) {
      return res.end(
        JSON.stringify({
          access_token:
            body.email === "admin@example.org" ? "authorized" : "ordinary",
          refresh_token: "test",
          expires_in: 3600,
          token_type: "bearer",
          user: { id: "test" },
        }),
      );
    }
    if (req.headers.authorization !== "Bearer authorized") {
      res.writeHead(403);
      return res.end(JSON.stringify({ code: "42501", message: "forbidden" }));
    }
    if (req.url.startsWith("/rest/v1/rpc/list_brand_requests")) return res.end(JSON.stringify([{name:"가상브랜드",created_at:"2026-01-01T00:00:00Z"}]));
    if (body.op === "save" && body.expected !== 1) {
      res.writeHead(409);
      return res.end(JSON.stringify({ code: "PT409", message: "stale" }));
    }
    res.end(
      JSON.stringify({
        revision: 1,
        catalog: { brands: [], events: [], note: "</script>PRIVATE" },
      }),
    );
  });
  process.env.SUPABASE_URL = await listen(fake);
  process.env.SUPABASE_ANON_KEY = "test";
  const { admin } = await import("../../admin-server.mjs");
  const origin = await listen(admin);
  const request = (path, cookie = "", data) =>
    fetch(origin + path, {
      method: data ? "POST" : "GET",
      headers: { cookie, origin, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  for (const path of ["/", "/inbox.json"])
    assert.equal((await request(path)).status, 401);
  for (const path of ["/save", "/publish"])
    assert.equal((await request(path, "", {})).status, 401);
  process.env.CODEX_PREVIEW_HOST = "preview.example.org";
  assert.equal((await request("/")).headers.get("x-frame-options"), "DENY");
  assert.equal(
    (await fetch(origin + "/office/inbox.json", { method: "GET" })).status,
    401,
  );
  assert.equal((await request("/office/save", "", {})).status, 403);
  const login = (email) =>
    request("/login", "", { email, password: "fixture" });
  assert.equal((await login("other@example.org")).status, 403);
  const response = await login("admin@example.org");
  assert.equal(response.status, 200);
  const header = response.headers.get("set-cookie");
  assert.match(header, /HttpOnly; SameSite=Strict/);
  const cookie = header.split(";")[0];
  const snapshot = await (await request("/load", cookie)).json();
  assert.equal(snapshot.requests[0].name, "가상브랜드");
  assert.equal(snapshot.catalog.note, "</script>PRIVATE");
  assert.equal((await request("/office/inbox.json", cookie)).status, 401);
  assert.equal(
    (
      await fetch(origin + "/office/inbox.json", {
        headers: { "x-office-session": "authorized" },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await request("/save", cookie, {
        revision: 0,
        catalog: { brands: [{}], events: [] },
      })
    ).status,
    409,
  );
  assert.equal((await request("/logout", cookie, {})).status, 200);
  assert.equal((await request("/", cookie)).status, 401);
});
