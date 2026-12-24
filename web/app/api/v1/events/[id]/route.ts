import { deals } from "../../../../../lib/store";
import { day } from "../../../../../lib/domain";
export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const x = (await deals()).find((x) => x.id === id && (!x.end || x.end >= day()));
  return Response.json(x ?? null, {
    status: x ? 200 : 404,
    headers: { "Cache-Control": "no-store" },
  });
}
