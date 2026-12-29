"use client";
import { useState, useEffect, useMemo } from "react";
import { previewApi, type PreviewConfig } from "./preview-api";
import { day } from "../../lib/domain";
import { type Catalog, type Edit, type Feed, merge } from "./model";
import FeedbackInbox, { type FeedbackRow } from "./FeedbackInbox";
import Traffic from "./Traffic";
import Editor from "./Editor";
import List from "./List";
import "./office.css";

const key = "kidsdeal.admin.v1";
type Snapshot = { requests?: {name: string; created_at: string}[] | null; catalog: Catalog; revision: number };
export default function Office({
  local,
  preview,
}: {
  local: boolean;
  preview?: PreviewConfig;
}) {
  const [snapshot, set] = useState<Snapshot>(),
    [edit, open] = useState<Edit>(),
    [busy, lock] = useState(false),
    [message, say] = useState(""),
    [feed, report] = useState<Feed>();
  function expire() {
    report(undefined);
    set(undefined);
    open(undefined);
  }
  const direct = useMemo(
    () => (preview ? previewApi(preview, expire) : null),
    [preview],
  );
  async function api<T = void>(
    action: string,
    body?: Parameters<ReturnType<typeof previewApi>>[1],
  ): Promise<T> {
    if (direct) return direct(action, body, snapshot?.catalog);
    const res = await fetch("/?view=admin&action=" + action, {
      method: body ? "POST" : "GET",
      cache: "no-store",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) {
      if (res.status === 401) {
        report(undefined);
        set(undefined);
        open(undefined);
      }
      throw Error(
        res.status === 409
          ? "목록이 변경됐습니다. 새로고침 후 다시 시도하세요."
          : res.status === 401
            ? "다시 로그인하세요."
            : res.status === 400 && text
              ? text
              : "요청 실패 · 로그인 정보와 운영자 권한을 확인하세요.",
      );
    }
    return JSON.parse(text || "{}");
  }
  async function run(fn: () => Promise<void>) {
    lock(true);
    say("");
    try {
      await fn();
    } catch (e) {
      say((e as Error).message);
    } finally {
      lock(false);
    }
  }
  async function load() {
    const data = await api<Snapshot>("load");
    if (local) {
      const saved = localStorage.getItem(key);
      if (saved) {
        const previous: Catalog = JSON.parse(saved);
        const brands = data.catalog.brands.map((b) => ({
          ...b,
          ...previous.brands.find((p) => p.brand === b.brand),
          grade: b.grade,
          url: b.url,
        }));
        data.catalog = { ...previous, brands };
      }
    }
    set(data);
  }
  useEffect(() => {
    document.title = "꼬마핏 운영실";
    if (!preview) void run(load);
    if (local) {
      const reload = (e: StorageEvent) => {
        if (e.key === key) {
          open(undefined);
          void run(load);
        }
      };
      window.addEventListener("storage", reload);
      return () => window.removeEventListener("storage", reload);
    }
  }, []);
  async function save(catalog: Catalog) {
    if (!snapshot) return;
    lock(true);
    try {
      if (local) {
        localStorage.setItem(key, JSON.stringify(catalog));
        set({ catalog, revision: 0 });
      } else {
        const result = await api<{ revision: number }>("save", {
          catalog,
          revision: snapshot.revision,
        });
        set({ ...snapshot, catalog, revision: result.revision });
      }
      say("저장했습니다.");
    } finally {
      lock(false);
    }
  }
  const db = snapshot?.catalog;
  const waiting = snapshot?.requests?.filter(r => !db?.brands.some(b => b.brand === r.name));
  async function sync() {
    if (!db) return;
    if (!local) {
      const latest = await api<Snapshot>("load");
      set(latest);
      say("최신 검수 목록을 확인했습니다.");
      return;
    }
    const feed = await api<Feed>("inbox.json");
    report(feed);
    const next = merge(db, feed),
      added = next.events.length - db.events.length;
    if (added) await save(next);
    say("새 검수 후보 " + added + "건");
  }
  useEffect(() => {
    if (!db || busy || edit) return;
    const timer = setInterval(() => void run(sync), 60 * 60 * 1000);
    return () => clearInterval(timer);
  }, [db, busy, edit]);
  function login(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      body = Object.fromEntries(new FormData(form));
    const signup =
      (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ===
      "signup";
    if (
      signup &&
      !confirm(body.email + " 주소로 계정 등록과 인증 메일을 요청할까요?")
    )
      return;
    void run(async () => {
      if (signup) {
        await api("signup", body);
        form.reset();
        say("인증 메일 확인 후 로그인하세요.");
        return;
      }
      await api("login", body);
      await load();
    });
  }
  if (!snapshot && local)
    return (
      <section className="office" role="status">
        {message || "목록을 불러오는 중…"}
      </section>
    );
  if (!db || !snapshot)
    return (
      <section className="office">
        <form className="login" onSubmit={login}>
          <h1>운영실 로그인</h1>
          <p>등록된 운영자 계정으로 로그인하세요.</p>
          <label>
            이메일
            <input type="email" name="email" autoComplete="username" required />
          </label>
          <label>
            비밀번호
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          <button className="primary" disabled={busy}>
            로그인
          </button>
          <button value="signup" disabled={busy}>
            첫 계정 등록 · 인증 메일 요청
          </button>
          <p role="status">{message}</p>
        </form>
      </section>
    );
  function publish() {
    const events = db!.events
      .filter((x) => x.state === "승인" && (!x.end || x.end >= day()))
      .map((x) => ({ ...x, id: x.publicId }));
    if (
      !confirm(
        "공개 목록 전체를 승인 행사 " +
          events.length +
          "건으로 교체합니다. 계속할까요?",
      )
    )
      return;
    void run(async () => {
      const result = await api<{ revision: number }>("publish", {
        events,
        revision: snapshot!.revision,
        ...(local ? { brands: db!.brands } : {}),
      });
      if (!local) set({ ...snapshot, catalog: db!, revision: result.revision });
      say("발행 완료 · " + events.length + "건");
    });
  }
  return (
    <section className="office">
      <div className="bar">
        <h1>운영실</h1>
        <small>
          {local ? "이 브라우저에 저장" : "Supabase 연동"} · {day()} KST
        </small>
        {!local && (
          <button
            className="ml-auto"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await api("logout", {});
                set(undefined);
                report(undefined);
              })
            }
          >
            로그아웃
          </button>
        )}
      </div>
      <div className="bar">
        <button
          className="primary"
          disabled={busy}
          onClick={() => open({ mode: "행사", index: -1, item: {} })}
        >
          ＋ 행사 등록
        </button>
        <button disabled={busy} onClick={publish}>
          승인 목록 발행
        </button>
        <button disabled={busy} onClick={() => void run(sync)}>
          {local ? "수집 결과 읽기" : "검수 목록 새로고침"}
        </button>
        {!local && (
          <a href="https://github.com/editaahn/kidswear-lab/actions/workflows/daily-collection.yml" target="_blank" rel="noopener noreferrer">
            일일 수집 기록 ↗
          </a>
        )}
        <small role="status">{busy ? "처리 중…" : message}</small>
      </div>
      {direct && <Traffic load={(days) => api("traffic", { days })} />}
      {direct && <FeedbackInbox load={(before) => api<FeedbackRow[]>("feedback", { before })} />}
      {!local && (!waiting || waiting.length > 0) && (
        <details>
          <summary>일일 테스트 등록 대기 · {waiting ? waiting.length + "건" : "조회 실패"}</summary>
          {!waiting ? <p>검수 목록을 새로고침해 주세요.</p> :
            waiting.length === 0 ? <p>접수된 요청이 없습니다.</p> :
            <ul style={{maxHeight: 320, overflow: "auto"}}>
              {waiting.map(row => (
                <li key={row.name} className="flex justify-between gap-3 py-2 border-b">
                  <strong style={{overflowWrap: "anywhere"}}>{row.name}</strong>
                  <time dateTime={row.created_at}>{new Date(row.created_at).toLocaleString("ko-KR", {timeZone: "Asia/Seoul", dateStyle:"short", timeStyle:"short"})}</time>
                </li>
              ))}
            </ul>}
        </details>
      )}
      {feed && (
        <details>
          <summary>수집 결과 · {feed.time}</summary>
          {feed.reports.map(([name, state, count], i) => (
            <p key={i}>
              {name} · {state} · {count}건
            </p>
          ))}
        </details>
      )}
      <List db={db} open={open} busy={busy} />
      {local && (
        <div className="bar">
          <button
            onClick={() => {
              const a = document.createElement("a");
              a.download = "kidsdeal-" + day() + ".json";
              a.href = URL.createObjectURL(
                new Blob([JSON.stringify(db)], { type: "application/json" }),
              );
              a.click();
              URL.revokeObjectURL(a.href);
            }}
          >
            JSON 백업
          </button>
          <label>
            백업 복원
            <input
              type="file"
              accept=".json"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file)
                  void run(async () => {
                    const next: Catalog = JSON.parse(await file.text());
                    if (
                      !Array.isArray(next.events) ||
                      !Array.isArray(next.brands) ||
                      !next.brands.length ||
                      ![...next.events, ...next.brands].every(
                        (x) =>
                          x.brand &&
                          x.url &&
                          Object.values(x).every((v) => typeof v === "string"),
                      )
                    )
                      throw Error("백업 형식을 확인하세요.");
                    if (confirm("현재 목록을 백업으로 교체할까요?"))
                      await save(next);
                  });
              }}
            />
          </label>
        </div>
      )}
      {edit && (
        <Editor
          edit={edit}
          db={db}
          save={save}
          close={() => open(undefined)}
          busy={busy}
        />
      )}
    </section>
  );
}
