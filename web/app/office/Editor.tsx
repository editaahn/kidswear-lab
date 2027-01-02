import { participants, mixedPrefix } from "../../lib/domain";
import { useEffect, useRef, useState } from "react";
import { type Edit, type Catalog, checks, states, safe, update } from "./model";
export default function Editor({
  db,
  edit,
  close,
  save,
  busy,
}: {
  db: Catalog;
  edit: Edit;
  close: () => void;
  save: (next: Catalog) => Promise<void>;
  busy: boolean;
}) {
  const x = edit.item,
    ref = useRef<HTMLDialogElement>(null);
  const [error, warn] = useState(""),
    [kind, setKind] = useState(
      x.kind || (!x.end && x.start ? "종료일 미정" : "기간 한정"),
    ),
    [end, setEnd] = useState(x.end || "");
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const select = (name: string, title: string, opts: string[]) => (
    <label>
      {title}
      <select name={name} defaultValue={x[name] || opts[0]}>
        {opts.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  );
  const area = (name: string, title: string) => (
    <label>
      {title}
      <textarea name={name} defaultValue={x[name]} rows={3} />
    </label>
  );
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await save(update(db, edit, new FormData(e.currentTarget)));
            close();
          } catch (e) {
            warn((e as Error).message);
          }
        }}
      >
        <h2>
          {edit.mode === "행사"
            ? edit.index < 0
              ? "행사 등록"
              : "행사 검수"
            : x.brand + " " + edit.mode}
        </h2>
        {safe(x.url) && (
          <a href={safe(x.url)} target="_blank" rel="noopener noreferrer">
            기존 출처 ↗
          </a>
        )}
        {edit.mode === "행사" ? (
          <>
            <fieldset>
              <legend>참여 브랜드·판매처 (복수 선택)</legend>
              <div className="participants">
                {Array.from(new Set([...participants(x.brand || ""), ...db.brands.map(b => b.brand)])).filter(Boolean).map(name => (
                  <label key={name}>
                    <input type="checkbox" name="brand" value={name}
                      defaultChecked={participants(x.brand || "").includes(name)} />
                    {name}
                  </label>
                ))}
              </div>
            </fieldset>
            <label>
              행사 대상
              <select name="audience" defaultValue={x.title?.startsWith(mixedPrefix) ? "mixed" : "kids"}>
                <option value="kids">키즈</option>
                <option value="mixed">성인·키즈</option>
              </select>
            </label>
            <label>
              행사명
              <input name="title" required defaultValue={x.title?.replace(/^\[성인·키즈\]\s*/, "")} />
            </label>
            <label>
              공식 행사 URL
              <input name="url" type="url" required defaultValue={x.url} />
            </label>
            <label>
              행사 유형
              <select
                name="kind"
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value);
                  if (e.target.value !== "기간 한정") setEnd("");
                }}
              >
                {["기간 한정", "종료일 미정", "상설 할인"].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <div className="grid sm:grid-cols-2 gap-3">
              <label>
                시작일
                <input
                  type="date"
                  name="start"
                  defaultValue={x.start}
                  onChange={(e) => {
                    if (!end && e.target.value && kind !== "상설 할인")
                      setKind("종료일 미정");
                  }}
                />
              </label>
              <label>
                종료일 (선택)
                <input
                  type="date"
                  name="end"
                  value={end}
                  readOnly={kind === "상설 할인"}
                  onChange={(e) => {
                    setEnd(e.target.value);
                    setKind(e.target.value ? "기간 한정" : "종료일 미정");
                  }}
                />
              </label>
            </div>
            <small>시작일만 입력하면 종료일 미정으로 저장됩니다.</small>
            {area("memo", "내부 검수 메모")}
            {area("terms", "공개 할인 조건 (선택)")}
            {select("state", "검수 결과", states)}
          </>
        ) : edit.mode === "판매처 관리" ? (
          <>
            <label>
              공식몰 URL
              <input
                required
                name="officialUrl"
                defaultValue={x.officialUrl || x.candidate || x.url}
              />
            </label>
            {area("sellers", "추가 판매처 URL · 한 줄에 하나씩")}
            <small>
              HTTPS 주소를 입력하세요. 하위 도메인은 각각 등록해 주세요.
            </small>
          </>
        ) : (
          <>
            <p>{x.memo}</p>
            {x.requestKey && <>
              <label>공식몰 URL<input name="officialUrl" defaultValue={x.officialUrl || x.candidate || ""} /></label>
              <small>미확인으로 저장하면 다음 일일 수집 때 테스트합니다. 확인 완료 시 B등급으로 등록하고 공개합니다.</small>
            </>}
            {select("state", "확인 결과", checks)}
            {area("note", "운영 메모")}
          </>
        )}
        <p role="alert">{error}</p>
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={close}>
            취소
          </button>
          <button className="primary" disabled={busy}>
            저장
          </button>
        </div>
      </form>
    </dialog>
  );
}
