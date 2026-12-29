import { useState } from "react";

export type FeedbackRow = {
  id: number;
  submitted: string;
  category: string;
  message: string;
  contact: string | null;
};

export default function FeedbackInbox({
  load,
}: {
  load: (before?: number) => Promise<FeedbackRow[]>;
}) {
  const [rows, setRows] = useState<FeedbackRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  async function refresh(before?: number) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const page = await load(before);
      setRows((previous) => (before ? previous.concat(page) : page));
      setMore(page.length === 25);
    } catch {
      setRows([]);
      setMore(false);
      setError(
        "의견을 불러오지 못했어요. 로그인 상태와 운영자 권한을 확인하세요.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      className="my-4 rounded-xl bg-white p-4"
      onToggle={(e) => {
        if (e.currentTarget.open) void refresh();
        else setRows([]);
      }}
    >
      <summary className="cursor-pointer font-bold">사용자 의견</summary>
      <button className="my-3" disabled={busy} onClick={() => refresh()}>
        의견 새로고침
      </button>
      {error && <p role="alert">{error}</p>}
      {!busy && !error && !rows.length && <p>아직 접수된 의견이 없습니다.</p>}
      {rows.map((r) => (
        <article key={r.id} className="border-t border-stone-200 py-4">
          <div className="flex flex-wrap justify-between gap-2">
            <strong className="text-purple-800">{r.category}</strong>
            <time dateTime={r.submitted}>
              {new Date(r.submitted).toLocaleString("ko-KR", {
                timeZone: "Asia/Seoul",
              })}
            </time>
          </div>
          <p className="my-3 whitespace-pre-wrap">{r.message}</p>
          <small>답변 받을 연락처 · {r.contact || "미입력"}</small>
        </article>
      ))}
      {busy ? (
        <p role="status">불러오는 중…</p>
      ) : (
        more && (
          <button onClick={() => refresh(rows.at(-1)?.id)}>더 보기</button>
        )
      )}
    </details>
  );
}
