import "./style.css";
import { origin, demo } from "../lib/store";
import { Tools } from "./tools";
export const metadata = {
  metadataBase: new URL(origin),
  title: "꼬마핏 · 아동복 할인 캘린더",
  description: "아이 옷 할인 소식을 브랜드별로 모아보세요.",
  appleWebApp: { capable: true, title: "꼬마핏" },
  icons: { apple: "/192.png" },
  robots: demo ? { index: false } : undefined,
};
export const viewport = {
  themeColor: "#fffdf8",
  width: "device-width",
  initialScale: 1,
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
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
        <main className="wrap">{children}</main>
        <footer className="wrap">
          꼬마핏　·　행사 조건과 재고는 공식 판매처에서 최종 확인해 주세요.
        </footer>
      </body>
    </html>
  );
}
