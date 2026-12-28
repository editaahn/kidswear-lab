import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { cache } from "react";
import { day, shift, type Deal } from "./domain";

export const demo = process.env.KIDSDEAL_DEMO === "1" || process.env.VERCEL_ENV === "preview";
export const origin =
  process.env.SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL
    : "http://localhost:3000");
export const deals = cache(async (): Promise<Deal[]> => {
  const now = day();
  if (demo)
    return [
      [
        "포포키즈",
        "포근한 맨투맨 기획전",
        "베이직 맨투맨과 조거 팬츠 최대 30% 할인",
        -2,
        0,
      ],
      [
        "미니버드",
        "데일리 아우터 위크",
        "키즈 바람막이와 점퍼 25% 할인",
        -3,
        2,
      ],
      [
        "리틀베어",
        "등원룩 세트 할인",
        "상하복 2세트 이상 구매 시 20% 할인",
        -1,
        4,
      ],
      [
        "코코스텝",
        "가벼운 발걸음 특가",
        "키즈 스니커즈 일부 색상 최대 40% 할인",
        0,
        6,
      ],
      [
        "메리데이",
        "매일 입는 코튼 컬렉션",
        "면 티셔츠 3장 구매 시 15% 할인",
        1,
        8,
      ],
      [
        "포포키즈",
        "신학기 가방 모음",
        "책가방과 보조 가방 세트 10% 할인",
        2,
        10,
      ],
    ].map(([brand, title, terms, a, b], i) => ({
      id: "sample-" + i,
      brand: String(brand),
      title: String(title),
      terms: String(terms),
      start: shift(now, Number(a)),
      end: shift(now, Number(b)),
      verified: now,
      url: "https://example.org/",
    }));
  if (process.env.SUPABASE_URL) {
    const db = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_ANON_KEY!,
      {
        global: {
          fetch: (input, options) =>
            fetch(input, { ...options, cache: "no-store" }),
        },
      },
    );
    const { data, error } = await db.rpc("current_deals");
    if (error) throw Error("Calendar unavailable");
    return data ?? [];
  }
  try {
    return JSON.parse(await readFile(".published.json", "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
});
