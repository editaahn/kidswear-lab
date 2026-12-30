import { preview, shareMetadata } from "../../../lib/share";
import PublicCalendar from "../../public-calendar";
export const dynamic = "force-dynamic";
type Props = { params: Promise<{ name: string }> };

export async function generateMetadata({ params }: Props) {
  return shareMetadata(await preview("brand", (await params).name));
}

export default async function Brand({ params }: Props) {
  const { name } = await params;
  const info = await preview("brand", name);
  return <PublicCalendar brand={info.value} />;
}
