export type Preferences = {
  scope: "favorites" | "all";
  brands: string[];
  fresh: boolean;
  closing: boolean;
  frequency?: "instant" | "daily" | "weekdays" | "weekends";
  hour?: number;
};
export function validPreferences(p: Preferences) {
  return (
    !!p &&
    (p.scope === "favorites" || p.scope === "all") &&
    p.fresh === true && p.closing === false && p.frequency === "daily" &&
    typeof p.hour === "number" && Number.isInteger(p.hour) && p.hour >= 0 && p.hour <= 23 &&
    Array.isArray(p.brands) &&
    p.brands.length <= 150 &&
    p.brands.every((b) => typeof b === "string" && b.trim() && b.length <= 80)
  );
}
export function matches(
  p: Preferences | null,
  brand: string,
  closing: boolean,
) {
  if (closing) return false;
  if (!p) return true;
  if (p.frequency && !["instant", "daily"].includes(p.frequency)) return false;
  return validPreferences({...p, closing:false, frequency:"daily", hour:p.hour ?? 10}) &&
    (p.scope === "all" || brand.split(", ").some(b => p.brands.includes(b)));
}

export function due(p: Preferences | null, now = new Date()) {
  return new Date(now.getTime() + 9 * 3600000).getUTCHours() === (p?.hour ?? 10);
}
