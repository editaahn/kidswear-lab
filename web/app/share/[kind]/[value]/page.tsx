import { notFound } from "next/navigation";
import {
  preview,
  shareMetadata,
  type ShareParams,
} from "../../../../lib/share";
import PublicCalendar from "../../../public-calendar";
export const dynamic = "force-dynamic";

async function shared(params: ShareParams["params"]) {
  const { kind, value } = await params;
  if (kind !== "week" && kind !== "event") notFound();
  return preview(kind, value);
}

export async function generateMetadata({ params }: ShareParams) {
  return shareMetadata(await shared(params));
}

export default async function SharedCalendar({ params }: ShareParams) {
  const info = await shared(params);
  if (info.expired) return <PublicCalendar notice={info.title} />;
  return info.kind === "event" ? (
    <PublicCalendar eventId={info.value} />
  ) : (
    <PublicCalendar initialWeek={info.value} />
  );
}
