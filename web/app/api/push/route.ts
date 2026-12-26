import { validPreferences } from "../../../lib/alerts";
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
    else if (input.action === "add" || input.action === "update") {
      const p = input.preferences;
      if (!validPreferences(p)) return new Response(null, { status: 400 });
      const value = JSON.stringify({
        scope: p.scope,
        brands: p.scope === "favorites" ? p.brands : [],
        fresh: p.fresh,
        closing: p.closing,
        frequency: p.frequency,
        hour: p.hour,
      });
      if (input.action === "add")
        db.prepare(
          "insert into subscriptions(endpoint,auth,p256dh,preferences) values(?,?,?,?) on conflict(endpoint) do update set preferences=excluded.preferences where subscriptions.auth=excluded.auth and subscriptions.p256dh=excluded.p256dh",
        ).run(...args, value);
      else
        db.prepare("update subscriptions set preferences=?" + match).run(
          value,
          ...args,
        );
    } else if (input.action !== "status")
      return new Response(null, { status: 400 });
    const row = db
      .prepare("select preferences from subscriptions" + match)
      .get(...args);
    return Response.json(
      {
        active: !!row,
        preferences: row?.preferences
          ? JSON.parse(String(row.preferences))
          : null,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } finally {
    db.close();
  }
}
