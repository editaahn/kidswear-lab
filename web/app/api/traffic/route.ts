import { acceptsOrigin } from "../../../lib/site-origin";
import { createClient } from "@supabase/supabase-js";
import { features, isVisit } from "../../../lib/traffic";
import { origin, demo } from "../../../lib/store";
export async function POST(req: Request) {
  const { SUPABASE_URL, SUPABASE_ANON_KEY, PUSH_TOKEN, VERCEL_ENV } =
    process.env;
  if (
    demo ||
    VERCEL_ENV !== "production" ||
    !SUPABASE_URL ||
    !SUPABASE_ANON_KEY ||
    !PUSH_TOKEN
  )
    return new Response(null, { status: 503 });
  if (
    req.headers.get("sec-fetch-site") !== "same-origin" ||
    !acceptsOrigin(req, origin) ||
    req.headers.get("content-type") !== "application/json"
  )
    return new Response(null, { status: 403 });
  if (Number(req.headers.get("content-length") ?? "1000") > 300)
    return new Response(null, { status: 413 });
  const input = await req.json().catch(() => null);
  const action = input?.action;
  if (
    !isVisit(input) ||
    typeof action !== "string" ||
    (action !== "visit" && !Object.hasOwn(features, action))
  )
    return new Response(null, { status: 400 });
  const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const { error } = await db.rpc("record_visit", {
    token: PUSH_TOKEN,
    visit_id: input.id,
    channel: input.source,
    event_name: action,
  });
  return new Response(null, { status: error ? 503 : 204 });
}
