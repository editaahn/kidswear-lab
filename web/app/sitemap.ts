import type { MetadataRoute } from "next";
import { home, indexable } from "../lib/seo";

export default function sitemap(): MetadataRoute.Sitemap {
  return indexable ? [{ url: home, changeFrequency: "daily" }] : [];
}
