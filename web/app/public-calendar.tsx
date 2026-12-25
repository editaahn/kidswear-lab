import { Tools } from "./tools";
import { deals, demo } from "../lib/store";
import { day } from "../lib/domain";
import Calendar from "./calendar";
export const dynamic = "force-dynamic";
export default async function Home() {
  const today = day();
  const events = (await deals()).filter((x) => !x.end || x.end >= today);
  return (
    <>
      {" "}
      <header>
        <div className="wrap flex items-center justify-between">
          <a className="logo" href="/">
            <img
              src="/kkomafit-transparent.svg"
              alt="꼬마핏! 홈"
              width="1152"
              height="384"
            />
          </a>
          <Tools />
        </div>
      </header>
      {demo && <div className="demo">미리보기 · 가상 행사 데이터입니다</div>}
      <main className="wrap">
        <Calendar events={events} today={today} />
      </main>
      <footer className="wrap">
        꼬마핏　·　행사 조건과 재고는 공식 판매처에서 최종 확인해 주세요.
      </footer>
    </>
  );
}
