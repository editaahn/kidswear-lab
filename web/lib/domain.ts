// Keep one calendar row and publication ID per campaign. The existing brand
// text column uses comma-space only between independently registered names.
export const participants = (brand: string) => brand.split(", ");
export const mixedPrefix = "[성인·키즈] ";
const mallNames = new Map([
  ["goodwearmall.com", "굿웨어몰"],
  ["digital-akplaza.com", "AK플라자"],
  ["elandmall.co.kr", "이랜드몰"],
  ["ssfshop.com", "SSF샵"],
  ["looxloo.com", "룩스루"],
  ["musinsa.com", "무신사"],
  ["coupang.com", "쿠팡"],
]);

export function cardBrands(x: Deal) {
  const names = participants(x.brand);
  const host = URL.canParse(x.url) ? new URL(x.url).hostname.replace(/^www\./, "") : "";
  const mall = Array.from(mallNames).find(([domain]) =>
    host === domain || host.endsWith("." + domain)
  )?.[1] ?? (names.length > 1 ? host : "");
  const label = names.slice(0, 2).join(", ");
  return (mall ? mall + " > " : "") + label + (names.length > 2 ? " 등 " + names.length + "개" : "");
}

export type Deal = {
  id: string;
  brand: string;
  title: string;
  start: string;
  end: string;
  kind?: string;
  terms: string;
  url: string;
  verified: string;
};
export const day = (now = Date.now()) =>
  new Date(now + 32400000).toISOString().slice(0, 10);
export function validDate(d: string) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(d) &&
    Number.isFinite(Date.parse(d)) &&
    new Date(d).toISOString().slice(0, 10) === d
  );
}
export const shift = (d: string, n: number) =>
  new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10);
export const monday = (d: string) =>
  shift(d, -((new Date(d).getUTCDay() + 6) % 7));
export const md = (d: string) => d.slice(5).replace("-", ".");
export function approved(
  rows: Record<string, string>[],
  brands: {brand: string; url: string; officialUrl?: string; sellers?: string}[],
  today = day(),
): Deal[] {
  const seen = new Set<string>();
  return rows.map((x) => {
    const { id, brand, title, start, end, terms = "", url, verified } = x;
    const label = [brand || "브랜드 미입력", title].filter(Boolean).join(" · ");
    const fail = (reason: string): never => { throw Error(label + " — " + reason); };
    if (x.state !== "승인" || !/^[a-f0-9-]{36}$/.test(id))
      fail("승인 기록을 확인하고 다시 승인해 주세요.");
    if (typeof terms !== "string" || terms.length > 1500)
      fail("할인 조건은 1,500자 이내로 입력하세요.");
    if (![brand, title, url].every(v => typeof v === "string" && v.trim() && v.length <= 1500))
      fail("브랜드, 행사명, 주소를 각각 1,500자 이내로 입력하세요.");
    const open = x.kind === "종료일 미정" || x.kind === "상설 할인";
    if (!validDate(verified) || verified > today ||
        (open ? end !== "" || (start !== "" && !validDate(start))
              : (x.kind != null && x.kind !== "기간 한정") || !validDate(start) || !validDate(end) || start > end || end < today))
      fail("행사 기간과 검수일을 확인하세요.");
    const names = participants(brand);
    if (new Set(names).size !== names.length) fail("중복된 참여 브랜드입니다.");
    function parse(value: string, field: string) {
      if (!URL.canParse(value)) return fail(field + " 주소 형식이 잘못됐습니다.");
      const u = new URL(value);
      if (!/^https:\/\/[^/@\s]+(\/|$)/.test(value) || u.username || u.password || value.includes("\\"))
        fail(field + "는 계정 정보가 없는 HTTPS 주소를 사용하세요.");
      return u;
    }
    const u = parse(url, "행사 링크");
    for (const name of names) {
      const source = brands.find(b => b.brand === name) ?? fail("브랜드·판매처 목록에 등록되지 않았습니다.");
      const shops = [source.officialUrl || source.url, ...(source.sellers || "").split(/\s+/).filter(Boolean)];
      if (!shops.some(shop => parse(shop, "판매처").host === u.host))
        fail(name + " · " + u.host + " 미등록 · 브랜드 목록의 ‘판매처 관리’에서 공식몰 또는 추가 판매처로 등록하세요.");
    }
    const key = JSON.stringify([names.slice().sort(), u.href, start]);
    if (seen.has(key) || seen.has(id)) fail("같은 행사 또는 동일한 브랜드·주소·시작일이 중복됩니다.");
    seen.add(key);
    seen.add(id);
    // The review RPC compares saved values exactly, including legacy Unicode URLs.
    return { id, brand, title, start, end, ...(x.kind ? {kind:x.kind} : {}), terms: terms.trim(), url, verified };
  });
}
export function periodLabel(x: Deal, short = false) {
  const format = short ? md : (date: string) => date;
  if (x.end) return format(x.start) + " – " + format(x.end);
  return (x.start ? format(x.start) + " 시작 · " : "") + (x.kind || "종료일 미정");
}
export function weekly(items: Deal[], week: string, today: string) {
  return items
    .filter((x) => (!x.end || (x.end >= today && x.end >= week)) && x.start <= shift(week, 6))
    .sort((a, b) => {
      const future = Number(a.start > today) - Number(b.start > today);
      return (
        Number(!a.end) - Number(!b.end) || future ||
        (a.start > today
          ? a.start.localeCompare(b.start)
          : a.end.localeCompare(b.end)) ||
        a.id.localeCompare(b.id)
      );
    });
}

