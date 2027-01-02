"use client";
import LaunchNotice from "./LaunchNotice";
import { startTracking, track } from "../lib/track";
import BrandSearch from "./BrandSearch";
import { Tools } from "./tools";
import { Share, WeekShare } from "./Sharing";
import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  Share2,
  ChevronLeft,
  ChevronRight,
  Heart,
  Search,
  ChevronDown,
  ArrowUpRight,
  CalendarDays,
  X,
} from "lucide-react";
import {
  brandDeals, participants, cardBrands,
  sharePath,
  day,
  md,
  periodLabel,
  monday,
  weekly,
  shift,
  type Deal,
} from "../lib/domain";
const key = "kidsdeal.likes";
export default function Calendar({
  brand,
  eventId,
  initialWeek,
  notice,
  tracking,
  registered,
  demo,
  events,
  today,
}: {
  brand?: string;
  eventId?: string;
  initialWeek?: string;
  notice?: string;
  tracking?: "live" | "sample";
  registered: string[];
  demo: boolean;
  events: Deal[];
  today: string;
}) {
  const [jump, setJump] = useState("");
  const [sharing, setSharing] = useState(false);
  const sharedEvent = eventId
    ? events.find((x) => x.id === eventId)
    : undefined;
  const [week, go] = useState(
      initialWeek ??
        monday(
          sharedEvent && sharedEvent.start > today ? sharedEvent.start : today,
        ),
    ),
    [date, pick] = useState(""),
    [filter, choose] = useState<string[]>([]),
    [likes, save] = useState<string[]>([]),
    [hideSale, setHideSale] = useState(false),
    [liked, only] = useState(false),
    [open, show] = useState(false),
    [error, warn] = useState(false);
  useEffect(() => {
    if (tracking) startTracking(tracking === "sample");
    try {
      const stored = JSON.parse(localStorage.getItem(key) || "[]");
      if (Array.isArray(stored))
        save(stored.filter((x) => typeof x === "string"));
    } catch {
      warn(true);
    }
    const target =
      sharedEvent ?? events.find((x) => location.hash === "#event-" + x.id);
    if (target) setJump(target.id);
    if (target && target.start > today) go(monday(target.start));
    const id = setInterval(() => {
      if (day() !== today) location.reload();
    }, 30000);
    return () => clearInterval(id);
  }, [today]);
  function toggle(arr: string[], name: string) {
    return arr.includes(name) ? arr.filter((x) => x !== name) : [...arr, name];
  }
  function favorite(b: string) {
    if (!likes.includes(b)) track("favorite");
    setFavorites(toggle(likes, b));
  }
  function setFavorites(next: string[]) {
    save(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      warn(true);
    }
  }
  const all = brand
    ? brandDeals(events, brand, today)
    : weekly(events, week, today);
  const brands = Array.from(
    new Set([...registered, ...events.flatMap((x) => participants(x.brand)), ...likes]),
  ).sort((a, b) => a.localeCompare(b, "ko"));
  const visible = all.filter(
    (x) =>
      (!hideSale || x.kind !== "상설 할인") &&
      participants(x.brand).some(b => (!liked || likes.includes(b)) && (!filter.length || filter.includes(b))),
  );
  const active = (x: Deal, d: string) => x.start <= d && (!x.end || x.end >= d);
  const items = visible.filter((x) => !date || active(x, date));
  function move(n: number) {
    track("calendar");
    go(shift(week, n));
    pick("");
  }
  function reset() {
    setHideSale(false);
    only(false);
    choose([]);
    pick("");
  }
  const card = (x: Deal) => (
    <article
      data-shared={eventId === x.id || undefined}
      id={"event-" + x.id}
      key={x.id}
    >
      <a
        onClick={() => track("deal")}
        href={x.url}
        target="_blank"
        rel="noopener noreferrer"
      >
        <span className="sr-only">판매처 행사 새 탭에서 열기 · </span>
        <b className="brand">
          {cardBrands(x)}
          <ArrowUpRight size={20} aria-hidden="true" />
        </b>
        <h3>{x.title}</h3>
        {x.terms && <p className="line-clamp-2">{x.terms}</p>}
        <div className="flex items-center gap-2">
          <CalendarDays size={16} />
          {periodLabel(x, true)}
        </div>
      </a>
      <div className="card-actions flex items-center">
        {x.end === today ? (
          <span className="tag last">오늘 마감</span>
        ) : x.end === shift(today, 1) ? (
          <span className="tag soon">내일 마감</span>
        ) : null}
        <Share
          path={sharePath("event", x.id)}
          title={x.brand + " · " + x.title}
          text={
            x.brand +
            " · " +
            x.title +
            "\n" +
            periodLabel(x, true) +
            " | 꼬마핏"
          }
          className="card-share"
        />
        {participants(x.brand).length > 1 ? (
          <details className="group-favorites">
            <summary aria-label="참여 브랜드별 관심 설정">
              <Heart size={21} fill={participants(x.brand).some(b => likes.includes(b)) ? "#f5836a" : "none"} />
            </summary>
            {participants(x.brand).map(b => (
              <button key={b} aria-pressed={likes.includes(b)} onClick={() => favorite(b)}>
                <Heart size={16} fill={likes.includes(b) ? "#f5836a" : "none"} /> {b}
              </button>
            ))}
          </details>
        ) : <button
          aria-label={x.brand + " 관심 설정"}
          aria-pressed={likes.includes(x.brand)}
          onClick={() => favorite(x.brand)}
        >
          <Heart
            size={21}
            fill={likes.includes(x.brand) ? "#f5836a" : "none"}
          />
        </button>}
      </div>
    </article>
  );
  const tools = (
    <Tools
      brand={brand}
      brands={brands}
      likes={likes}
      saveLikes={setFavorites}
    />
  );
  const current = week === monday(today);
  const brandGroups = brand
    ? [
        { label: "진행 중", rows: items.filter((x) => x.start <= today) },
        { label: "예정", rows: items.filter((x) => x.start > today) },
      ]
    : [];
  return (
    <>
      <header>
        <div className="wrap flex items-center justify-between">
          <a className="logo" href="/">
            <img
              src="/kkomafit-transparent.svg"
              alt="꼬마핏! 홈"
              width="1152"
              height="384"
            />
          </a>
          {brand ? (
            <a className="pill" href="/">
              전체 행사 보기
            </a>
          ) : (
            tools
          )}
        </div>
      </header>
      {tracking === "sample" && (
        <a className="demo block" href="/?view=metrics">
          미리보기 · 이 탭의 유입 통계 확인하기 →
        </a>
      )}
      {demo && <div className="demo">미리보기 · 가상 행사 데이터입니다</div>}
      {!brand && <LaunchNotice />}
      <main className="wrap">
        {brand ? (
          <>
            <section className="brand-intro">
              <span className="eyebrow">브랜드 모아보기</span>
              <h1>{brand} 할인 행사</h1>
              <p>
                {items.length
                  ? "진행 중 " +
                    brandGroups[0].rows.length +
                    "건 · 예정 " +
                    brandGroups[1].rows.length +
                    "건"
                  : "아직 공개된 행사가 없어요. 새 할인이 시작되면 알려드릴게요."}
              </p>
              <div className="brand-controls">
                {tools}
                <button
                  className="pill"
                  aria-pressed={likes.includes(brand)}
                  onClick={() => favorite(brand)}
                >
                  <Heart
                    size={16}
                    fill={likes.includes(brand) ? "currentColor" : "none"}
                  />
                  {likes.includes(brand) ? "관심 브랜드" : "관심 추가"}
                </button>
                <Share
                  path={sharePath("brand", brand)}
                  title={brand + " 할인 행사"}
                  text={brand + " 할인 행사 모아보기 | 꼬마핏"}
                />
              </div>
            </section>
            {error && <p>관심 목록은 현재 화면에서만 유지됩니다.</p>}
            {brandGroups.map(
              ({ label, rows }) =>
                rows.length > 0 && (
                  <section key={label} className="mt-6">
                    <h2 className="mb-3">
                      {label} <em>{rows.length}</em>
                    </h2>
                    <EventGrid items={rows} jump="" clearJump={setJump}>
                      {card}
                    </EventGrid>
                  </section>
                ),
            )}
            <a className="all-deals" href="/">
              다른 브랜드 행사도 둘러보기 <ChevronRight size={16} />
            </a>
          </>
        ) : (
          <>
            {notice && (
              <p className="share-notice">
                {notice} 이번 주 행사를 보여드릴게요.
              </p>
            )}
            <section className="hero">
              <div>
                <span className="eyebrow">꼬마핏! 키즈딜</span>
                <h1>
                  {current ? "이번 주" : md(week) + " – " + md(shift(week, 6))}{" "}
                  아이 옷 할인
                </h1>
                <p>관심 브랜드 할인 행사를 알림으로 받아보세요.</p>
              </div>
              <img src="/pastel-puffer.webp" width="768" height="768" alt="" />
            </section>
            <section className="dates">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    aria-label="이전 주"
                    disabled={week <= monday(today)}
                    onClick={() => move(-7)}
                  >
                    <ChevronLeft />
                  </button>
                  <h2>
                    {md(week)} – {md(shift(week, 6))}
                  </h2>
                  <button aria-label="다음 주" onClick={() => move(7)}>
                    <ChevronRight />
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    aria-label="주간 할인 캘린더 공유"
                    onClick={() => setSharing(true)}
                  >
                    <Share2 size={18} />
                  </button>
                  <button
                    className="pill"
                    onClick={() => {
                      go(monday(today));
                      pick("");
                    }}
                  >
                    이번 주
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-7 gap-1 mt-3">
                {Array.from("월화수목금토일").map((label, i) => {
                  const d = shift(week, i);
                  return (
                    <button
                      key={d}
                      disabled={d < today}
                      aria-current={d === today ? "date" : undefined}
                      aria-pressed={date === d}
                      onClick={() => {
                        track("calendar");
                        pick(d === date ? "" : d);
                      }}
                      className={"date " + (d === today ? "today" : "")}
                    >
                      <span>{label}</span>
                      <b>{Number(d.slice(-2))}</b>
                      <small>
                        {d < today
                          ? "종료"
                          : visible.filter((x) => active(x, d)).length + "건"}
                      </small>
                    </button>
                  );
                })}
              </div>
            </section>
            <div className="filters flex flex-wrap items-center gap-2">
              <button
                className="pill"
                aria-pressed={!hideSale && !liked && !filter.length && !date}
                onClick={reset}
              >
                전체
              </button>
              <button
                className="pill"
                aria-pressed={liked}
                onClick={() => {
                  if (!liked) track("liked");
                  only(!liked);
                }}
              >
                <Heart size={16} fill={liked ? "currentColor" : "none"} />
                관심 브랜드
              </button>
              <button
                className="pill"
                aria-pressed={!!filter.length}
                onClick={() => {
                  track("brand");
                  show(true);
                }}
              >
                <Search size={16} aria-hidden="true" />
                브랜드{filter.length ? " " + filter.length : ""}
                <ChevronDown size={16} />
              </button>
              <label className="sale-filter">
                <input
                  type="checkbox"
                  checked={hideSale}
                  onChange={(e) => {
                    if (e.target.checked) track("exclude");
                    setHideSale(e.target.checked);
                  }}
                />
                상설 할인 제외하기
              </label>
            </div>
            {filter.length === 1 && registered.includes(filter[0]) && (
              <a className="brand-jump" href={sharePath("brand", filter[0])}>
                {filter[0]} 행사 모아보기 <ChevronRight size={16} />
              </a>
            )}
            {error && (
              <p>
                기기 저장을 사용할 수 없어 관심 목록은 현재 화면에서만
                유지됩니다.
              </p>
            )}
            {open && (
              <dialog
                className="brand-picker"
                ref={(d) => {
                  if (d && !d.open) d.showModal();
                }}
                onClose={() => show(false)}
              >
                <button
                  className="float-right"
                  onClick={() => show(false)}
                  aria-label="닫기"
                >
                  <X />
                </button>
                <h2>브랜드 선택</h2>
                <BrandSearch brands={brands}>
                  {(b) => (
                    <div key={b} className="brand-filter-row">
                      <label>
                        <input
                          type="checkbox"
                          checked={filter.includes(b)}
                          onChange={() => choose(toggle(filter, b))}
                        />
                        {b}
                      </label>
                      {registered.includes(b) && (
                        <a
                          className="brand-more"
                          href={sharePath("brand", b)}
                          aria-label={b + " 행사 모아보기"}
                        >
                          모아보기
                        </a>
                      )}
                      <button
                        aria-label={b + " 관심 설정"}
                        aria-pressed={likes.includes(b)}
                        onClick={() => favorite(b)}
                      >
                        <Heart fill={likes.includes(b) ? "#f5836a" : "none"} />
                      </button>
                    </div>
                  )}
                </BrandSearch>
                <div className="brand-actions">
                  <button onClick={() => choose([])}>초기화</button>
                  <button className="primary" onClick={() => show(false)}>
                    선택 완료
                  </button>
                </div>
              </dialog>
            )}
            <div className="flex items-center justify-between mb-4">
              <h2>
                {date
                  ? md(date)
                  : week === monday(today)
                    ? "이번 주"
                    : "선택한 주"}{" "}
                행사 <em>{items.length}</em>
              </h2>
              {date && <button onClick={() => pick("")}>주 전체 보기</button>}
            </div>
            <EventGrid
              key={JSON.stringify([week, date, filter, liked, hideSale])}
              items={items}
              insert={
                <section className="invite">
                  <p>같이 아이 키우는 친구에게도 알려주세요 💜</p>
                  <button className="primary" onClick={() => setSharing(true)}>
                    <Share2 size={16} />
                    {current
                      ? "이번 주 할인 정보 공유하기"
                      : "선택한 주 할인 정보 공유하기"}
                  </button>
                </section>
              }
              jump={jump}
              clearJump={setJump}
            >
              {card}
            </EventGrid>
            {!items.length && (
              <section className="empty">
                <CalendarDays size={32} />
                <h3>
                  {liked && !likes.length
                    ? "하트를 눌러 관심 브랜드를 저장하세요"
                    : date || liked || filter.length
                      ? "조건에 맞는 행사가 없어요"
                      : "이 주에 공개된 행사가 없어요"}
                </h3>
                <button
                  onClick={() => {
                    reset();
                    go(monday(today));
                  }}
                >
                  이번 주 전체 보기
                </button>
              </section>
            )}
            {sharing && (
              <WeekShare
                week={week}
                items={all}
                close={() => setSharing(false)}
              />
            )}
          </>
        )}
      </main>
    </>
  );
}

