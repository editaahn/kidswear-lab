import { readFile } from "node:fs/promises";
import { deals, demo } from "../lib/store";
import { day } from "../lib/domain";
import Calendar from "./calendar";
export const dynamic = "force-dynamic";
export default async function Home() {
  const today = day();
  const events = (await deals()).filter((x) => !x.end || x.end >= today);
  const catalog = JSON.parse(await readFile("../admin/catalog.json", "utf8"));
  const registered: string[] = demo
    ? []
    : catalog.brands.map((b: { brand: string }) => b.brand);
  return (
    <>
      <Calendar
        events={events}
        today={today}
        registered={registered}
        demo={demo}
      />
      <footer className="wrap">
        꼬마핏　·　행사 조건과 재고는 공식 판매처에서 최종 확인해 주세요.
      </footer>
    </>
  );
}
