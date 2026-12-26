import { DatabaseSync } from "node:sqlite";
import { generateVAPIDKeys } from "web-push";
import { mkdirSync } from "node:fs";

export function openPush() {
  mkdirSync(".alerts", { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(".alerts/local.sqlite3");
  db.exec(`CREATE TABLE IF NOT EXISTS vapid (id INTEGER PRIMARY KEY, pub TEXT, priv TEXT);
 CREATE TABLE IF NOT EXISTS subscriptions (endpoint TEXT PRIMARY KEY,auth TEXT NOT NULL,p256dh TEXT NOT NULL,created TEXT DEFAULT CURRENT_TIMESTAMP);`);
  if (
    !db
      .prepare(
        "select 1 from pragma_table_info('subscriptions') where name='preferences'",
      )
      .get()
  )
    db.exec("alter table subscriptions add column preferences text");
  if (!db.prepare("select id from vapid where id=1").get()) {
    const keys = generateVAPIDKeys();
    db.prepare("insert or ignore into vapid values(1,?,?)").run(
      keys.publicKey,
      keys.privateKey,
    );
  }
  return db;
}
export function validSubscription(x: {
  endpoint: string;
  keys: { auth: string; p256dh: string };
}) {
  try {
    const u = new URL(x.endpoint);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      x.endpoint.length < 2048 &&
      /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/.test(
        u.hostname,
      ) &&
      /^[A-Za-z0-9_-]{22}$/.test(x.keys.auth) &&
      /^[A-Za-z0-9_-]{87}$/.test(x.keys.p256dh)
    );
  } catch {
    return false;
  }
}
