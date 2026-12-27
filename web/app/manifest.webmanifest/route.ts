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
    icons: [
      { src: "/kkomafit-192.png", sizes: "192x192", type: "image/png" },
      { src: "/kkomafit-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/kkomafit-maskable.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}

export const dynamic = "force-static";

export function GET() {
  return Response.json(manifest(), {
    headers: { "Content-Type": "application/manifest+json" },
  });
}
