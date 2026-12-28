import "./style.css";
import { origin } from "../lib/store";

export const metadata = {
  metadataBase: new URL(origin),
  title: "꼬마핏",
  applicationName: "꼬마핏",
  appleWebApp: { capable: true, title: "꼬마핏" },
  icons: { icon: "/kkomafit-favicon.png", apple: "/kkomafit-180.png" },
  robots: { index: false, follow: false },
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
