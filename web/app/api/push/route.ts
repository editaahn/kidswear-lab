import { openPush, validSubscription } from "../../../lib/push";
import { demo } from "../../../lib/store";
export const dynamic = "force-dynamic";
export function GET() {
  if (demo) return new Response(null, { status: 503 });
  const db = openPush();
  try {
    return Response.json(db.prepare("select pub from vapid where id=1").get(), {
      headers: { "Cache-Control": "no-store" },
    });
  } finally {
    db.close();
  }
}
export async function POST(req: Request) {
  if (
    demo ||
    req.headers.get("sec-fetch-site") !== "same-origin" ||
    req.headers.get("content-type") !== "application/json"
  )
    return new Response(null, { status: 403 });
  if (Number(req.headers.get("content-length") ?? "10000") > 4096)
    return new Response(null, { status: 413 });
  const input = await req.json().catch(() => null);
  if (!input || !validSubscription(input.subscription))
    return new Response(null, { status: 400 });
  const { endpoint, keys } = input.subscription;
  const db = openPush();
  try {
    const args = [endpoint, keys.auth, keys.p256dh];
    const match = " where endpoint=? and auth=? and p256dh=?";
    if (input.action === "remove")
      db.prepare("delete from subscriptions" + match).run(...args);
    else if (input.action === "add")
      db.prepare(
        "insert or ignore into subscriptions(endpoint,auth,p256dh) values(?,?,?)",
      ).run(...args);
    else if (input.action !== "status")
      return new Response(null, { status: 400 });
    return Response.json({
      active: !!db.prepare("select 1 from subscriptions" + match).get(...args),
    });
  } finally {
    db.close();
  }
}
