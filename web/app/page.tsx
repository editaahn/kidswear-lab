import SampleTraffic from "./office/SampleTraffic";
import type { Metadata } from "next";
import { calendarMetadata, website } from "../lib/seo";
import Calendar from "./public-calendar";
import Office from "./office/Client";
export const dynamic = "force-dynamic";
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}): Promise<Metadata> {
  const { view } = await searchParams;
  if (view === "admin" || view === "metrics") {
    return { title: "꼬마핏 운영실", robots: { index: false, follow: false } };
  }
  return calendarMetadata;
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  if (process.env.VERCEL_ENV === "preview" && (await searchParams).view === "metrics")
    return <SampleTraffic />;
  const url = process.env.SUPABASE_URL || "",
    key = process.env.SUPABASE_ANON_KEY || "";
  const direct =
    process.env.KIDSDEAL_OFFICE === "preview" ||
    process.env.VERCEL_ENV === "production";
  if (
    direct &&
    (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) ||
      !/^sb_publishable_[\w-]+$/.test(key))
  )
    throw Error("운영실 공개 키 설정 오류");
  if (
    (direct || process.env.KIDSDEAL_OFFICE) &&
    (await searchParams).view === "admin"
  )
    return (
      <main className="wrap">
        <Office
          local={!process.env.SUPABASE_URL}
          preview={direct ? { url, key } : undefined}
        />
      </main>
    );
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(website).replace(/</g, "\\u003c") }}
      />
      <Calendar />
    </>
  );
}
