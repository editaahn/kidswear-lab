import type { MetadataRoute } from "next";
function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "꼬마핏 · 아동복 할인 캘린더",
    short_name: "꼬마핏",
    lang: "ko",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#fffdf8",
    theme_color: "#fffdf8",
    icons: [192, 512].map((n) => ({
      src: "/" + n + ".png",
      sizes: n + "x" + n,
      type: "image/png",
    })),
  };
}

export const dynamic = "force-static";

export function GET() {
  return Response.json(manifest(), {
    headers: { "Content-Type": "application/manifest+json" },
  });
}
