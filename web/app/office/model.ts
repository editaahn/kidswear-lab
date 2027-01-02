import { approved, day, participants, mixedPrefix } from "../../lib/domain";
export type Row = Record<string, string> & { brand: string; url: string };
export type Catalog = { brands: Row[]; events: Row[] };
export type Edit = {
  mode: "행사" | "판매처 관리" | "확인 기록";
  index: number;
  item: Partial<Row>;
};
export type Feed = {
  items: Row[];
  time: string;
  reports: [string, string, number][];
};
export const checks = [
  "미확인",
  "보류",
  "확인 완료",
  "행사 없음",
  "조건 미확인",
  "접근 불가",
];
export const states = ["검수 대기", "승인", "보류", "종료"];
export const phase = (e: Row, today = day()) =>
  e.end && e.end < today
    ? "종료"
    : e.state === "승인"
      ? e.start > today
        ? "예정"
        : "진행 중"
      : e.state;
export const safe = (url?: string) => {
  if (!url || !URL.canParse(url)) return "";
  const u = new URL(url);
  return !u.username && !u.password && ["https:", "http:"].includes(u.protocol)
    ? u.href
    : "";
};
export function update(db: Catalog, edit: Edit, form: FormData) {
  const v = Object.fromEntries(
    Array.from(form, ([k, value]) => [k, String(value).trim()]),
  );
  const { index: i, mode } = edit,
    next = structuredClone(db);
  if (mode === "판매처 관리") {
    const hosts = new Set<string>();
    function shop(raw: string) {
      const url = safe(raw);
      if (!url.startsWith("https://"))
        throw Error("계정 정보 없는 HTTPS 주소를 입력하세요.");
      const host = new URL(url).host;
      if (hosts.has(host)) throw Error(host + " 도메인이 중복됩니다.");
      hosts.add(host);
      return url;
    }
    Object.assign(next.brands[i], {
      officialUrl: shop(v.officialUrl),
      sellers: v.sellers
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean)
        .map(shop)
        .join("\n"),
    });
  } else if (mode === "확인 기록") {
    const row = next.brands[i];
    if (row.requestKey) {
      const url = safe(v.officialUrl);
      if ((v.officialUrl || v.state === "확인 완료") && !url.startsWith("https://"))
        throw Error("공식몰 HTTPS 주소를 확인하세요.");
      v.officialUrl = url;
      v.grade = v.state === "확인 완료" ? "B" : "C";
      if (v.state === "미확인") {
        delete row.tested;
        row.memo = "공식몰 수집 테스트 대기";
      }
    }
    Object.assign(row, v, { checked: v.state === "미확인" ? "" : day() });
  } else {
    const selected = form.getAll("brand").map(b => b === "나이키" ? "나이키키즈" : String(b).trim());
    v.brand = Array.from(new Set(selected)).join(", ");
    if (form.has("audience")) {
      v.title = v.title.replace(/^\[성인·키즈\]\s*/, "");
      if (v.title && v.audience === "mixed") v.title = mixedPrefix + v.title;
      delete v.audience;
    }
    v.url = safe(v.url);
    if (!v.brand || !v.url || !v.title)
      throw Error("브랜드, 행사명과 유효한 주소를 입력하세요.");
    if (v.start && !v.end && v.kind === "기간 한정") v.kind = "종료일 미정";
    if (v.end && v.start > v.end) throw Error("종료일을 확인하세요.");
    if (db.brands.some(b => selected.includes(b.brand) && b.requestKey && b.state !== "확인 완료"))
      throw Error("브랜드 검수를 먼저 완료하세요.");
    if (v.state === "승인") {
      v.publicId = edit.item.publicId || crypto.randomUUID();
      v.verified = day();
      approved([{ ...v, id: v.publicId }], db.brands);
    }
    if (
      db.events.some(
        (e, k) =>
          i !== k &&
          safe(e.url) === v.url &&
          participants(e.brand).some(b => selected.includes(b)) &&
          e.start === v.start,
      )
    )
      throw Error("이미 등록된 행사입니다.");
    const row = {
      ...edit.item,
      ...v,
      brand: v.brand,
      url: v.url,
      checked: day(),
    };
    if (i < 0) next.events.unshift(row);
    else next.events[i] = row;
  }
  return next;
}
export function merge(db: Catalog, feed: Feed) {
  const events = [...db.events];
  for (const x of feed.items) {
    if (
      !safe(x.url) ||
      (x.end && x.end < day()) ||
      !participants(x.brand).every((name, index) => db.brands.some(
        (b) => b.brand === name && ["A", "B"].includes(b.grade) &&
          (b.grade === x.grade || (index > 0 && /^https:\/\/www\.(?:elandmall\.co\.kr\/p\/planshop\?exhibitionNo=\d+|ssfshop\.com\/special\/\d+\/view)$/.test(x.url))),
      ))
    )
      continue;
    if (
      events.some(
        (y) =>
          y.id === x.id ||
          (participants(y.brand).some(b => participants(x.brand).includes(b)) &&
            safe(y.url) === safe(x.url) &&
            (!x.start || !y.start || x.start === y.start)),
      )
    )
      continue;
    events.unshift({ ...x, state: "검수 대기", checked: "" });
  }
  return { ...db, events };
}
