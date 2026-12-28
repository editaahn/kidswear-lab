"use client";
import { useState } from "react";
import { day, shift } from "../../lib/domain";
import { isVisit, type Report, type Source } from "../../lib/traffic";
import { sampleVisit } from "../../lib/track";
import Traffic from "./Traffic";
import "./office.css";

function sample(days: number, real: boolean): Report {
  const today = day();
  const daily = Array.from({ length: days }, (_, i) => {
    const date = shift(today, i - days + 1);
    const visits = real
      ? 0
      : [82, 118, 103, 149, 176, 128, 191][(30 + i - days) % 7];
    return { date, visits, subscriptions: Math.round(visits * 0.09) };
  });
  const visits = daily.reduce((n, r) => n + r.visits, 0);
  const subscribed = daily.reduce((n, r) => n + r.subscriptions, 0);
  if (real) {
    const s = sampleVisit();
    if (!s || !isVisit(s) || day(s.last) !== today)
      return { visits: 0, daily, sources: [], actions: {} };
    daily[days - 1].visits = 1;
    return {
      visits: 1,
      daily,
      sources: [{ source: s.source, visits: 1, subscriptions: 0 }],
      actions: Object.fromEntries(s.seen.map((a) => [a, 1])),
    };
  }
  const count = (p: number) => Math.round(visits * p);
  const split = (total: number, from: number, to: number) =>
    Math.round(total * to) - Math.round(total * from);
  const channels: Source[] = [
    "kakao",
    "naver",
    "instagram",
    "direct",
    "google",
  ];
  const shares = [0, 0.44, 0.68, 0.84, 0.94, 1],
    signups = [0, 0.52, 0.71, 0.85, 0.96, 1];
  return {
    daily,
    visits,
    actions: {
      subscribed,
      alerts: count(0.29),
      apply: count(0.16),
      favorite: count(0.24),
      deal: count(0.55),
      liked: count(0.18),
      brand: count(0.34),
      calendar: count(0.21),
      request: count(0.03),
      exclude: count(0.12),
      share: count(0.08),
    },
    sources: channels.map((source, i) => ({
      source,
      visits: split(visits, shares[i], shares[i + 1]),
      subscriptions: split(subscribed, signups[i], signups[i + 1]),
    })),
  };
}
export default function SampleTraffic() {
  const [real, select] = useState(false);
  return (
    <main className="wrap">
      <section className="office">
        <div className="bar">
          <h1>운영실 미리보기</h1>
          <a className="ml-auto" href="/">
            행사 둘러보기 ↗
          </a>
        </div>
        <div className="bar">
          <button aria-pressed={!real} onClick={() => select(false)}>
            예시 데이터
          </button>
          <button aria-pressed={real} onClick={() => select(true)}>
            이 탭의 테스트 방문
          </button>
        </div>
        <small>
          {real
            ? "이 탭에서 행사 화면을 열고 기능을 눌러 보세요. 신청 완료는 실제 구독이 필요해 미리보기에서 집계하지 않습니다."
            : "화면 확인용 가상 통계입니다. 운영 데이터는 포함되지 않습니다."}
        </small>
        <Traffic
          key={String(real)}
          sample
          load={async (days) => sample(days, real)}
        />
      </section>
    </main>
  );
}
