export const publicOrigin = "https://www.kkoma.fit";
const legacyOrigin = "https://kkomafit.vercel.app";

export function siteOrigin(current: string) {
  return current === legacyOrigin ? publicOrigin : current;
}

export function acceptsOrigin(request: Request, configured: string) {
  const source = request.headers.get("origin");
  if (!source || source !== new URL(request.url).origin) return false;
  const expected = new URL(configured).origin;
  return source === expected ||
    (process.env.VERCEL_ENV === "production" && siteOrigin(source) === publicOrigin);
}
