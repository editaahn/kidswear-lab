import { useState } from "react";
import {
  phase,
  safe,
  checks,
  type Catalog,
  type Edit,
  type Row,
} from "./model";
const tabs = ["브랜드·판매처 관리", "검수 대기", "진행 중", "전체 행사"];
export default function List({
  db,
  open,
  busy,
}: {
  db: Catalog;
  open: (edit: Edit) => void;
  busy: boolean;
}) {
  const [tab, choose] = useState(0),
    [query, search] = useState(""),
    [grade, rank] = useState(""),
    [filter, select] = useState("");
  const counts = [
    db.brands.length,
    ...tabs
      .slice(1, 3)
      .map((t) => db.events.filter((x) => phase(x) === t).length),
    db.events.length,
  ];
  const priority = (x: Row) => !x.state || x.state === "미확인" ? (x.requestKey ? 0 : 1) : 2;
  const rows = (tab ? db.events : db.brands)
    .map((x, i) => ({ x, i, status: tab ? phase(x) : x.state || "미확인" }))
    .filter(
      ({ x, status }) =>
        (tab === 0 || tab === 3 || status === tabs[tab]) &&
        (!filter || filter === status) &&
        (!grade || grade === x.grade) &&
        Object.values(x)
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => (tab ? Number(!a.x.end) - Number(!b.x.end) : priority(a.x) - priority(b.x)));
  function actions(x: Row, i: number) {
    const url = safe(tab ? x.url : x.officialUrl || x.url);
    return (
      <div className="flex flex-wrap gap-2 items-center">
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer">
            {tab ? "상세" : "공식몰"} ↗
          </a>
        )}
        {tab ? (
          <button
            disabled={busy}
            onClick={() => open({ mode: "행사", index: i, item: x })}
          >
            검수
          </button>
        ) : (
          <>
            <button
              disabled={busy}
              onClick={() => open({ mode: "판매처 관리", index: i, item: x })}
            >
              판매처 관리
            </button>
            <button
              disabled={busy}
              onClick={() => open({ mode: "확인 기록", index: i, item: x })}
            >
              {x.requestKey ? "검수" : "기록"}
            </button>
            <button
              disabled={busy || !!x.requestKey && x.state !== "확인 완료"}
              onClick={() =>
                open({ mode: "행사", index: -1, item: { brand: x.brand } })
              }
            >
              ＋ 행사
            </button>
          </>
        )}
      </div>
    );
  }
  return (
    <>
      <nav>
        {tabs.map((t, i) => (
          <button
            key={t}
            aria-pressed={tab === i}
            onClick={() => {
              choose(i);
              search("");
              rank("");
              select("");
            }}
          >
            {t}
            <strong>{counts[i]}</strong>
          </button>
        ))}
      </nav>
      <div className="bar">
        <h2>
          {tabs[tab]} · {rows.length}
        </h2>
        <input
          className="ml-auto"
          aria-label="검색"
          placeholder="브랜드, 행사, 메모 검색"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        {!tab && (
          <select
            aria-label="등급"
            value={grade}
            onChange={(e) => rank(e.target.value)}
          >
            <option value="">전체 등급</option>
            {["A", "B", "C"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        )}
        {(tab === 0 || tab === 3) && (
          <select
            aria-label="상태"
            value={filter}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">전체 상태</option>
            {(tab
              ? ["검수 대기", "진행 중", "예정", "보류", "종료"]
              : checks
            ).map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        )}
      </div>
      <div className="sheet">
        <table>
          <thead>
            <tr>
              {[
                "브랜드·판매처",
                ...(tab ? ["행사 / 검수 메모", "기간", "상태"] : ["등급", "상태", "확인할 내용"]),
                "확인일",
                "관리",
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ x, i, status }) => (
              <tr key={i}>
                <td>
                  <b>{x.brand}</b>
                  <small>{tab ? x.found && "수집 " + x.grade : x.type}</small>
                </td>
                {tab !== 0 && <td className="memo">
                  {x.title}
                  <small>{x.memo}</small>
                  {status === "종료" && x.closeReason}
                </td>}
                <td>
                  {tab ? (
                    <>
                      {x.start || "미확인"}
                      <small>~ {x.end || x.kind || "미확인"}</small>
                    </>
                  ) : (
                    x.grade
                  )}
                </td>
                <td>
                  <span className="tag">{status}</span>
                </td>
                {!tab && <td className="memo">
                  {x.memo}
                  {x.tested && <small>테스트 {x.tested}</small>}
                  {x.candidate && !x.officialUrl && safe(x.candidate) &&
                    <a href={safe(x.candidate)} target="_blank" rel="noopener noreferrer">공식몰 후보 ↗</a>}
                  <small>{x.note}</small>
                </td>}
                <td>{x.checked || x.found || "—"}</td>
                <td>{actions(x, i)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p className="p-8 text-center">해당 항목이 없습니다.</p>
        )}
      </div>
    </>
  );
}
