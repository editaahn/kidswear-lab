import { cache } from "react";
import { createClient } from "@supabase/supabase-js";
import names from "./brands.json";
import { deals, demo } from "./store";
import { day, participants } from "./domain";

async function reviewedNames(): Promise<string[]> {
  if (demo || !process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY)
    return [];
  const db = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_ANON_KEY,
  );
  const { data } = await db.rpc("reviewed_brand_names");
  return Array.isArray(data) ? data : [];
}

// Use the same public snapshot for metadata and the list rendered in this request.
export const catalog = cache(async () => {
  const today = day();
  const [published, reviewed] = await Promise.all([deals(), reviewedNames()]);
  const events = published.filter((x) => !x.end || x.end >= today);
  const registered = Array.from(
    new Set([
      ...(demo ? [] : names),
      ...reviewed,
      ...events.flatMap((x) => participants(x.brand)),
    ]),
  );
  return { today, events, registered };
});
