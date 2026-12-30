import type { MetadataRoute } from "next";
import { home, indexable } from "../lib/seo";
import { catalog } from "../lib/catalog";
import { sharePath } from "../lib/domain";

export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!indexable) return [];
  const { registered } = await catalog();
  return [
    home,
    ...registered.map((brand) => new URL(sharePath("brand", brand), home).href),
  ].map((url) => ({ url, changeFrequency: "daily" }));
}
