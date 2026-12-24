"use client";
import { useEffect, useState } from "react";
import { Bell, BellRing, Share2, X } from "lucide-react";
type Prompt = Event & { prompt: () => Promise<void> };
async function sync(action: string, subscription: PushSubscription) {
  const res = await fetch("/api/push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, subscription }),
  });
  if (!res.ok) throw Error();
  return (await res.json()).active as boolean;
}
export function Tools() {
  const [open, show] = useState(false),
    [installed, done] = useState(false);
  const [prompt, ask] = useState<Prompt | null>(null);
  const [ios, apple] = useState(false),
    [active, setActive] = useState(false);
  const [message, note] = useState(""),
    [key, setKey] = useState(""),
    [busy, wait] = useState(false);
  const [reg, register] = useState<ServiceWorkerRegistration>();
  useEffect(() => {
    const isIOS =
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const standalone =
      matchMedia("(display-mode: standalone)").matches ||
      !!(navigator as Navigator & { standalone?: boolean }).standalone;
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
      if (Notification.permission === "denied") {
        note(
          "알림이 차단되어 있어요. 브라우저의 사이트 설정에서 알림을 허용한 뒤 새로고침하세요.",
        );
        return;
      }
      const r = await navigator.serviceWorker.ready;
      const response = await fetch("/api/push", { cache: "no-store" });
      if (!response.ok) {
        note("이 화면에서는 알림 신청을 사용할 수 없어요.");
        return;
      }
      const existing = await r.pushManager.getSubscription();
      if (existing) setActive(await sync("status", existing));
      setKey((await response.json()).pub);
      register(r);
    }
    init().catch(() =>
      note("알림 서비스에 연결하지 못했어요. 새로고침 후 다시 시도해 주세요."),
    );
    return () => {
      removeEventListener("appinstalled", installed);
      removeEventListener("beforeinstallprompt", capture);
    };
  }, []);
  async function change() {
    if (!reg || busy) return;
    wait(true);
    note("");
    try {
      if (active) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await sync("remove", sub);
          await sub.unsubscribe();
        }
        setActive(false);
        note("이 기기의 알림을 해제했어요.");
      } else {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          note(
            permission === "denied"
              ? "알림이 차단됐어요. 사이트 설정에서 알림을 허용해 주세요."
              : "알림 신청을 취소했어요.",
          );
          return;
        }
        const sub =
          (await reg.pushManager.getSubscription()) ??
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: key,
          }));
        if (!(await sync("add", sub))) throw Error();
        setActive(true);
        note("알림 신청을 완료했어요.");
      }
    } catch {
      note("알림 설정을 변경하지 못했어요. 브라우저 권한과 연결을 확인하세요.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        className="pill alerts"
        onClick={() => show(true)}
        aria-haspopup="dialog"
      >
        {active ? <BellRing size={17} /> : <Bell size={17} />}
        {active ? "알림 설정" : "알림 받기"}
      </button>
      {open && (
        <dialog
          aria-labelledby="notify-heading"
          ref={(d) => {
            if (d && !d.open) d.showModal();
          }}
          onClose={() => show(false)}
        >
          <button
            className="float-right"
            aria-label="닫기"
            onClick={() => show(false)}
          >
            <X />
          </button>
          <h2 id="notify-heading">{active ? "알림 설정" : "할인 알림 받기"}</h2>
          {ios && !installed ? (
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
              <p>
                꼬마핏에서 선정한 할인 행사 소식을 이 기기로 보내 드려요. 구독
                주소와 인증 정보는 알림 발송에 사용하며 해제하면 삭제합니다.
              </p>
              {reg && (
                <button
                  className="primary w-full"
                  disabled={busy}
                  onClick={change}
                >
                  {busy
                    ? "처리 중…"
                    : active
                      ? "알림 해제"
                      : "할인 소식 수신에 동의하고 신청"}
                </button>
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
                  홈 화면에도 추가하기
                </button>
              )}
              {!installed && !prompt && (
                <small>
                  홈 화면에 추가하려면 브라우저의 설치 메뉴를 이용하세요.
                </small>
              )}
            </>
          )}
        </dialog>
      )}
    </>
  );
}
export function Share({ copy = false, url: link, title }: { copy?: boolean; url?: string; title?: string }) {
  const [status, set] = useState("");
  async function share() {
    const url = link ?? (location.origin + location.pathname);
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
    <button className={link ? "card-share" : "pill"} onClick={share}
      aria-label={title ? title + " 공유하기" : undefined}>
      <span className="sr-only" role="status">{status}</span>
      <Share2 size={17} />
      {status || (copy ? "링크 복사" : "공유")}
    </button>
  );
}
