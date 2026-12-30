import { preview, type ShareParams } from "../../../../lib/share";
import { renderPreview } from "../../../../lib/share-image";
export const dynamic = "force-dynamic";
export async function GET(_request: Request, { params }: ShareParams) {
  const { kind, value } = await params;
  return renderPreview(await preview(kind, value));
}
