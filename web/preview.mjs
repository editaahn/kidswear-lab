import { createServer } from "node:http";
import next from "next";
import { admin } from "./admin-server.mjs";

const local = process.argv.includes("--local");
const dev = process.argv.includes("--live");
const enabled =
  local ||
  Boolean(
    process.env.CODEX_PREVIEW_HOST &&
    process.env.SUPABASE_URL &&
    process.env.SUPABASE_ANON_KEY,
  );
if (local) delete process.env.CODEX_PREVIEW_HOST;
if (enabled) process.env.KIDSDEAL_OFFICE = local ? "local" : "preview";
const port = local ? 8044 : Number(process.env.PORT || 3000);
const hostname = local ? "127.0.0.1" : "0.0.0.0";
const app = next({ dev, hostname, port });
await app.prepare();
const handle = app.getRequestHandler();
createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  const alias = /^\/(admin|office)\/?$/.test(url.pathname);
  if (
    enabled &&
    (alias ||
      (url.pathname === "/" &&
        (local || url.searchParams.get("view") === "admin")))
  ) {
    const action = url.searchParams.get("action");
    if (action) {
      if (
        ![
          "login",
          "signup",
          "logout",
          "load",
          "save",
          "publish",
          "inbox.json",
        ].includes(action)
      )
        return res.writeHead(404).end();
      req.url = (local ? "" : "/office") + "/" + action;
      return admin.emit("request", req, res);
    }
    res.setHeader("X-Robots-Tag", "noindex");
    res.setHeader(
      "Content-Security-Policy",
      local
        ? "frame-ancestors 'none'"
        : "frame-ancestors 'self' https://chatgpt.com",
    );
    res.setHeader("Referrer-Policy", "no-referrer");
    req.url = "/?view=admin";
  }
  return handle(req, res);
}).listen(port, hostname, () => console.log("꼬마핏", port));
