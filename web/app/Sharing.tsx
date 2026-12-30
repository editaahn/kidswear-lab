"use client";
import { useState } from "react";
import { Download, Share2, X } from "lucide-react";
import { imagePath, sharePath, weekSummary, type Deal } from "../lib/domain";
import { siteOrigin } from "../lib/site-origin";
import { track } from "../lib/track";

export function Share({
  path,
  title,
  text,
  label = "공유",
  className = "pill",
  copy = false,
}: {
  path?: string;
  title?: string;
  text?: string;
  label?: string;
  className?: string;
  copy?: boolean;
}) {
  const [status, set] = useState("");
  async function share() {
    if (path) track("share");
    const url = new URL(path ?? location.pathname, siteOrigin(location.origin))
      .href;
    if (!copy && navigator.share) {
      try {
        await navigator.share({ title: title ?? document.title, text, url });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      set("링크 복사됨");
      window.setTimeout(() => set(""), 2200);
    } catch {
      window.prompt("링크를 복사하세요", url);
    }
  }
  return (
    <button
      type="button"
      className={className}
      onClick={share}
      aria-label={title ? title + " 공유하기" : undefined}
    >
      <Share2 size={17} aria-hidden />
      <span aria-live="polite">{status || (copy ? "링크 복사" : label)}</span>
    </button>
  );
}

export function WeekShare({
  week,
  items,
  close,
}: {
  week: string;
  items: Deal[];
  close: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const { range, counts } = weekSummary(items, week);
  const image = imagePath("week", week);
  return (
    <dialog
      ref={(d) => {
        if (d && !d.open) d.showModal();
      }}
      aria-labelledby="week-heading"
      className="week-share"
      onClose={close}
    >
      <div className="flex items-center justify-between">
        <h2 id="week-heading">할인 캘린더 공유</h2>
        <button aria-label="닫기" onClick={close}>
          <X />
        </button>
      </div>
      <p>
        {range} · {counts}
        <br />
        개인 필터를 제외한 전체 일정을 공유해요.
      </p>
      {!failed && (
        <img
          src={image}
          width={1200}
          height={630}
          alt={range + " 주간 할인 요약"}
          onError={() => setFailed(true)}
        />
      )}
      {failed && <p>이미지를 불러오지 못했어요. 링크로 공유해 주세요.</p>}
      <div className="flex gap-2 mt-4 flex-wrap">
        <Share
          path={sharePath("week", week)}
          title={range + " 아이 옷 할인 캘린더"}
          text={range + " · " + counts + " | 꼬마핏"}
          className="primary flex-1"
          label="링크 공유"
        />
        {!failed && (
          <a
            href={image}
            download={"kkoma-" + week + ".png"}
            className="pill flex-1"
          >
            <Download size={16} />
            이미지 저장
          </a>
        )}
      </div>
    </dialog>
  );
}
