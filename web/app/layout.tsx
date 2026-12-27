import "./style.css";
import { origin, demo } from "../lib/store";

export const metadata = {
  metadataBase: new URL(origin),
  title: "꼬마핏 · 아동복 할인 캘린더",
  description: "아이 옷 할인 소식을 브랜드별로 모아보세요.",
  appleWebApp: { capable: true, title: "꼬마핏" },
  icons: { icon: "/kkomafit-favicon.png", apple: "/kkomafit-180.png" },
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
      <head>
        <link rel="manifest" href="/manifest.webmanifest" crossOrigin="use-credentials" />
      </head>
      <body>{children}</body>
    </html>
  );
}
