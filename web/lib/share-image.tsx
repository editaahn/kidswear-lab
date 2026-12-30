import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Preview } from "./share";
import { periodLabel } from "./domain";

// Local, static 750-weight instance of the bundled OFL font, renamed per its license.
const asset = (file: string) =>
  readFile(path.join(process.cwd(), "public", file));
// Avoid remote emoji fetches in next/og. Keep full text on the HTML card.
const clean = (value: string) =>
  value
    .normalize("NFC")
    .replace(/[–—]/g, "-")
    .replace(/•/g, "·")
    .replace(/[^가-힣ㄱ-ㅎㅏ-ㅣ -~·…♥★☆“”‘’₩]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
const clip = (s: string, limit: number) => {
  const text = clean(s);
  if (text.length <= limit) return text;
  // Keep truncated amounts and percentages from reading like smaller discounts.
  const prefix = text.slice(0, limit - 1);
  return prefix.replace(/[0-9,.]+$/, "").trimEnd() + "…";
};

export async function renderPreview(info: Preview) {
  const [font, logo, coat] = await Promise.all([
    asset("fonts/KkomaDisplay.ttf"),
    asset("kkomafit-transparent.svg"),
    info.picks.length ? null : asset("pastel-puffer.png"),
  ]);
  const heading = clip(info.title, 28) || "할인 행사";
  const colors = ["#bf85df", "#9ad77c", "#ffcc49"];
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        background: "linear-gradient(115deg,#fffcf5,#fbe9dc)",
        width: "100%",
        height: "100%",
        color: "#342d2a",
        fontFamily: "KkomaDisplay",
        alignItems: "center",
        padding: "52px 64px",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: 530,
          height: "100%",
          alignItems: "flex-start",
          justifyContent: "space-between",
        }}
      >
        <img
          width={282}
          height={94}
          style={{ marginLeft: -48, marginTop: -12 }}
          src={"data:image/svg+xml;base64," + logo.toString("base64")}
        />
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            width: 520,
          }}
        >
          <div
            style={{
              fontSize: 27,
              color: "#74458b",
              padding: "9px 21px",
              background: "#f2e3fb",
              borderRadius: 40,
            }}
          >
            {clip(info.kicker, 15)}
          </div>
          <div
            style={{
              fontSize: heading.length > 12 ? 44 : 52,
              lineHeight: 1.22,
              letterSpacing: -1.5,
              marginTop: 20,
              wordBreak: "normal",
            }}
          >
            {heading}
          </div>
          <div
            style={{
              fontSize: 27,
              lineHeight: 1.35,
              color: "#68605c",
              marginTop: 18,
              wordBreak: "normal",
            }}
          >
            {clip(info.description, 44)}
          </div>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            fontSize: 28,
            color: "#73478b",
          }}
        >
          kkoma.fit
        </div>
      </div>
      {coat ? (
        <img
          width={520}
          height={520}
          src={"data:image/png;base64," + coat.toString("base64")}
        />
      ) : (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            width: 540,
            justifyContent: "center",
          }}
        >
          {info.picks.map((x, i) => (
            <div
              key={x.id}
              style={{
                display: "flex",
                flexDirection: "column",
                background: "#fff",
                padding: "25px 29px",
                margin: "9px 0",
                borderRadius: 26,
                boxShadow: "0 8px 18px #73478b0c",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  fontSize: 23,
                  color: "#74458b",
                }}
              >
                <div
                  style={{
                    background: colors[i],
                    height: 15,
                    width: 15,
                    borderRadius: 10,
                    marginRight: 12,
                  }}
                />
                {info.kind === "brand"
                  ? clean(periodLabel(x, true))
                  : clip(x.brand, 10)}
                {x.discount && (
                  <span
                    style={{
                      marginLeft: "auto",
                      fontSize: 23,
                      color: "#74458b",
                    }}
                  >
                    {clean(x.discount)}
                  </span>
                )}
              </div>
              <div style={{ fontSize: 30, marginTop: 9 }}>
                {clip(x.title, 15) || "할인 행사"}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>,
    {
      width: 1200,
      height: 630,
      fonts: [{ name: "KkomaDisplay", data: font, weight: 400 }],
      headers: { "Cache-Control": "public, max-age=60, s-maxage=300" },
    },
  );
}
