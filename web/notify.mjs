import { matches, due } from "./lib/alerts.ts";
import { day, shift } from "./lib/domain.ts";
const closing = process.argv.includes("--closing");
import { openPush, validSubscription } from "./lib/push.ts";
import { sendNotification } from "web-push";
const id = process.argv[2];
const live = process.argv.includes("--send");
const site = new URL(process.env.SITE_URL || "http://localhost:3000");
const db = openPush();
const subscriptions = db
  .prepare("select endpoint,auth,p256dh,preferences from subscriptions")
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
if (closing && deal.end !== shift(day(), 1))
  throw Error("한국 시간 기준 내일 종료되는 행사만 발송할 수 있습니다.");
const now = new Date();
const targets = subscriptions.filter((s) => {
  const prefs = s.preferences ? JSON.parse(s.preferences) : null;
  return matches(prefs, deal.brand, closing) && due(prefs, now);
});
console.log(
  closing ? "종료 하루 전" : "새로운 할인 행사",
  deal.brand,
  deal.title,
  targets.length,
  live ? "발송" : "미리보기",
);
if (live) {
  if (site.protocol !== "https:")
    throw Error("공개 HTTPS SITE_URL을 설정하세요.");
  const { pub, priv } = db
    .prepare("select pub,priv from vapid where id=1")
    .get();
  for (const { endpoint, auth, p256dh } of targets) {
    const subscription = { endpoint, keys: { auth, p256dh } };
    if (!validSubscription(subscription)) continue;
    try {
      await sendNotification(
        subscription,
        JSON.stringify({
          id,
          title: (closing ? "내일 종료 · " : "새 할인 · ") + deal.brand,
          body: deal.title,
        }),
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
