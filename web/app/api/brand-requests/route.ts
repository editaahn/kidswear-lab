import { createClient } from "@supabase/supabase-js";

export async function POST(req: Request) {
  const error = (status: number) => new Response(null, {status});
  if (req.headers.get("sec-fetch-site") === "cross-site" ||
      req.headers.get("content-type") !== "application/json") return error(403);
  if (Number(req.headers.get("content-length")) > 1024) return error(413);
  const input = await req.json().catch(() => null);
  if (typeof input?.name !== "string") return error(400);
  const name = input.name.normalize("NFKC").trim().replace(/\s+/g, " ");
  if (name.length > 80 || !/[\p{L}\p{N}]/u.test(name) || /[<>\p{Cc}]/u.test(name)) return error(400);
  const {SUPABASE_URL, SUPABASE_ANON_KEY, KIDSDEAL_DEMO} = process.env;
  if (process.env.VERCEL_ENV === "preview" || !SUPABASE_URL || !SUPABASE_ANON_KEY || KIDSDEAL_DEMO === "1") return error(503);
  const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const {data} = await db.rpc("request_brand", {brand_name: name});
  if (data === "registered") return error(409);
  if (data === "invalid") return error(400);
  if (data === "busy") return error(429);
  return new Response(null, {status: data === "ok" ? 204 : 503});
}
