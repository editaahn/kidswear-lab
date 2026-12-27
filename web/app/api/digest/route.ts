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
};
export async function POST(req: Request) {
  if (demo || !configured) return new Response(null, { status: 503 });
  try {
    const auth = req.headers.get("authorization");
    if (!auth?.startsWith("Bearer ")) throw Error();
    const { payload } = await jwtVerify(auth.slice(7), keys, {
      issuer,
      audience: new URL(origin).origin,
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
  const live = process.env.PUSH_LIVE === "1";
  const targets: Target[] = await pushRpc(live ? "claim" : "preview");
  let failed = 0;
  if (live) {
    for (let i = 0; i < targets.length; i += 10) {
      await Promise.all(
        targets.slice(i, i + 10).map(async (t) => {
          try {
            await deliver(t, {
              id: t.id,
              title: "(광고) 꼬마핏 · 새 할인 " + t.n + "건",
              body:
                t.brand +
                " · " +
                t.title.slice(0, 60) +
                (t.n > 1 ? " 외 " + (t.n - 1) + "건" : "") +
                "\n수신 거부는 꼬마핏 알림 설정에서",
            });
          } catch {
            failed++;
          }
        }),
      );
    }
  }
  return Response.json(
    { live, count: targets.length, failed },
    { status: failed ? 502 : 200 },
  );
}