const batch = 30;

function EventGrid({
  items,
  jump,
  clearJump,
  insert,
  children,
}: {
  items: Deal[];
  jump: string;
  clearJump: (id: string) => void;
  insert?: ReactNode;
  children: (item: Deal) => ReactNode;
}) {
  const [limit, setLimit] = useState(batch);
  const more = useRef<HTMLButtonElement>(null);
  const hasMore = limit < items.length;
  // Leave at least one event below the invitation, even in short filtered lists.
  const split = insert && items.length > 5 ? Math.min(6, items.length - 1) : 0;

  useEffect(() => {
    if (!jump) return;
    const index = items.findIndex((item) => item.id === jump);
    if (index >= limit) {
      setLimit((Math.floor(index / batch) + 1) * batch);
      return;
    }
    document
      .getElementById("event-" + jump)
      ?.scrollIntoView({ block: "center" });
    clearJump("");
  }, [jump, items, limit, clearJump]);

  useEffect(() => {
    if (!hasMore || !more.current || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setLimit(limit + batch);
      },
      { rootMargin: "0px 0px 350px" },
    );
    observer.observe(more.current);
    return () => observer.disconnect();
  }, [limit, hasMore]);

  return (
    <>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {items.slice(0, split).map(children)}
        {split > 0 && insert}
        {items.slice(split, limit).map(children)}
      </div>
      {hasMore && (
        <div className="flex justify-center mt-4">
          <button
            ref={more}
            className="pill"
            onClick={() => setLimit(limit + batch)}
          >
            행사 더 보기
          </button>
        </div>
      )}
    </>
  );
}
