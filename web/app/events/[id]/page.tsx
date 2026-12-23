import { deals, demo, origin } from "../../../lib/store";
import { day } from "../../../lib/domain";
import { notFound } from "next/navigation";
import { Share } from "../../tools";
import { ArrowUpRight, ArrowLeft } from "lucide-react";
export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }> };
async function find({ params }: Props) {
  const { id } = await params;
  return (await deals()).find((x) => x.id === id && x.end >= day());
}
export async function generateMetadata(props: Props) {
  const x = await find(props);
  if (!x) return { title: "확인할 수 없는 행사", robots: { index: false } };
  const title = x.brand + " · " + x.title + " | 꼬마핏";
  const description = x.start + " ~ " + x.end + (x.terms ? " · " + x.terms.slice(0, 120) : "");
  const url = new URL("/events/" + x.id, origin).href;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      images: ["/share.png"],
      locale: "ko_KR",
      type: "website",
    },
  };
}
export default async function Event(props: Props) {
  const x = await find(props);
  if (!x) notFound();
  return (
    <section className="detail">
      <a href="/" className="inline-flex gap-2 mb-5">
        <ArrowLeft size={19} />
        주간 캘린더
      </a>
      <article>
        <span className="tag">{x.start > day() ? "진행 예정" : "진행 중"}</span>
        <b className="brand">{x.brand}</b>
        <h1>{x.title}</h1>
        <p>
          {x.start} ~ {x.end} (한국 시간)
        </p>
        <h2>할인 조건</h2>
        <p className="whitespace-pre-wrap">{x.terms || "세부 할인 조건은 공식몰에서 확인해 주세요."}</p>
        <p>
          판매처　{demo ? "예시" : new URL(x.url).hostname}
          <br />
          최근 확인　{x.verified}
        </p>
        <div className="flex gap-2 flex-wrap">
          {!demo && (
            <a
              className="primary"
              href={x.url}
              rel="noopener noreferrer"
              target="_blank"
            >
              공식몰에서 보기 <ArrowUpRight size={18} />
            </a>
          )}
          <Share />
        </div>
      </article>
    </section>
  );
}
