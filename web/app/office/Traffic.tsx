"use client";
import { useEffect, useState, useRef } from "react";
import {
  Activity,
  ArrowUpRight,
  BellRing,
  ChartNoAxesCombined,
  MousePointerClick,
  RefreshCw,
} from "lucide-react";
import { features, sources, rate, type Report } from "../../lib/traffic";
import "./traffic.css";

const number = (n: number) => n.toLocaleString("ko-KR");
export default function Traffic({
  load,
  sample = false,
}: {
  load: (days: number) => Promise<Report>;
  sample?: boolean;
}) {
  const [open, toggle] = useState(sample);
  const [days, period] = useState(7);
  const [data, set] = useState<Report>();
  const [failed, fail] = useState(false);
  const [refresh, reload] = useState(0);
  const reader = useRef(load);
  useEffect(() => {
    reader.current = load;
  }, [load]);
  useEffect(() => {
    if (!open) return;
    let stopped = false;
    set(undefined);
    fail(false);
    reader
      .current(days)
      .then((d) => {
        if (!stopped) set(d);
      })
      .catch(() => {
        if (!stopped) fail(true);
      });
    return () => {
      stopped = true;
    };
  }, [days, open, refresh]);
  return (
    <section className="metrics">
      {!sample && (
        <button
          className="metrics-toggle"
          aria-expanded={open}
          onClick={() => toggle(!open)}
        >
          <ChartNoAxesCombined size={18} />
          유입·전환 통계 <span>{open ? "접기" : "보기"}</span>
        </button>
      )}
      {open && (
        <>
          <div className="bar">
            <h2>유입·전환 통계</h2>
            <div className="metrics-controls">
              {[1, 7, 30].map((n) => (
                <button
                  key={n}
                  aria-pressed={n === days}
                  onClick={() => period(n)}
                >
                  {n === 1 ? "오늘" : "최근 " + n + "일"}
                </button>
              ))}
              <button
                aria-label="통계 새로고침"
                onClick={() => reload(refresh + 1)}
              >
                <RefreshCw size={16} />
              </button>
            </div>
          </div>
          {failed ? (
            <p role="alert">
              통계를 불러오지 못했습니다. 다시 로그인하거나 새로고침해 주세요.
            </p>
          ) : !data ? (
            <p role="status">통계를 불러오고 있어요.</p>
          ) : (
            <Results data={data} />
          )}
        </>
      )}
    </section>
  );
}

function Results({ data }: { data: Report }) {
  const { visits: v, daily, actions: a, sources: rows } = data;
  const n = a.subscribed || 0,
    clicks = a.deal || 0,
    apply = a.apply || 0;
  const highest = Math.max(1, ...daily.map((r) => r.visits));
  const cards = [
    [Activity, "방문 수", number(v), "탭별 방문 기준"],
    [
      ArrowUpRight,
      "행사 클릭률",
      rate(clicks, v),
      "행사 클릭 방문 " + number(clicks) + "회",
    ],
    [BellRing, "알림 신청률", rate(n, v), "신규 신청 방문 " + number(n) + "회"],
    [
      MousePointerClick,
      "신청 완료율",
      rate(n, apply),
      number(apply) + "회 중 " + number(n) + "회 완료",
    ],
  ] as const;
  const stages = [
    ["전체 방문", v],
    ["알림 설정 열기", a.alerts || 0],
    ["신청 버튼 클릭", apply],
    ["신규 신청 완료", n],
  ] as const;
  return (
    <>
      <small>
        {daily[0]?.date} – {daily.at(-1)?.date} · 한국 시간 · 오늘 포함
      </small>
      <div className="metrics-cards">
        {cards.map(([Icon, label, value, caption]) => (
          <div key={label}>
            <div>
              <Icon size={17} />
              {label}
            </div>
            <strong>{value}</strong>
            <small>{caption}</small>
          </div>
        ))}
      </div>
      {!v && <p>이 기간에는 기록된 방문이 없습니다.</p>}
      <div className="metric-grid">
        <section>
          <h3>
            일별 방문 <small>단위 · 방문</small>
          </h3>
          <div className="daily-bars">
            {daily.map((r, i) => (
              <div
                key={r.date}
                title={
                  r.date +
                  " · 방문 " +
                  number(r.visits) +
                  " · 신청 " +
                  r.subscriptions
                }
              >
                <div>
                  {daily.length <= 7 && <small>{number(r.visits)}</small>}
                  <i
                    style={{
                      height: Math.max(1, (110 * r.visits) / highest),
                      maxWidth: 58,
                    }}
                  />
                </div>
                <span>
                  {daily.length <= 7 || i % 7 === 0
                    ? r.date.slice(5).replace("-", "/")
                    : ""}
                </span>
              </div>
            ))}
          </div>
        </section>
        <section>
          <h3>
            알림 신청 단계 <small>전체 방문 대비</small>
          </h3>
          {stages.map(([label, count]) => (
            <div className="metric-line" key={label}>
              <span>{label}</span>
              <b>{number(count)}</b>
              <em>{rate(count, v)}</em>
              <div>
                <i style={{ width: v ? (100 * count) / v + "%" : "0%" }} />
              </div>
            </div>
          ))}
        </section>
        <section>
          <h3>유입 경로</h3>
          <table>
            <thead>
              <tr>
                <th>경로</th>
                <th>방문</th>
                <th>비중</th>
                <th>신청</th>
                <th>신청률</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.source}>
                  <td>{sources[r.source]}</td>
                  <td>{number(r.visits)}</td>
                  <td>{rate(r.visits, v)}</td>
                  <td>{r.subscriptions}</td>
                  <td>{rate(r.subscriptions, r.visits)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <small>집계된 경로가 없습니다.</small>}
        </section>
        <section>
          <h3>
            기능별 클릭률 <small>클릭한 방문 수 · 비율</small>
          </h3>
          {(Object.keys(features) as (keyof typeof features)[])
            .sort((x, y) => (a[y] || 0) - (a[x] || 0))
            .map((key) => (
              <div className="metric-line" key={key}>
                <span>{features[key]}</span>
                <b>{number(a[key] || 0)}</b>
                <em>{rate(a[key] || 0, v)}</em>
                <div>
                  <i
                    style={{
                      width: v ? (100 * (a[key] || 0)) / v + "%" : "0%",
                    }}
                  />
                </div>
              </div>
            ))}
        </section>
      </div>
      <div className="metric-notes">
        <small>
          같은 탭에서 30분간 측정된 활동이 없으면 새 방문으로 셉니다. 같은
          기능의 반복 클릭은 방문당 한 번만 집계합니다.
        </small>
        <small>
          신청률은 전체 방문 중 새 구독을 저장한 비율입니다. 완료율은 신청
          버튼을 누른 방문 중 저장에 성공한 비율입니다. 설정 변경은 제외합니다.
        </small>
        <small>
          유입 경로는 최초 방문의 캠페인 태그, 앱 또는 이전 사이트로 구분합니다.
          출처가 전달되지 않으면 직접·출처 미상으로 표시합니다.
        </small>
      </div>
    </>
  );
}
