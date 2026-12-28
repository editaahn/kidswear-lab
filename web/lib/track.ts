import { channel, fresh, isVisit, type Action, type Visit } from "./traffic";
type Session = Visit & { last: number; seen: Action[] };
const key = "kkomafit.visit.v1";
let memory: Session | undefined;
let mode: "live" | "sample" | undefined;
export function startTracking(sample: boolean) {
  if (
    navigator.doNotTrack === "1" ||
    /bot\b|crawler|spider|headless/i.test(navigator.userAgent)
  )
    return;
  mode = sample ? "sample" : "live";
  track("visit");
}
function session() {
  const now = Date.now();
  if (!memory)
    try {
      const prior = JSON.parse(sessionStorage.getItem(key) || "null");
      if (isVisit(prior) && Array.isArray((prior as Session).seen))
        memory = prior as Session;
    } catch {}
  if (!memory || !fresh(memory.last, now)) {
    memory = {
      id: crypto.randomUUID(),
      source: channel(
        new URL(location.href),
        document.referrer,
        navigator.userAgent,
        matchMedia("(display-mode: standalone)").matches,
      ),
      last: now,
      seen: [],
    };
  }
  memory.last = now;
  return memory;
}
export function attribution(): Visit | undefined {
  if (mode !== "live") return;
  try {
    const { id, source } = session();
    return { id, source };
  } catch {
    return;
  }
}
export function track(action: Action) {
  if (!mode) return;
  try {
    const s = session();
    const already = s.seen.includes(action);
    if (!already) s.seen.push(action);
    try {
      sessionStorage.setItem(key, JSON.stringify(s));
    } catch {}
    if (already || mode === "sample") return;
    void fetch("/api/traffic", {
      method: "POST",
      keepalive: true,
      referrerPolicy: "origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: s.id, source: s.source, action }),
    }).catch(() => {});
  } catch {
    /* Analytics must not interrupt the primary action. */
  }
}
export function sampleVisit(): Session | undefined {
  try {
    return JSON.parse(sessionStorage.getItem(key) || "null") ?? undefined;
  } catch {
    return;
  }
}
