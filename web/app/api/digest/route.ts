import { publicOrigin } from "../../../lib/site-origin";
import { validCron } from "../../../lib/digest-auth";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { configured, deliver, pushRpc } from "../../../lib/cloud-push";
import { origin, demo } from "../../../lib/store";
export const maxDuration = 60;
const issuer = "https://token.actions.githubusercontent.com";
const keys = createRemoteJWKSet(new URL(issuer + "/.well-known/jwks"));
const repo = "editaahn/kidswear-lab";
const ref = "refs/heads/main";
type Target = {
  endpoint: string;
  auth: string;
  p256dh: string;
  id: string;
  brand: string;
  title: string;
  n: number;
  lease: string;
};
export async function POST(req: Request) {
  if (demo || !configured) return new Response(null, { status: 503 });
  const auth = req.headers.get("authorization");
  if (!validCron(auth, process.env.PUSH_TOKEN)) {
    try {
      if (!auth?.startsWith("Bearer ")) throw Error();
      const { payload } = await jwtVerify(auth.slice(7), keys, {
        issuer,
        audience: process.env.VERCEL_ENV === "production" ? publicOrigin : new URL(origin).origin,
        algorithms: ["RS256"],
        clockTolerance: 10,
        maxTokenAge: "5m",
      });
      if (
        payload.repository_id !== "1490940734" ||
        payload.repository_owner_id !== "41330862" ||
        payload.repository !== repo ||
        payload.ref !== ref ||
        payload.workflow_ref !==
          repo + "/.github/workflows/web-push.yml@" + ref ||
        !["schedule", "workflow_dispatch"].includes(String(payload.event_name))
      )
        throw Error();
    } catch {
      return new Response(null, { status: 403 });
    }
  }
  const live = process.env.PUSH_LIVE === "1";
  const started = Date.now();
  let count = 0;
  let failed = 0;
  if (!live) {
    count = (await pushRpc("preview")).length;
  } else {
    // Reserve only the next concurrent group. Leave unstarted work for the next tick.
    while (count < 50 && Date.now() - started < 40000) {
      const targets: Target[] = await pushRpc("claim", { batch: 10 });
      if (!targets.length) break;
      if (targets.some(t => !t.lease)) throw Error("digest migration required");
      count += targets.length;
      const results = await Promise.all(
        targets.map(async (t) => {
          try {
            await deliver(t, {
              id: t.id,
              title: "꼬마핏! 새 할인 " + t.n + "건",
              body:
                t.brand +
                " · " +
                t.title.slice(0, 60) +
                (t.n > 1 ? " 외 " + (t.n - 1) + "건" : ""),
            });
            return { lease: t.lease, outcome: "sent" };
          } catch (error) {
            failed++;
            const status = (error as { statusCode?: number })?.statusCode;
            // Only retry explicit transient refusals. A timeout can mean acceptance.
            const retry = status === 429 || (status != null && status >= 500 && status < 600);
            return { lease: t.lease, outcome: retry ? "retry" : "unknown" };
          }
        }),
      );
      await pushRpc("finish", { results });
      if (targets.length < 10) break;
    }
  }
  return Response.json(
    { live, count, failed },
    { status: failed ? 502 : 200 },
  );
}
