import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { home, indexable } from "./seo";
import { catalog } from "./catalog";
import {
  brandDeals,
  imagePath,
  monday,
  periodLabel,
  sharePath,
  validDate,
  weekly,
  weekSummary,
  weekHighlights,
  type Deal,
  type ShareKind,
} from "./domain";

export type ShareParams = { params: Promise<{ kind: string; value: string }> };
export type Preview = {
  kind: ShareKind;
  value: string;
  kicker: string;
  title: string;
  description: string;
  picks: (Deal & { discount?: string })[];
  expired?: boolean;
};

export const preview = cache(
  async (kind: string, value: string): Promise<Preview> => {
    if (kind === "week") {
      if (
        !validDate(value) ||
        value < "2000-01-01" ||
        value > "2100-01-01" ||
        monday(value) !== value
      )
        notFound();
    } else if (kind === "event") {
      if (!/^(?:[a-f0-9-]{36}|sample-\d+)$/.test(value)) notFound();
    } else if (kind !== "brand") notFound();

    const { today, registered, events } = await catalog();
    if (kind === "brand") {
      // Next may pass an encoded Korean slug to metadata and a decoded slug to the page.
      if (!registered.includes(value)) {
        try {
          value = decodeURIComponent(value);
        } catch {
          notFound();
        }
        if (!registered.includes(value)) notFound();
      }
      const items = brandDeals(events, value, today);
      const count = items.filter((x) => x.start <= today).length;
      const summary = items.length
        ? "진행 중 " + count + "건 · 예정 " + (items.length - count) + "건"
        : "새 할인 소식을 알림으로 받아보세요";
      return {
        kind,
        value,
        kicker: "브랜드 모아보기",
        title: value + " 할인 행사",
        description: summary,
        picks: items.slice(0, 3),
      };
    }
    if (kind === "event") {
      const x = events.find((x) => x.id === value);
      if (x)
        return {
          kind,
          value,
          kicker: x.brand,
          title: x.title,
          description: [periodLabel(x, true), x.terms]
            .filter(Boolean)
            .join(" · "),
          picks: [],
        };
    }
    if (kind === "week" && value >= monday(today)) {
      const items = weekly(events, value, today);
      const { range, counts } = weekSummary(items, value);
      const picks = weekHighlights(items, today);
      return {
        kind,
        value,
        kicker: range,
        title: "아이 옷 할인 캘린더",
        description: counts,
        picks,
      };
    }
    return {
      kind,
      value,
      expired: true,
      kicker: "꼬마핏",
      title:
        kind === "week"
          ? "이미 지난 일정이에요."
          : "종료되었거나 공개가 끝난 행사예요.",
      description: "이번 주 할인 행사를 확인해 보세요.",
      picks: [],
    };
  },
);

export function shareMetadata(info: Preview): Metadata {
  const { kind, value, kicker, description } = info;
  const title =
    (kind === "brand" ? "" : kicker + " · ") +
    info.title.slice(0, 80) +
    " | 꼬마핏";
  const url = new URL(sharePath(kind, value), home).href;
  const images = [
    {
      url: new URL(imagePath(kind, value), home).href,
      width: 1200,
      height: 630,
      type: "image/png",
      alt: title,
    },
  ];
  const summary = description.slice(0, 160);
  return {
    title,
    description: summary,
    alternates: { canonical: kind === "brand" ? url : home },
    robots: { index: indexable && kind === "brand", follow: indexable },
    openGraph: {
      type: "website",
      locale: "ko_KR",
      siteName: "꼬마핏",
      title,
      description: summary,
      url,
      images,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description: summary,
      images,
    },
  };
}
