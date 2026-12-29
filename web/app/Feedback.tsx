"use client";
import { useRef, useState, type FormEvent } from "react";
import { MessageCircle, X, CircleCheck } from "lucide-react";
import { categories, validContact } from "../lib/feedback";

export default function Feedback({ demo }: { demo: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [contact, setContact] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || demo) return;
    const fields = new FormData(event.currentTarget);
    if (!message.trim()) return setError("의견 내용을 입력해 주세요.");
    if (!validContact(contact.trim()))
      return setError("이메일 주소나 전화번호를 확인해 주세요.");
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: fields.get("category"),
          message,
          contact,
          consent: fields.has("consent"),
        }),
      });
      if (res.status === 429)
        return setError("요청이 많아요. 잠시 후 다시 제출해 주세요.");
      if (res.status !== 204) throw Error();
      setDone(true);
      setMessage("");
      setContact("");
    } catch {
      setError("의견을 보내지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        className="feedback-link"
        aria-haspopup="dialog"
        onClick={() => {
          setDone(false);
          setError("");
          dialog.current?.showModal();
        }}
      >
        <MessageCircle size={17} />
        개발자 연락 창구
      </button>
      <dialog
        ref={dialog}
        className="feedback"
        aria-labelledby="feedback-title"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <div className="flex items-center justify-between">
          <h2 id="feedback-title">개발자 연락 창구</h2>
          <button
            disabled={busy}
            aria-label="닫기"
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        {done ? (
          <div className="py-6 text-center" role="status">
            <CircleCheck
              className="mx-auto mb-3"
              size={36}
              color="var(--grape)"
            />
            <strong>의견을 보내주셔서 감사합니다!</strong>
            <button
              className="primary mt-5 w-full"
              onClick={() => dialog.current?.close()}
            >
              확인
            </button>
          </div>
        ) : (
          <>
            <p>필요한 기능이나 아이디어가 있다면 무엇이든 알려주세요</p>
            <small>
              만 14세 이상 이용할 수 있어요. 의견 본문은 1년간 보관해요.
            </small>
            <form onSubmit={submit}>
              <fieldset disabled={busy}>
                <label>
                  의견 분류
                  <select name="category" required defaultValue="">
                    <option value="" disabled>
                      분류를 선택해 주세요
                    </option>
                    {categories.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label>
                  의견 내용
                  <textarea
                    required
                    rows={6}
                    maxLength={3000}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="연락처와 개인정보는 본문에 적지 말아 주세요."
                  />
                </label>
                <label>
                  답변 받을 연락처 <span>(선택)</span>
                  <input
                    type="text"
                    value={contact}
                    maxLength={254}
                    autoCapitalize="none"
                    onChange={(e) => setContact(e.target.value)}
                    placeholder="이메일 주소 또는 전화번호"
                  />
                </label>
                {contact.trim() && (
                  <div className="rounded-xl bg-stone-50 p-3 text-sm">
                    <label className="feedback-consent">
                      <input type="checkbox" required name="consent" />
                      <strong>개인정보 수집·이용에 동의합니다 (선택)</strong>
                    </label>
                    <ul className="mt-2 grid gap-1 text-stone-700">
                      <li>수집 항목 · 이메일 주소 또는 전화번호</li>
                      <li>이용 목적 · 문의 확인 및 답변</li>
                      <li>
                        <strong>보유 기간 · 접수일로부터 90일</strong>
                      </li>
                      <li>
                        90일 경과 후 첫 정기 작업에서 삭제해요(매시간 실행).
                      </li>
                      <li>
                        동의를 거부할 수 있어요. 연락처를 지우면 답변 없이
                        의견만 제출할 수 있어요.
                      </li>
                    </ul>
                  </div>
                )}
                {error && <div role="alert">{error}</div>}
                {demo && <small>미리보기에서는 의견이 전송되지 않아요.</small>}
                <button className="primary w-full" disabled={busy || demo}>
                  {busy ? "보내는 중…" : "의견 보내기"}
                </button>
              </fieldset>
            </form>
          </>
        )}
      </dialog>
    </>
  );
}
