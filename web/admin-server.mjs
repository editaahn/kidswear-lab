import { createServer } from "node:http";
import { readFile, writeFile, rename } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { approved } from "./lib/domain.ts";

const dev = import.meta.main && process.argv.includes("--live");
const loginPath = new URL("./admin-login.html", import.meta.url);
const html = await readFile("../admin/index.html", "utf8");
const seed = JSON.parse(html.split('id="seed">')[1].split("</script>")[0]);
const cloud = process.env.SUPABASE_URL;
const login = cloud ? await readFile(loginPath,"utf8") : "";
const sessions = new Map();
let revision = 0;
const boot = crypto.randomUUID();
let currentHtml = html;
let currentLogin = login;
if (dev) {
  console.log("꼬마핏 운영실 http://localhost:8044");
  setInterval(async () => {
    try {
      const page = await readFile("../admin/index.html", "utf8");
      const form = cloud ? await readFile(loginPath, "utf8") : "";
      if (!page || (cloud && !form)) return;
      if (page !== currentHtml || form !== currentLogin) {
        currentHtml = page;
        currentLogin = form;
        revision++;
      }
    } catch { /* Editors may briefly remove a file during atomic saves. */ }
  }, 500).unref();
}
function liveReload() {
  return `<script>
  (() => {
    const initial = "${boot}-${revision}";
    setInterval(async () => {
      if (document.querySelector('dialog[open], #login input:focus, button:disabled') ||
          [...document.querySelectorAll('#login input')].some(input => input.value)) return;
      try {
        const response = await fetch('/__version', {cache:'no-store'});
        if (response.ok && await response.text() !== initial) location.reload();
      } catch { /* Wait for server restart. */ }
    }, 1000);
  })();
  </script>`;
}
const client = () => createClient(cloud, process.env.SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
function review(db, op, expected=0, payload=null) {
  return db.rpc("review_calendar", { op, expected, payload });
}
let writing = false;
export const admin = createServer(async (req, res) => {
  const prefix = req.url.match(/^\/(admin|office)(?=[/?]|$)/)?.[0];
  const finish = (code, text = "") => {
    res.writeHead(code, {
      "cache-control": "no-store",
      ...(prefix
        ? { "content-security-policy": "frame-ancestors 'self' https://chatgpt.com" }
        : { "x-frame-options": "DENY" }),
      "content-type":
        code === 400 ? "text/plain; charset=utf-8" : req.url === "/inbox.json"
          ? "application/json"
          : "text/html; charset=utf-8",
    });
    if (prefix && text.startsWith("<!doctype html>")) {
      text = text.replace("<meta", '<base href="' + prefix + '/"><meta');
    }
    if (dev && text.startsWith("<!doctype html>")) text = text.replace("</html>", liveReload()+"</html>");
    res.end(text);
  };
  const preview = Boolean(prefix);
  const localHost = req.headers.host === "localhost:" + req.socket.localPort ? "localhost" : "127.0.0.1";
  const host = preview ? process.env.CODEX_PREVIEW_HOST : localHost + ":" + req.socket.localPort;
  if (preview) {
    if (!host || !cloud || !process.env.SUPABASE_ANON_KEY) return finish(404);
    req.url = req.url.slice(prefix.length).split("?")[0] || "/";
  }
  const cookieScope = preview ? "Secure; Path=" + prefix : "Path=/";
  // A preview proxy may rewrite Host to the upstream listener.
  // POST Origin must still match the configured external HTTPS origin.
  const upstream = preview && ["127.0.0.1", "localhost", req.socket.localAddress]
    .some(address => req.headers.host === address + ":" + req.socket.localPort);
  if (req.headers.host !== host && !upstream) return finish(403);
  if (dev && req.method === "GET" && req.url === "/__version") return finish(200, boot+"-"+revision);
  const sid = req.headers.cookie?.match(/(?:^|; *)kd_session=([a-f0-9-]+)/)?.[1];
  const db = sessions.get(sid);
  if (req.method === "GET" || req.method === "HEAD") {
    if (cloud) {
      if (!db) return finish(preview && req.url === "/" ? 200 : 401, currentLogin);
      const {data,error} = await review(db, "load");
      if (error) return finish(error.code==="42501"?403:401, currentLogin);
      if (["/", "/index.html"].includes(req.url)) {
        const state = JSON.stringify(data).replaceAll("<", "\\u003c");
        return finish(200, currentHtml.replace("<script>", () =>
          '<script type="application/json" id="remote">'+state+'</script><script>')
          .replace("이 브라우저에 저장","Supabase 연동")
          .replace("</header>",'<button onclick="logout()">로그아웃</button></header>'));
      }
    }
    if (["/", "/index.html"].includes(req.url)) return finish(200, currentHtml);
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
    !(cloud ? ["/login","/logout","/save","/publish"] : ["/publish"]).includes(req.url) ||
    req.headers.origin !== (preview ? "https://" : "http://") + host ||
    req.headers["content-type"] !== "application/json"
  )
    return finish(403);
  if (cloud && req.url === "/logout") {
    sessions.delete(sid);
    res.setHeader("Set-Cookie","kd_session=; HttpOnly; SameSite=Strict; "+cookieScope+"; Max-Age=0");
    return finish(200);
  }
  if (cloud && !db && req.url !== "/login") return finish(401);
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
    try { body = JSON.parse(Buffer.concat(chunks).toString()); }
    catch { return finish(400); }
    if (cloud && req.url === "/login") {
      const auth = client();
      const {data,error} = await auth.auth.signInWithPassword({email:body.email,password:body.password});
      if (error || !data.session || (await review(auth,"load")).error) return finish(403);
      const id = crypto.randomUUID();
      sessions.delete(sid);
      sessions.set(id,auth);
      const ttl = Math.min(3600,data.session.expires_in);
      setTimeout(()=>sessions.delete(id),ttl*1000).unref();
      res.setHeader("Set-Cookie","kd_session="+id+"; HttpOnly; SameSite=Strict; "+cookieScope+"; Max-Age="+ttl);
      return finish(200);
    }
    if (cloud && req.url === "/save") {
      if (!Array.isArray(body.catalog?.brands) || !Array.isArray(body.catalog.events)) return finish(400);
      const {data,error} = await review(db,"save",body.revision,body.catalog);
      if (error) return finish(error.code==="PT409"?409:403);
      return finish(200, JSON.stringify(data));
    }
    let events;
    try {
      let brands = seed.brands;
      if (cloud) {
        const {data, error} = await review(db, "load");
        if (error) return finish(403);
        if (data.revision !== body.revision) return finish(409);
        brands = data.catalog.brands;
      } else if (!Array.isArray(body)) {
        brands = body.brands;
      }
      events = approved(Array.isArray(body) ? body : body.events, brands);
    } catch (err) {
      return finish(400, err instanceof TypeError ? "발행 목록 형식을 확인하세요." : err.message);
    }
    if (db) {
      const {data,error} = await review(db,"publish",body.revision,events);
      if (error) return finish(error.code==="PT409"?409:403);
      return finish(200,JSON.stringify(data));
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
if (import.meta.main) admin.listen(8044, "127.0.0.1");
