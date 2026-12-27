import { createClient } from "@supabase/supabase-js";
import { sendNotification } from "web-push";
import { openPush } from "./lib/push.ts";
import { digest } from "./lib/digest.mjs";
import { setTimeout as sleep } from "node:timers/promises";

const live = process.argv.includes("--send");
const watch = process.argv.includes("--watch");
const { SUPABASE_URL, SUPABASE_ANON_KEY, SITE_URL } = process.env;
if (process.env.KIDSDEAL_DEMO === "1" || !SUPABASE_URL || !SUPABASE_ANON_KEY)
  throw Error("공개 행사 DB 설정을 확인하세요.");
if (live && (!SITE_URL || new URL(SITE_URL).protocol !== "https:"))
  throw Error("HTTPS SITE_URL을 설정하세요.");
const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const db = openPush();
const { pub, priv } = db.prepare("SELECT pub,priv FROM vapid WHERE id=1").get();
const send = live
  ? (sub, payload) =>
      sendNotification(sub, payload, {
        TTL: 3600,
        timeout: 15000,
        vapidDetails: {
          subject: new URL(SITE_URL).origin,
          publicKey: pub,
          privateKey: priv,
        },
      })
  : undefined;
do {
  try {
    const { data, error } = await client
      .rpc("current_deals")
      .abortSignal(AbortSignal.timeout(30000));
    if (
      error ||
      !Array.isArray(data) ||
      data.length >= 1000 ||
      data.some(
        (d) =>
          !/^[a-f0-9-]{36}$/.test(d.id) ||
          !d.brand ||
          typeof d.title !== "string",
      )
    )
      throw Error("calendar");
    const result = await digest(db, data, new Date(), send);
    console.log(new Date().toISOString(), live ? "발송" : "모의 실행", result);
    if (result.failed && !watch) process.exitCode = 1;
  } catch (error) {
    console.error(
      "알림 처리 실패",
      error.message === "calendar" ? "공개 행사 조회" : error.name,
    );
    if (!watch) process.exitCode = 1;
  }
  if (watch) await sleep(300000);
} while (watch);
db.close();
