import { createClient } from "@supabase/supabase-js";
import { categories, validContact } from "../../../lib/feedback";

export async function POST(req: Request) {
  const respond = (status: number) => new Response(null, { status });
  if (
    req.headers.get("sec-fetch-site") === "cross-site" ||
    req.headers.get("content-type") !== "application/json"
  )
    return respond(403);
  if (Number(req.headers.get("content-length")) > 24000) return respond(413);
  const input = await req.json().catch(() => null);
  if (
    !categories.includes(input?.category) ||
    typeof input.message !== "string" ||
    typeof input.contact !== "string"
  )
    return respond(400);
  const note = input.message.trim(),
    contact = input.contact.trim();
  if (
    !note ||
    note.length > 3000 ||
    !validContact(contact) ||
    (contact && input.consent !== true)
  )
    return respond(400);
  const { SUPABASE_URL, SUPABASE_ANON_KEY, VERCEL_ENV, KIDSDEAL_DEMO } =
    process.env;
  if (
    VERCEL_ENV === "preview" ||
    KIDSDEAL_DEMO === "1" ||
    !SUPABASE_URL ||
    !SUPABASE_ANON_KEY
  )
    return respond(503);
  const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const { data } = await db.rpc("submit_feedback", {
    kind: input.category,
    note,
    reply_to: contact || null,
    consent: input.consent === true,
  });
  return respond(
    data === "ok"
      ? 204
      : data === "busy"
        ? 429
        : data === "invalid"
          ? 400
          : 503,
  );
}
