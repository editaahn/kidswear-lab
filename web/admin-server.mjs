import { createServer } from "node:http";
import { readFile, writeFile, rename } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { approved } from "./lib/domain.ts";

const html = await readFile("../admin/index.html", "utf8");
const seed = JSON.parse(html.split('id="seed">')[1].split("</script>")[0]);
const hosts = new Set(
  [...seed.brands, ...seed.events].map((x) => new URL(x.url).host),
);
const cloud = process.env.SUPABASE_URL;
const db = cloud
  ? createClient(cloud, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    })
  : null;
let writing = false;
createServer(async (req, res) => {
  const finish = (code, text = "") => {
    res.writeHead(code, {
      "cache-control": "no-store",
      "x-frame-options": "DENY",
      "content-type":
        req.url === "/inbox.json"
          ? "application/json"
          : "text/html; charset=utf-8",
    });
    res.end(text);
  };
  if (req.headers.host !== "127.0.0.1:8044") return finish(403);
  if (req.method === "GET") {
    if (["/", "/index.html"].includes(req.url)) return finish(200, html);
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
    req.url !== "/publish" ||
    req.headers.origin !== "http://127.0.0.1:8044" ||
    req.headers["content-type"] !== "application/json"
  )
    return finish(403);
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
    let events;
    try {
      events = approved(JSON.parse(Buffer.concat(chunks).toString()), hosts);
    } catch {
      return finish(400);
    }
    if (db) {
      const { error } = await db
        .from("calendar_snapshot")
        .upsert({ id: 1, events, updated_at: new Date().toISOString() });
      if (error) throw error;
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
}).listen(8044, "127.0.0.1");
