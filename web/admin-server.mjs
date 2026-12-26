import { createServer } from "node:http";
import { readFile, writeFile, rename } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { approved } from "./lib/domain.ts";

const seed = JSON.parse(await readFile("../admin/catalog.json", "utf8"));
const cloud = process.env.SUPABASE_URL;
const sessions = new Map();
const client = () =>
  createClient(cloud, process.env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
function review(db, op, expected = 0, payload = null) {
  return db.rpc("review_calendar", { op, expected, payload });
}
let writing = false;
export const admin = createServer(async (req, res) => {
  const preview = Boolean(
    process.env.CODEX_PREVIEW_HOST && req.url.startsWith("/office/"),
  );
  const finish = (code, text = "") => {
    res.writeHead(code, {
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "content-type":
        code === 400
          ? "text/plain; charset=utf-8"
          : "application/json; charset=utf-8",
    });
    res.end(text);
  };
  const localHost =
    req.headers.host === "localhost:" + req.socket.localPort
      ? "localhost"
      : "127.0.0.1";
  const host = preview
    ? process.env.CODEX_PREVIEW_HOST
    : localHost + ":" + req.socket.localPort;
  if (preview) {
    if (!host || !cloud || !process.env.SUPABASE_ANON_KEY) return finish(404);
    req.url = req.url.slice("/office".length).split("?")[0] || "/";
  }
  const cookieScope = "Path=/";
  // A preview proxy may rewrite Host to the upstream listener.
  // POST Origin must still match the configured external HTTPS origin.
  const upstream =
    preview &&
    ["127.0.0.1", "localhost", req.socket.localAddress].some(
      (address) => req.headers.host === address + ":" + req.socket.localPort,
    );
  if (req.headers.host !== host && !upstream) return finish(403);
  const sid = preview
    ? undefined
    : req.headers.cookie?.match(/(?:^|; *)kd_session=([a-f0-9-]+)/)?.[1];
  let db = sessions.get(sid);
  if (preview) {
    if (req.url !== "/inbox.json" || req.method !== "GET") return finish(403);
    const token = req.headers["x-office-session"];
    if (!token) return finish(401);
    db = createClient(cloud, process.env.SUPABASE_ANON_KEY, {
      accessToken: async () => token,
    });
  }
  if (req.method === "GET" || req.method === "HEAD") {
    if (cloud && !db) return finish(401);
    const { data, error } = cloud
      ? await review(db, "load")
      : { data: { catalog: seed, revision: 0 } };
    if (error) return finish(error.code === "42501" ? 403 : 401);
    if (req.url === "/load" && cloud)
      data.requests = (await db.rpc("list_brand_requests")).data;
    if (req.url === "/load")
      return finish(
        200,
        JSON.stringify({ ...data, catalog: data.catalog ?? seed }),
      );
    if (req.url === "/inbox.json")
      return finish(
        200,
        await readFile("../admin/inbox.json").catch(
          () => '{"items":[],"reports":[],"time":"수집 전"}',
        ),
      );
    return finish(404);
  }
  if (
    req.method !== "POST" ||
    !(
      cloud
        ? ["/login", "/signup", "/logout", "/save", "/publish"]
        : ["/publish"]
    ).includes(req.url) ||
    req.headers.origin !== (preview ? "https://" : "http://") + host ||
    req.headers["content-type"] !== "application/json"
  )
    return finish(403);
  if (cloud && req.url === "/logout") {
    sessions.delete(sid);
    res.setHeader(
      "Set-Cookie",
      "kd_session=; HttpOnly; SameSite=Strict; " + cookieScope + "; Max-Age=0",
    );
    return finish(200);
  }
  if (cloud && !db && !["/login", "/signup"].includes(req.url))
    return finish(401);
  if (writing) return finish(409);
  writing = true;
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 2000000) return finish(413);
      chunks.push(chunk);
    }
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString());
    } catch {
      return finish(400);
    }
    if (cloud && req.url === "/signup") {
      const { error } = await client().auth.signUp({
        email: body.email,
        password: body.password,
      });
      return finish(error ? 400 : 200);
    }
    if (cloud && req.url === "/login") {
      const auth = client();
      const { data, error } = await auth.auth.signInWithPassword({
        email: body.email,
        password: body.password,
      });
      if (error || !data.session || (await review(auth, "load")).error)
        return finish(403);
      const id = crypto.randomUUID();
      sessions.delete(sid);
      sessions.set(id, auth);
      const ttl = Math.min(3600, data.session.expires_in);
      setTimeout(() => sessions.delete(id), ttl * 1000).unref();

      res.setHeader(
        "Set-Cookie",
        "kd_session=" +
          id +
          "; HttpOnly; SameSite=Strict; " +
          cookieScope +
          "; Max-Age=" +
          ttl,
      );
      return finish(200);
    }
    if (cloud && req.url === "/save") {
      if (
        !Array.isArray(body.catalog?.brands) ||
        !Array.isArray(body.catalog.events)
      )
        return finish(400);
      const { data, error } = await review(
        db,
        "save",
        body.revision,
        body.catalog,
      );
      if (error) return finish(error.code === "PT409" ? 409 : 403);
      return finish(200, JSON.stringify(data));
    }
    let events;
    try {
      let brands = seed.brands;
      if (cloud) {
        const { data, error } = await review(db, "load");
        if (error) return finish(403);
        if (data.revision !== body.revision) return finish(409);
        brands = (data.catalog ?? seed).brands;
      } else if (!Array.isArray(body)) {
        brands = body.brands;
      }
      events = approved(Array.isArray(body) ? body : body.events, brands);
    } catch (err) {
      return finish(
        400,
        err instanceof TypeError ? "발행 목록 형식을 확인하세요." : err.message,
      );
    }
    if (db) {
      const { data, error } = await review(
        db,
        "publish",
        body.revision,
        events,
      );
      if (error) return finish(error.code === "PT409" ? 409 : 403);
      return finish(200, JSON.stringify(data));
    } else {
      await writeFile(".published.tmp", JSON.stringify(events), {
        mode: 0o600,
      });
      await rename(".published.tmp", ".published.json");
    }
    finish(200);
  } catch {
    finish(500);
  } finally {
    writing = false;
  }
});
