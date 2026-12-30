import { publicOrigin } from "./site-origin";
import type { Metadata } from "next";
import { demo, origin } from "./store";

const previewHost = process.env.VERCEL_ENV === "preview" && process.env.VERCEL_URL;
export const home = new URL(
  "/",
  previewHost ? "https://" + previewHost :
    process.env.VERCEL_ENV === "production" ? publicOrigin : origin,
).href;
export const indexable =
  !demo &&
  process.env.VERCEL_ENV !== "preview" &&
  !process.env.CODEX_PREVIEW_HOST &&
  home.startsWith("https://");
const title = "꼬마핏 | 아동복 브랜드 할인 행사·기획전 캘린더";
const description =
  "이번 주 아동복 할인 행사와 키즈 브랜드 기획전을 날짜별로 확인하세요. 관심 브랜드를 저장하고 새로운 할인 소식을 하루 한 번 알림으로 받아보세요.";
const image = {
  url: new URL("/kkomafit-og.png", home).href,
  type: "image/png",
  width: 1200,
  height: 630,
  alt: "꼬마핏! 이번 주 아이 옷 할인 캘린더",
};

export const calendarMetadata: Metadata = {
  title,
  description,
  alternates: { canonical: home },
  robots: indexable
    ? { index: true, follow: true, "max-image-preview": "large" }
    : { index: false, follow: false },
  openGraph: {
    type: "website",
    locale: "ko_KR",
    siteName: "꼬마핏",
    url: home,
    title,
    description,
    images: [image],
  },
  twitter: { card: "summary_large_image", title, description, images: [image] },
};

export const website = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "꼬마핏",
  alternateName: "Kkomafit",
  url: home,
  description,
  inLanguage: "ko-KR",
};
