import { acceptsOrigin } from "./site-origin";
import { createClient } from "@supabase/supabase-js";
import { sendNotification } from "web-push";
import { validPreferences, type Preferences } from "./alerts";
import { validSubscription } from "./push";
import { isVisit, type Visit } from "./traffic";
import { origin } from "./store";

export const cloudPush = !!(process.env.VERCEL || process.env.PUSH_TOKEN);
export const configured = !!(
  process.env.PUSH_TOKEN &&
  process.env.VAPID_PUBLIC_KEY &&
  process.env.VAPID_PRIVATE_KEY &&
  process.env.SUPABASE_URL &&
  process.env.SUPABASE_ANON_KEY &&
  origin.startsWith("https://")
);

export async function pushRpc(
  op: string,
  args: Record<string, unknown> = {},
  visit?: Visit,
) {
  const db = createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data, error } =
    visit && op === "add"
      ? await db.rpc("register_with_visit", {
          token: process.env.PUSH_TOKEN,
          args,
          visit_id: visit.id,
          channel: visit.source,
        })
      : await db.rpc("web_push", {
          op,
          args,
          token: process.env.PUSH_TOKEN,
        });
  if (error) throw Error("push db unavailable");
  return data;
}

type Device = { endpoint: string; auth: string; p256dh: string };
export async function deliver(
  { endpoint, auth, p256dh }: Device,
  message: { id: string; title: string; body: string },
) {
  const sub = { endpoint, keys: { auth, p256dh } };
  if (!validSubscription(sub)) throw Error("invalid subscription");
  try {
    await sendNotification(sub, JSON.stringify(message), {
      TTL: message.id === "test" ? 120 : 3600,
      timeout: 10000,
      vapidDetails: {
        subject: new URL(origin).origin,
        publicKey: process.env.VAPID_PUBLIC_KEY!,
        privateKey: process.env.VAPID_PRIVATE_KEY!,
      },
    });
  } catch (error) {
    if ([404, 410].includes((error as { statusCode: number }).statusCode))
      await pushRpc("remove", { endpoint, auth, p256dh });
    throw error;
  }
}

export async function handleCloud(
  req: Request,
  input: {
    visit?: unknown;
    action: string;
    subscription: { endpoint: string; keys: { auth: string; p256dh: string } };
    preferences: Preferences;
  },
) {
  if (!configured) return new Response(null, { status: 503 });
  if (!acceptsOrigin(req, origin))
    return new Response(null, { status: 403 });
  const { action, preferences: p } = input;
  if (
    typeof action !== "string" ||
    !["add", "update", "status", "remove", "test"].includes(action)
  )
    return new Response(null, { status: 400 });
  const {
    endpoint,
    keys: { auth, p256dh },
  } = input.subscription;
  const device = { endpoint, auth, p256dh };
  let preferences;
  if (action === "add" || action === "update") {
    if (!validPreferences(p)) return new Response(null, { status: 400 });
    preferences = {
      scope: p.scope,
      brands: p.scope === "all" ? [] : p.brands,
      hour: p.hour,
      frequency: "daily",
      fresh: true,
      closing: false,
    };
  }
  try {
    const result = await pushRpc(
      action,
      { ...device, preferences },
      process.env.VERCEL_ENV === "production" && isVisit(input.visit)
        ? input.visit
        : undefined,
    );
    if (action === "test") {
      if (!result.active) return new Response(null, { status: 429 });
      await deliver(device, {
        id: "test",
        title: "꼬마핏 테스트 알림",
        body: "알림을 누르면 꼬마핏 홈이 열려요.",
      });
    }
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return new Response(null, { status: 502 });
  }
}
