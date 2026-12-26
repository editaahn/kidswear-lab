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
    typeof p.fresh === "boolean" &&
    typeof p.closing === "boolean" &&
    (p.fresh || p.closing) &&
    (p.frequency === undefined || ["instant", "daily", "weekdays", "weekends"].includes(p.frequency)) &&
    (p.hour === undefined ? !p.frequency || p.frequency === "instant" :
      Number.isInteger(p.hour) && p.hour >= 0 && p.hour <= 23) &&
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
  // Existing subscribers opted into general news, not reminders.
  if (!p) return !closing;
  return (
    validPreferences(p) &&
    (p.scope === "all" || p.brands.includes(brand)) &&
    (closing ? p.closing : p.fresh)
  );
}

export function due(p: Preferences | null, now = new Date()) {
  if (!p?.frequency || p.frequency === "instant") return true;
  const korea = new Date(now.getTime() + 9 * 3600000);
  const weekend = [0, 6].includes(korea.getUTCDay());
  return korea.getUTCHours() === p.hour &&
    (p.frequency === "daily" || p.frequency === (weekend ? "weekends" : "weekdays"));
}
