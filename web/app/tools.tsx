"use client";
import { siteOrigin } from "../lib/site-origin";
import { useEffect, useRef, useState } from "react";
import { Bell, BellRing, Share2, X } from "lucide-react";
import { attribution, track } from "../lib/track";
import type { Preferences } from "../lib/alerts";
type Prompt = Event & { prompt: () => Promise<void> };
async function sync(
  action: string,
  subscription: PushSubscription,
  preferences?: Preferences,
) {
  const res = await fetch("/api/push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, subscription, preferences, visit: action === "add" ? attribution() : undefined }),
  });
  if (!res.ok) throw Error();
  return (await res.json()) as {
    active: boolean;
    preferences: Preferences | null;
  };
}
const defaults: Preferences = {
  scope: "favorites",
  brands: [],
  fresh: true,
  closing: false,
  frequency: "daily",
  hour: 10,
};
export function Tools({
  brands,
  likes,
  saveLikes,
}: {
  brands: string[];
  likes: string[];
  saveLikes: (names: string[]) => void;
}) {
  const [saved, remember] = useState<Preferences>(defaults),
    [draft, edit] = useState<Preferences>(defaults);
  const [canTest, setCanTest] = useState(false);
  const [syncError, setSyncError] = useState(false);
  const empty = draft.scope === "favorites" && !draft.brands.length;
  const [kakao, setKakao] = useState(false);
  const [copied, setCopied] = useState(false);
  const [renew, setRenew] = useState(false);
  const [open, show] = useState(false),
    [installed, done] = useState(false);
  const [prompt, ask] = useState<Prompt | null>(null);
  const [ios, apple] = useState(false),
    [active, setActive] = useState(false);
  const [message, note] = useState(""),
    [key, setKey] = useState(""),
    [busy, wait] = useState(false);
  const [reg, register] = useState<ServiceWorkerRegistration>();
  const [blocked, setBlocked] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [androidChrome, setAndroidChrome] = useState(false);
  const pending = useRef<((granted: boolean) => void) | null>(null);
  const help = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !reg) return;
    let disposed = false;
    let status: PermissionStatus | undefined;
    function refresh() {
      const permission = Notification.permission;
      setBlocked(permission === "denied");
      if (permission === "granted") pending.current?.(true);
    }
    refresh();
    navigator.permissions?.query({ name: "notifications" }).then((value) => {
      if (disposed) return;
      status = value;
      status.addEventListener("change", refresh);
      refresh();
    }).catch(() => { /* Focus and visibility cover browsers without this query. */ });
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    const timer = waiting || blocked ? window.setInterval(refresh, 1000) : undefined;
    return () => {
      disposed = true;
      clearInterval(timer);
      status?.removeEventListener("change", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [open, reg, waiting, blocked]);

  useEffect(() => {
    if (waiting) help.current?.scrollIntoView({ block: "nearest" });
  }, [waiting]);

  // Only the current, explicit application can resume after a settings change.
  function requestAccess() {
    if (Notification.permission === "granted") return Promise.resolve(true);
    setWaiting(true);
    return new Promise<boolean>((resolve) => {
      function finish(granted: boolean) {
        if (pending.current !== finish) return;
        pending.current = null;
        setWaiting(false);
        resolve(granted);
      }
      pending.current = finish;
      if (Notification.permission === "denied") return;
      // Keep the browser prompt in the original click gesture.
      try {
        Notification.requestPermission().then((value) => {
          if (pending.current !== finish) return;
          if (value === "granted") finish(true);
          else setBlocked(value === "denied");
        }).catch(() => finish(false));
      } catch {
        finish(false);
      }
    });
  }

  useEffect(() => {
    if (
      !reg ||
      !active ||
      renew || saved.scope !== "favorites" ||
      busy ||
      JSON.stringify(likes) === JSON.stringify(saved.brands)
    )
      return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const sub = await reg.pushManager.getSubscription();
        const next = { ...saved, brands: likes };
        if (!sub || !(await sync("update", sub, next)).active) throw Error();
        if (!cancelled) {
          remember(next);
          setSyncError(false);
        }
      } catch {
        if (!cancelled) setSyncError(true);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [likes, reg, active, saved, busy, renew]);

  useEffect(() => {
    const isIOS =
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const standalone =
      matchMedia("(display-mode: standalone)").matches ||
      !!(navigator as Navigator & { standalone?: boolean }).standalone;
    const inKakao = /KAKAOTALK/i.test(navigator.userAgent) && !standalone;
    setKakao(inKakao);
    setAndroidChrome(/Android/i.test(navigator.userAgent) && /Chrome\//.test(navigator.userAgent) && !/SamsungBrowser|EdgA|OPR/.test(navigator.userAgent));
    const url = new URL(location.href);
    if (url.searchParams.get("notify") === "1") {
      // Calendar starts measurement after mounting this nested component.
      queueMicrotask(() => track("alerts"));
      try {
        const stored = JSON.parse(localStorage.getItem("kidsdeal.likes") || "[]");
        if (Array.isArray(stored)) edit({...defaults, brands: stored.filter(b => typeof b === "string")});
      } catch { /* Storage unavailable */ }
      show(true);
      if (!inKakao) {
        url.searchParams.delete("notify");
        history.replaceState(history.state, "", url);
      }
    }
    apple(isIOS);
    done(standalone);
    function capture(e: Event) {
      e.preventDefault();
      ask(e as Prompt);
    }
    function installed() {
      done(true);
      ask(null);
    }
    addEventListener("appinstalled", installed);
    addEventListener("beforeinstallprompt", capture);
    async function init() {
      if (inKakao) return;
      if (
        !isSecureContext ||
        !("serviceWorker" in navigator) ||
        process.env.NODE_ENV !== "production"
      ) {
        note("HTTPS로 연결된 정식 브라우저에서 이용해 주세요.");
        return;
      }
      await navigator.serviceWorker.register("/sw.js");
      if (isIOS && !standalone) return;
      if (!("Notification" in window) || !("PushManager" in window)) {
        note(
          "이 브라우저는 웹 푸시를 지원하지 않아요. 기본 브라우저에서 열어 주세요.",
        );
        return;
      }
      setBlocked(Notification.permission === "denied");
      const r = await navigator.serviceWorker.ready;
      const response = await fetch("/api/push", { cache: "no-store" });
      if (!response.ok) {
        note("이 화면에서는 알림 신청을 사용할 수 없어요.");
        return;
      }
      const existing = await r.pushManager.getSubscription();
      if (existing) {
        const status = await sync("status", existing);
        if (status.active) {
          const old = status.preferences;
          setRenew(!!old && (!old.fresh || old.frequency === "weekdays" || old.frequency === "weekends"));
          const current: Preferences = {
            ...defaults, scope: old?.scope ?? "all", brands: old?.brands ?? [], hour: old?.hour ?? 10
          };
          remember(current);
          setActive(true);
          edit({
            ...current,
            brands: JSON.parse(localStorage.getItem("kidsdeal.likes") || "[]"),
          });
        }
      }
      const config = await response.json();
      setKey(config.pub);
      setCanTest(!!config.canTest);
      register(r);
    }
    init().catch(() =>
      note("알림 서비스에 연결하지 못했어요. 새로고침 후 다시 시도해 주세요."),
    );
    return () => {
      pending.current?.(false);
      removeEventListener("appinstalled", installed);
      removeEventListener("beforeinstallprompt", capture);
    };
  }, []);
  async function testPush() {
    if (!reg || busy) return;
    wait(true);
    try {
      const sub = await reg.pushManager.getSubscription();
      if (!sub) throw Error();
      await sync("test",sub);
      note("테스트 알림을 보냈어요. 이 기기의 알림을 확인해 주세요.");
    } catch {
      note("테스트 알림을 보내지 못했어요. 1분 뒤에도 실패하면 알림을 해제하고 다시 신청해 주세요.");
    } finally {
      wait(false);
    }
  }
  async function change(remove = false) {
    if (!reg || busy) return;
    if (!remove && !active) track("apply");
    wait(true);
    note("");
    try {
      if (remove) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await sync("remove", sub);
          await sub.unsubscribe();
        }
        setRenew(false);
        setActive(false);
        note("이 기기의 알림을 해제했어요.");
      } else {
        if (!(await requestAccess())) return;
        setBlocked(false);
        const sub =
          (await reg.pushManager.getSubscription()) ??
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: key,
          }));
        if (!(await sync("add", sub, draft)).active) throw Error();
        if (draft.scope === "favorites") saveLikes(draft.brands);
        setRenew(false);
        remember(draft);
        setSyncError(false);
        setActive(true);
        note(active ? "알림 설정을 저장했어요." : "알림 신청을 완료했어요.");
      }
    } catch {
      note("알림 설정을 변경하지 못했어요. 브라우저 권한과 연결을 확인하세요.");
    } finally {
      wait(false);
    }
  }
  function notificationLink() {
    return new URL(location.pathname + "?notify=1", location.origin).href;
  }
  function closeAlerts() {
    pending.current?.(false);
    if (kakao) {
      const url = new URL(location.href);
      url.searchParams.delete("notify");
      history.replaceState(history.state, "", url);
    }
    setCopied(false);
    show(false);
  }
  return (
    <>
      <button
        className="pill alerts"
        onClick={() => {
          track("alerts");
          edit({ ...saved, brands: likes });
          if (kakao) {
            const url = new URL(location.href);
            url.searchParams.set("notify", "1");
            history.replaceState(history.state, "", url);
          }
          if (reg) note("");
          show(true);
        }}
        aria-haspopup="dialog"
      >
        {active ? <BellRing size={17} /> : <Bell size={17} />}
        {active ? "알림 설정" : "알림 받기"}
      </button>
      {syncError && (
        <small role="alert">
          관심 브랜드를 동기화하지 못했어요. 알림 설정을 다시 저장해 주세요.
        </small>
      )}
      {open && (
        <dialog
          aria-labelledby="notify-heading"
          ref={(d) => {
            if (d && !d.open) d.showModal();
          }}
          onClose={closeAlerts}
        >
          <button
            className="float-right"
            aria-label="닫기"
            onClick={closeAlerts}
          >
            <X />
          </button>
          <h2 id="notify-heading">{active ? "알림 설정" : "할인 알림 받기"}</h2>
          {kakao ? (
            <>
              <p>휴대폰 브라우저에서 알림 설정을 이어가세요.</p>
              <button className="primary w-full" onClick={() => {
                location.href = "kakaotalk://web/openExternal?url=" + encodeURIComponent(notificationLink());
              }}>외부 브라우저에서 열기</button>
              <p>열리지 않으면 카카오톡 메뉴에서 ‘다른 브라우저로 열기’를 선택하거나 아래 링크를 복사해 주세요.</p>
              <button className="pill w-full" onClick={async () => {
                const link = notificationLink();
                try { await navigator.clipboard.writeText(link); setCopied(true); }
                catch { window.prompt("알림 설정 링크를 복사하세요.", link); }
              }}>{copied ? "링크를 복사했어요" : "알림 설정 링크 복사"}</button>
            </>
          ) : ios && !installed ? (
            <>
              <p>
                iOS 16.4 이상에서는 홈 화면에 추가한 웹 앱에서 알림을 받을 수
                있어요.
              </p>
              <ol className="list-decimal pl-5 leading-8">
                <li>Safari에서 공유 버튼을 눌러요.</li>
                <li>‘홈 화면에 추가’를 선택해요.</li>
                <li>
                  홈 화면에서 꼬마핏을 열고 ‘알림 받기’를 눌러 허용해 주세요.
                </li>
              </ol>
              <div className="mt-5">
                <Share copy />
              </div>
            </>
          ) : (
            <>
              <fieldset className="push-options" disabled={busy}>
                <legend>알림 대상</legend>
                <div className="flex gap-3 flex-wrap">
                  {(["favorites", "all"] as const).map((scope) => (
                    <label key={scope}>
                      <input
                        type="radio"
                        name="scope"
                        checked={scope === draft.scope}
                        onChange={() => edit({ ...draft, scope })}
                      />
                      {scope === "favorites" ? "관심 브랜드" : "모든 브랜드"}
                    </label>
                  ))}
                </div>
                {draft.scope === "favorites" && (
                  <details open>
                    <summary>
                      관심 브랜드 선택 · {draft.brands.length}개
                    </summary>
                    <div className="push-brands">
                      {brands.map((b) => (
                        <button
                          key={b}
                          aria-pressed={draft.brands.includes(b)}
                          onClick={() =>
                            edit({
                              ...draft,
                              brands: draft.brands.includes(b)
                                ? draft.brands.filter((x) => x !== b)
                                : [...draft.brands, b],
                            })
                          }
                        >
                          {b}
                        </button>
                      ))}
                    </div>
                  </details>
                )}
              </fieldset>
              <p>새로운 할인 행사가 있는 날에만 하루 한 번 알려드려요.</p>
              {renew && <p>기존 알림은 일시 중지됐어요. 매일 새 행사 알림을 받으려면 다시 동의해 주세요.</p>}
              <div className="schedule">
                <label>알림 시간 (한국)
                  <select disabled={busy} value={draft.hour}
                    onChange={e => edit({...draft, hour: Number(e.target.value)})}>
                    {Array.from({length: 24}, (_, h) =>
                      <option key={h} value={h}>{h < 12 ? "오전" : "오후"} {h % 12 || 12}시</option>)}
                  </select>
                </label>
              </div>
              {reg && (waiting || blocked) && (
                <div ref={help} className="permission-help" role="status">
                  <strong>{blocked ? "알림이 차단되어 있어요" : "알림 허용 창이 보이지 않나요?"}</strong>
                  <p>
                    {androidChrome && !installed
                      ? "주소창 왼쪽의 종 아이콘이나 사이트 설정 아이콘을 누르세요. ‘권한’에서 ‘알림’을 찾아 ‘수신’ 또는 ‘허용’을 선택하세요."
                      : ios || installed
                        ? "기기 설정에서 꼬마핏의 알림을 허용해 주세요."
                        : "브라우저의 사이트 설정에서 꼬마핏 알림을 허용해 주세요."}
                  </p>
                  {waiting && <span>허용하면 신청이 자동으로 이어져요.</span>}
                </div>
              )}
              {reg && (
                <>
                  <button
                    className="primary w-full mt-4"
                    disabled={busy || empty}
                    onClick={() => change()}
                  >
                    {waiting ? "알림 허용 대기 중" : busy
                      ? "처리 중…"
                      : active && !renew
                        ? "설정 저장"
                        : "알림 신청"}
                  </button>
                  {waiting && (
                    <button className="w-full mt-3 underline" onClick={() => pending.current?.(false)}>
                      신청 취소
                    </button>
                  )}
                  {active && canTest && !blocked && (
                    <button className="pill w-full mt-3" disabled={busy} onClick={testPush}>
                      이 기기로 테스트 알림 받기
                    </button>
                  )}
                  {active && (
                    <button
                      className="w-full mt-3 underline"
                      disabled={busy}
                      onClick={() => change(true)}
                    >
                      알림 해제
                    </button>
                  )}
                </>
              )}
              <p role="status">
                {message || (!reg ? "알림 지원 여부를 확인하고 있어요." : "")}
              </p>
              {!installed && prompt && (
                <button
                  className="pill w-full"
                  onClick={() => {
                    prompt.prompt();
                    ask(null);
                  }}
                >
                  홈 화면에 추가
                </button>
              )}
              {!installed && !prompt && (
                <details>
                  <summary className="pill w-full cursor-pointer">홈 화면에 추가</summary>
                  <p>브라우저 메뉴(⋮)에서 ‘앱 설치’ 또는 ‘홈 화면에 추가’를 선택해 주세요. 메뉴가 없다면 Chrome에서 열어 주세요.</p>
                </details>
              )}
              <a
                className="block mx-auto w-fit py-1 text-center text-xs font-normal text-[#aaa] underline underline-offset-2 hover:text-neutral-600 focus-visible:text-neutral-600"
                href="/privacy"
                target="_blank"
                rel="noopener noreferrer"
              >
                개인정보 처리방침
              </a>
            </>
          )}
        </dialog>
      )}
    </>
  );
}
export function Share({
  copy = false,
  url: link,
  title,
}: {
  copy?: boolean;
  url?: string;
  title?: string;
}) {
  const [status, set] = useState("");
  async function share() {
    if (link) track("share");
    const url = link ?? siteOrigin(location.origin) + location.pathname;
    if (!copy && navigator.share) {
      try {
        await navigator.share({ title: title ?? document.title, url });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      set("링크를 복사했어요");
    } catch {
      window.prompt("링크를 복사하세요", url);
    }
  }
  return (
    <button
      className={link ? "card-share" : "pill"}
      onClick={share}
      aria-label={title ? title + " 공유하기" : undefined}
    >
      <span className="sr-only" role="status">
        {status}
      </span>
      <Share2 size={17} />
      {status || (copy ? "링크 복사" : "공유")}
    </button>
  );
}
