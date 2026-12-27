// Export launcher sizes from the original vector lettering. Keep the header SVG intact.
import { readFile } from "node:fs/promises";
import sharp from "sharp";

const logo = await readFile("public/kkomafit-transparent.svg", "utf8");
const paths = [
  ...logo.matchAll(/<path fill="rgb\((\d+),(\d+),(\d+)\)"[^>]*\/>/g),
];
const layer = (name) =>
  paths
    .filter(([, r, g, b]) => {
      if (+r > +g && +r > +b) return name === "핏";
      if (+g > +b) return name === "마";
      return (+r > +g ? "꼬" : "!") === name;
    })
    .map(([path]) => path)
    .join("");
const rows = `<g transform="translate(-421 -332)">${layer("꼬")}${layer("마")}</g>
<g transform="translate(0 6) scale(1.06) translate(-800 -56)">${layer("핏")}${layer("!")}</g>`;
const initial = `<g transform="translate(-308 -192)">${layer("꼬")}</g>`;

async function render(name, size, box, art) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size * 3}" height="${size * 3}" viewBox="${-box / 2} ${-box / 2} ${box} ${box}">${art}</svg>`;
  await sharp(Buffer.from(svg))
    .resize(size)
    .flatten({ background: "#fffdf8" })
    .png({ compressionLevel: 9 })
    .toFile(`public/kkomafit-${name}.png`);
}
for (const size of [180, 192, 512]) await render(size, size, 622, rows);
// The maskable icon's safe circle has a radius of 40% of its width.
await render("maskable", 512, 794, rows);
await render("favicon", 48, 270, initial);
