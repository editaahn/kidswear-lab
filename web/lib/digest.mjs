import { matches, due } from "./alerts.ts";
import { day } from "./domain.ts";
import { validSubscription } from "./push.ts";

function observe(db, deals, time) {
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS observed(id TEXT PRIMARY KEY, noticed INTEGER);
      CREATE TABLE IF NOT EXISTS sync_state(id INTEGER PRIMARY KEY, synced INTEGER)`);
    const previous = db
      .prepare("SELECT synced FROM sync_state WHERE id=1")
      .get();
    const insert = db.prepare("INSERT OR IGNORE INTO observed VALUES(?,?)");
    for (const deal of deals) insert.run(deal.id, previous ? time : 0);
    db.prepare("INSERT OR REPLACE INTO sync_state VALUES(1,?)").run(time);
    const recent = db
      .prepare("SELECT id,noticed FROM observed WHERE noticed > ?")
      .all(time - 86400000);
    db.exec("COMMIT");
    return new Map(recent.map((row) => [row.id, row.noticed]));
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export async function digest(db, deals, now, send) {
  const time = now.getTime();
  const today = day(time);
  const noticed = observe(db, deals, time);
  const recent = deals
    .filter((d) => noticed.has(d.id) && (!d.end || d.end >= today))
    .sort(
      (a, b) =>
        noticed.get(b.id) - noticed.get(a.id) || a.id.localeCompare(b.id),
    );
  const subscriptions = db
    .prepare("SELECT *,unixepoch(created)*1000 AS since FROM subscriptions")
    .all();
  const result = {
    published: deals.length,
    recent: recent.length,
    subscriptions: subscriptions.length,
    eligible: 0,
    accepted: 0,
    expired: 0,
    failed: 0,
  };
  for (const row of subscriptions) {
    const { endpoint, auth, p256dh, preferences } = row;
    const prefs = preferences ? JSON.parse(preferences) : null;
    if (!due(prefs, now) || row.last_sent >= today) continue;
    const cutoff = Math.max(row.since, row.sent_through ?? 0);
    const items = recent.filter(
      (d) => noticed.get(d.id) > cutoff && matches(prefs, d.brand, false),
    );
    const sub = { endpoint, keys: { auth, p256dh } };
    if (!items.length || !validSubscription(sub)) continue;
    result.eligible++;
    if (!send) continue;
    // Recheck consent and reserve the day atomically before contacting the provider.
    const claim =
      db.prepare(`UPDATE subscriptions SET last_sent=?,sent_through=?
      WHERE endpoint=? AND auth=? AND p256dh=? AND preferences IS ? AND created=?
      AND (last_sent IS NULL OR last_sent < ?)`);
    if (
      !claim.run(
        today,
        time,
        endpoint,
        auth,
        p256dh,
        preferences,
        row.created,
        today,
      ).changes
    )
      continue;
    const first = items[0];
    try {
      await send(
        sub,
        JSON.stringify({
          id: first.id,
          title: "(광고) 꼬마핏 · 새 할인 " + items.length + "건",
          body:
            first.brand +
            " · " +
            first.title.slice(0, 60) +
            (items.length > 1 ? " 외 " + (items.length - 1) + "건" : "") +
            "\n수신 거부는 꼬마핏 알림 설정에서",
        }),
      );
      result.accepted++;
    } catch (error) {
      if ([404, 410].includes(error.statusCode)) {
        db.prepare(
          "DELETE FROM subscriptions WHERE endpoint=? AND auth=? AND p256dh=?",
        ).run(endpoint, auth, p256dh);
        result.expired++;
      } else result.failed++;
    }
  }
  return result;
}
