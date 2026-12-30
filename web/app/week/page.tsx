import { calendarMetadata } from "../../lib/seo";
import PublicCalendar from "../public-calendar";
export const metadata = calendarMetadata;
export const dynamic = "force-dynamic";
export default function Week() {
  return <PublicCalendar />;
}
