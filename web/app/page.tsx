import { deals } from "../lib/store";
import { day } from "../lib/domain";
import Calendar from "./calendar";
export const dynamic = "force-dynamic";
export default async function Home() {
  const today = day();
  const events = (await deals()).filter((x) => !x.end || x.end >= today);
  return <Calendar events={events} today={today} />;
}
