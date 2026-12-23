// Owner-only Cloud preview. Production Next.js has no admin route.
import { createServer } from "node:http";
import { directOffice } from "./direct-office.mjs";
import next from "next";
import { admin } from "./admin-server.mjs";

const app = next({ dev: false });
await app.prepare();
const handle = app.getRequestHandler();
createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/" && url.searchParams.get("view") === "admin" && process.env.CODEX_PREVIEW_HOST) {
    if (!["GET", "HEAD"].includes(req.method)) return res.writeHead(405).end();
    try {
      const page = directOffice();
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "frame-ancestors 'self' https://chatgpt.com",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex",
      }).end(page);
    } catch {
      res.writeHead(503).end("Office configuration unavailable");
    }
    return;
  }
  if (/^\/(admin|office)(?:[/?]|$)/.test(req.url)) {
    res.setHeader("X-Kkomafit-Route", "office");
    admin.emit("request", req, res);
  } else {
    handle(req, res);
  }
}).listen(Number(process.env.PORT || 3000), "0.0.0.0");