export type ShareKind = "brand" | "event" | "week";
export function sharePath(kind: ShareKind, value: string) {
  const key = encodeURIComponent(value);
  return kind === "brand" ? "/brands/" + key : "/share/" + kind + "/" + key;
}
export const imagePath = (kind: ShareKind, value: string) =>
  "/share-image/" + kind + "/" + encodeURIComponent(value);

export function brandDeals(events: Deal[], brand: string, today: string) {
  return events
    .filter(x => participants(x.brand).includes(brand) && (!x.end || x.end >= today))
    .sort((a,b) =>
      Number(a.start > today) - Number(b.start > today) ||
      (a.start > today ? a.start.localeCompare(b.start) : 0) ||
      Number(!a.end) - Number(!b.end) ||
      a.end.localeCompare(b.end) || a.id.localeCompare(b.id));
}

export function weekSummary(items: Deal[], week: string) {
  const unique = new Set(items.flatMap(x => participants(x.brand)));
  return {
    range: md(week) + " – " + md(shift(week, 6)),
    counts: unique.size + "개 브랜드 · 행사 " + items.length + "건",
  };
}

// Keep qualifiers with the rate, even when the title is too long for the image.
function discountLabel(item: Deal) {
  for (const field of [item.title, item.terms]) {
    const text = (field || "").normalize("NFKC");
    const rates = /(?:(?:최대|추가|쿠폰|최소|up to|~)\s*)?(\d{1,3}(?:\.\d+)?)\s*%(?:\s*(?:할인|쿠폰|off|sale|세일))?/gi;
    for (const match of text.matchAll(rates)) {
      const before = text.slice(0, match.index).trimEnd();
      const after = text.slice(match.index + match[0].length).trimStart();
      if (/[\d.]$/.test(text.slice(0, match.index)) || +match[1] <= 0 || +match[1] > 100) continue;
      if (/(적립|캐시백|포인트|증정|확률|당첨|환급|(?:^|\s)(?:면|울|다운)|코튼|순면|소재|함량|cotton)$/i.test(before) ||
          /^(적립|캐시백|포인트|증정|확률|당첨|환급|코튼|순면|소재|함량|cotton)/i.test(after)) continue;
      return match[0].trim().replace(/\s+/g, " ");
    }
  }
}

export function weekHighlights(items: Deal[], today: string) {
  const picks: (Deal & { discount: string })[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (item.start > today || (item.end && item.end < today)) continue;
    const keys = participants(item.brand).map(b => b.normalize("NFKC").replace(/\s/g, "").toLowerCase());
    if (keys.some(k => seen.has(k))) continue;
    const discount = discountLabel(item);
    if (!discount) continue;
    picks.push({ ...item, discount });
    keys.forEach(k => seen.add(k));
    if (picks.length === 3) break;
  }
  return picks;
}
