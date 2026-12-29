import { track } from "../lib/track";
import { useState, type ReactNode } from "react";
import { Search } from "lucide-react";

const key = (s: string) => s.normalize("NFKC").replace(/\s/g, "").toLowerCase();

export default function BrandSearch({brands, children}: {
  brands: string[];
  children: (brand: string) => ReactNode;
}) {
  const [query, search] = useState("");
  const [name, edit] = useState<string | null>(null);
  const [busy, wait] = useState(false);
  const [sent, confirm] = useState(false);
  const [message, say] = useState("");
  const results = brands.filter(b => key(b).includes(key(query)));

  async function submit() {
    if (!name?.trim() || busy) return;
    if (brands.some(b => key(b) === key(name))) return say("이미 등록된 브랜드예요.");
    wait(true);
    say("");
    try {
      const res = await fetch("/api/brand-requests", {
        method: "POST", headers: {"Content-Type":"application/json"},
        body: JSON.stringify({name: name.trim()}),
      });
      if (res.status === 204) confirm(true);
      else if (res.status === 409) say("이미 등록된 브랜드예요.");
      else if (res.status === 400) say("브랜드명을 확인해 주세요.");
      else throw Error();
    } catch {
      say("접수하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally { wait(false); }
  }
  return <>
    <label className="brand-input">
      <Search size={19} aria-hidden />
      <input type="search" aria-label="브랜드명 검색" placeholder="브랜드명 검색"
        maxLength={80} disabled={busy} value={query} onChange={e => {
          search(e.target.value); edit(null); confirm(false); say("");
        }} />
    </label>
    <div className="brand-results" key={query}>
      {results.length ? results.map(children) : <p className="text-center">검색 결과가 없어요.</p>}
      {sent ?
      <p role="status">‘{name?.trim()}’ 브랜드 추가 요청을 접수했어요.</p> :
      name === null ? <div className="text-center py-4">
        <button className="brand-request" onClick={() => { track("request"); edit(query.trim()); }}>브랜드 추가 요청하기</button>
      </div> :
      <form onSubmit={e => {e.preventDefault(); void submit();}}>
        <small>만 14세 이상 신청할 수 있어요. 요청 기록은 1년간 보관해요.</small>
        <label>요청할 브랜드명
          <span className="brand-input">
            <input autoFocus required maxLength={80} value={name} disabled={busy}
              onChange={e => {edit(e.target.value); say("");}} />
          </span>
        </label>
        {message && <p role="alert">{message}</p>}
        <div className="flex justify-between">
          <button type="button" disabled={busy} onClick={() => {edit(null); say("");}}>취소</button>
          <button className="pill" disabled={busy || !name.trim()}>{busy ? "접수 중…" : "요청 제출"}</button>
        </div>
      </form>}
    </div>
  </>;
}
