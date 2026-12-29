import Feedback from "./Feedback";
import { createClient } from "@supabase/supabase-js";
import names from "../lib/brands.json";
import { deals, demo } from "../lib/store";
import { day } from "../lib/domain";
import Calendar from "./calendar";
export const dynamic = "force-dynamic";
export default async function Home() {
  const today = day();
  const events = (await deals()).filter((x) => !x.end || x.end >= today);
  const registered: string[] = demo ? [] : [...names];
  if (!demo && process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY) {
    const db = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_ANON_KEY,
    );
    const { data } = await db.rpc("reviewed_brand_names");
    if (Array.isArray(data)) registered.push(...data);
  }
  return (
    <>
      <Calendar
        tracking={process.env.VERCEL_ENV === "preview" ? "sample" : !demo && process.env.VERCEL_ENV === "production" ? "live" : undefined}
        events={events}
        today={today}
        registered={registered}
        demo={demo}
      />
      <footer className="wrap">
        <Feedback demo={demo} />
        <span aria-hidden="true" className="mx-3 self-center">·</span>
        <a className="feedback-link" href="/privacy">개인정보 처리방침</a>
      </footer>
    </>
  );
}
