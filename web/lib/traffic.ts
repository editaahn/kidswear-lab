export const sources = {
  kakao: "카카오톡",
  naver: "네이버",
  google: "Google",
  instagram: "Instagram",
  facebook: "Facebook",
  threads: "Threads",
  youtube: "YouTube",
  push: "웹 푸시",
  pwa: "홈 화면 앱",
  campaign: "기타 캠페인",
  referral: "기타 외부 사이트",
  direct: "직접·출처 미상",
};
export const features = {
  deal: "판매처 행사 열기",
  favorite: "관심 브랜드 추가",
  brand: "브랜드 목록 열기",
  liked: "관심 브랜드 필터",
  calendar: "주·날짜 선택",
  exclude: "상설 할인 제외",
  share: "공유 버튼",
  request: "브랜드 추가 요청 열기",
  alerts: "알림 설정 열기",
  apply: "알림 신청 버튼",
};
export type Source = keyof typeof sources;
export type Action = keyof typeof features | "visit";
export type Visit = { id: string; source: Source };
export type Report = {
  visits: number;
  daily: { date: string; visits: number; subscriptions: number }[];
  sources: { source: Source; visits: number; subscriptions: number }[];
  actions: Partial<Record<Action | "subscribed", number>>;
};
export function isVisit(value: unknown): value is Visit {
  const v = value as Visit;
  return (
    !!v &&
    typeof v.id === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
      v.id,
    ) &&
    typeof v.source === "string" &&
    Object.hasOwn(sources, v.source)
  );
}
export function channel(
  url: URL,
  referrer: string,
  agent: string,
  standalone: boolean,
): Source {
  const tag = url.searchParams.get("utm_source")?.trim().toLowerCase();
  if (tag) {
    if (["kakaotalk", "kakao", "카카오톡"].includes(tag)) return "kakao";
    if (["ig", "instagram"].includes(tag)) return "instagram";
    if (tag === "fb") return "facebook";
    return Object.hasOwn(sources, tag) ? (tag as Source) : "campaign";
  }
  if (/KAKAOTALK/i.test(agent)) return "kakao";
  if (/Instagram/i.test(agent)) return "instagram";
  if (standalone) return "pwa";
  if (!referrer) return "direct";
  try {
    const ref = new URL(referrer);
    if (ref.origin === url.origin) return "direct";
    const host = ref.hostname;
    if (/(^|\.)naver\.(com|me)$/.test(host)) return "naver";
    if (/(^|\.)google\.(co\.kr|com)$/.test(host)) return "google";
    if (/(^|\.)kakao\.com$/.test(host)) return "kakao";
    if (/(^|\.)instagram\.com$/.test(host)) return "instagram";
    if (/(^|\.)facebook\.com$/.test(host)) return "facebook";
    if (/(^|\.)threads\.(net|com)$/.test(host)) return "threads";
    if (/(^|\.)youtu(be\.com|\.be)$/.test(host)) return "youtube";
    return "referral";
  } catch {
    return "direct";
  }
}
export function rate(n: number, total: number) {
  return total
    ? ((100 * n) / total).toLocaleString("ko-KR", {
        maximumFractionDigits: 1,
      }) + "%"
    : "—";
}
export function fresh(last: number, now: number) {
  return now >= last && now - last < 1800000;
}
