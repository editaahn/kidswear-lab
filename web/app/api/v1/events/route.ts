import { deals } from "../../../../lib/store";
import { participants, weekly, day, monday, validDate } from "../../../../lib/domain";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const date = q.get("week") ?? day();
  if (!validDate(date) || date < "2000-01-01" || date > "2100-01-01")
    return new Response(null, { status: 400 });
  const brands = q.getAll("brand");
  return Response.json(
    weekly(await deals(), monday(date), day()).filter(
      (x) => !brands.length || participants(x.brand).some(b => brands.includes(b)),
    ),
    { headers: { "Cache-Control": "no-store" } },
  );
}
