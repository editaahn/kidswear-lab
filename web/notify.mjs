import { openPush, validSubscription } from "./lib/push.ts";
import { sendNotification } from "web-push";
const id = process.argv[2];
const live = process.argv.includes("--send");
const site = new URL(process.env.SITE_URL || "http://localhost:3000");
const db = openPush();
const subscriptions = db
  .prepare("select endpoint,auth,p256dh from subscriptions")
  .all();
if (!id) {
  console.log("등록된 구독", subscriptions.length);
  process.exit(0);
}
if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("공개 행사 ID가 필요합니다.");
const res = await fetch(new URL("/api/v1/events/" + id, site));
if (!res.ok) throw Error("공개 행사 확인 실패");
const deal = await res.json();
if (deal.id !== id) throw Error("행사 ID 불일치");
console.log(
  deal.brand,
  deal.title,
  subscriptions.length,
  live ? "발송" : "미리보기",
);
if (live) {
  if (site.protocol !== "https:")
    throw Error("공개 HTTPS SITE_URL을 설정하세요.");
  const { pub, priv } = db
    .prepare("select pub,priv from vapid where id=1")
    .get();
  for (const { endpoint, auth, p256dh } of subscriptions) {
    const subscription = { endpoint, keys: { auth, p256dh } };
    if (!validSubscription(subscription)) continue;
    try {
      await sendNotification(
        subscription,
        JSON.stringify({ id, title: deal.brand, body: deal.title }),
        {
          TTL: 3600,
          vapidDetails: {
            subject: site.origin,
            publicKey: pub,
            privateKey: priv,
          },
        },
      );
    } catch (e) {
      if ([404, 410].includes(e.statusCode))
        db.prepare("delete from subscriptions where endpoint=?").run(endpoint);
      else {
        console.error("발송 실패", e.statusCode);
        process.exitCode = 1;
      }
    }
  }
}
db.close();
