export type Deal = {
  id: string;
  brand: string;
  title: string;
  start: string;
  end: string;
  terms: string;
  url: string;
  verified: string;
};
export const day = (now = Date.now()) =>
  new Date(now + 32400000).toISOString().slice(0, 10);
export function validDate(d: string) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(d) &&
    Number.isFinite(Date.parse(d)) &&
    new Date(d).toISOString().slice(0, 10) === d
  );
}
export const shift = (d: string, n: number) =>
  new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10);
export const monday = (d: string) =>
  shift(d, -((new Date(d).getUTCDay() + 6) % 7));
export const md = (d: string) => d.slice(5).replace("-", ".");
export function approved(
  rows: Record<string, string>[],
  hosts: Set<string>,
  today = day(),
): Deal[] {
  const seen = new Set<string>();
  return rows.map((x) => {
    const { id, brand, title, start, end, terms = "", url, verified } = x;
    if (
      x.state !== "승인" ||
      typeof terms !== "string" || terms.length > 1500 ||
      ![id, brand, title, start, end, url, verified].every(
        (v) => typeof v === "string" && v.trim() && v.length <= 1500,
      ) ||
      !/^[a-f0-9-]{36}$/.test(id) ||
      ![start, end, verified].every(validDate) ||
      start > end ||
      end < today ||
      verified > today
    )
      throw Error("Invalid approval");
    const u = new URL(url);
    if (
      u.protocol !== "https:" ||
      !hosts.has(u.host) ||
      u.username ||
      u.password
    )
      throw Error("Unknown merchant");
    const key = JSON.stringify([brand, u.href, start]);
    if (seen.has(key) || seen.has(id)) throw Error("Duplicate");
    seen.add(key);
    seen.add(id);
    return { id, brand, title, start, end, terms: terms.trim(), url: u.href, verified };
  });
}
export function weekly(items: Deal[], week: string, today: string) {
  return items
    .filter((x) => x.end >= today && x.end >= week && x.start <= shift(week, 6))
    .sort((a, b) => {
      const future = Number(a.start > today) - Number(b.start > today);
      return (
        future ||
        (a.start > today
          ? a.start.localeCompare(b.start)
          : a.end.localeCompare(b.end)) ||
        a.id.localeCompare(b.id)
      );
    });
}
