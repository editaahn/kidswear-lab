import Feedback from "./Feedback";
import { catalog } from "../lib/catalog";
import { demo } from "../lib/store";
import Calendar from "./calendar";

export default async function PublicCalendar({
  brand,
  eventId,
  initialWeek,
  notice,
}: {
  brand?: string;
  eventId?: string;
  initialWeek?: string;
  notice?: string;
} = {}) {
  const { today, events, registered } = await catalog();
  return (
    <>
      <Calendar
        tracking={
          process.env.VERCEL_ENV === "preview"
            ? "sample"
            : !demo && process.env.VERCEL_ENV === "production"
              ? "live"
              : undefined
        }
        events={brand ? events.filter((x) => x.brand === brand) : events}
        brand={brand}
        eventId={eventId}
        initialWeek={initialWeek}
        notice={notice}
        today={today}
        registered={registered}
        demo={demo}
      />
      <footer className="wrap">
        <Feedback demo={demo} />
        <span aria-hidden="true" className="mx-3 self-center">
          ·
        </span>
        <a className="feedback-link" href="/privacy">
          개인정보 처리방침
        </a>
      </footer>
    </>
  );
}
