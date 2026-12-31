// Run with npm run brand. The exports ship as static files, so ordinary
// builds and deployments don't need a Playwright browser installed.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { hunch } from "../src/lib/brand.js";

const { ink, mint, paper, width, height, markWidth, arch, eye, letters, domain } = hunch;
const site = new URL("../public/", import.meta.url);
const kit = new URL("../../output/hunch/brand/", import.meta.url);
const images = {};

async function asset(dir, filename, data) {
  await writeFile(new URL(filename, dir), data);
  if (dir === kit) {
    const type = filename.endsWith(".svg") ? "svg+xml" : "png";
    images[filename] = `data:image/${type};base64,${Buffer.from(data).toString("base64")}`;
  }
}

const path = (d, fill) => `<path d="${d}" fill="${fill}"/>`;
const svg = (w, h, content, label = "Hunch") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}">${content}</svg>`;
const wordmark = (lead, rest) => svg(width, height, path(arch + eye, lead) + path(letters, rest));
const mark = (fill) => svg(markWidth, height, path(arch + eye, fill));
const address = (lead, rest) =>
  path(arch + eye + hunch.period, lead) + path(letters + hunch.today, rest);

function tile(scale, radius = 0, bg = mint, fg = ink) {
  // Centre the eye horizontally and the stems vertically, allowing space for OS masks.
  return svg(100, 100, `<rect width="100" height="100" rx="${radius}" fill="${bg}"/>
    <g transform="translate(${50 - 44.14 * scale} ${50 - 49 * scale}) scale(${scale})">
      ${path(arch + eye, fg)}
    </g>`);
}

function stripes(x, h, count, step, color, reverse = false) {
  return Array.from({ length: count }, (_, i) => {
    const weight = (step * (reverse ? count - i : i + 1)) / (count + 1);
    return `<path d="M${x + i * step + 1.2} -10l${-0.12 * (h + 20)} ${h + 20}" stroke="${color}" stroke-width="${weight}"/>`;
  }).join("");
}

function banner(bg, lead, rest) {
  return svg(1500, 500, `<rect width="100%" height="100%" fill="${bg}"/>
    ${stripes(5, 500, 20, 14, lead, true)}
    ${stripes(1305, 500, 20, 14, lead)}
    <g transform="translate(320 184) scale(1.03)">${address(lead, rest)}</g>`, domain);
}

function social() {
  return svg(1200, 630, `<rect width="1200" height="630" fill="${ink}"/>
    ${stripes(632, 630, 10, 10, mint)}
    <g transform="translate(654 -177) scale(8.4)">${path(arch + eye, mint)}</g>
    <g transform="translate(78 203) scale(1.05)">${path(arch + eye, mint)}${path(letters, paper)}</g>
    <text x="80" y="369" fill="${paper}" font-size="34" font-weight="540">Predictions on Stellar Testnet</text>
    <text x="80" y="560" fill="${mint}" font-size="32" font-weight="640">${domain}</text>`);
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const font = await readFile(
    new URL("../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2", import.meta.url),
    "base64",
  );
  async function png(dir, name, content, w, h = w) {
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(`<!doctype html><style>
      @font-face{font-family:Inter;font-weight:100 900;src:url(data:font/woff2;base64,${font})}
      body{margin:0;font-family:Inter;letter-spacing:-.03em}svg{display:block;width:100%;height:100vh}
    </style>${content}`);
    await page.evaluate(() => document.fonts.ready);
    const bytes = await page.screenshot({ omitBackground: true });
    await asset(dir, name + ".png", bytes);
  }
  const vector = (dir, name, content) => asset(dir, name + ".svg", content + "\n");
  await vector(site, "mark", mark(mint));
  await vector(site, "hunch", wordmark(mint, paper));
  await vector(site, "favicon", tile(0.74, 22));
  await png(site, "favicon-32", tile(0.74, 22), 32);
  await png(site, "apple-touch-icon", tile(0.66), 180);
  await png(site, "hunch-192", tile(0.66, 22), 192);
  await png(site, "hunch-512", tile(0.66, 22), 512);
  await png(site, "hunch-maskable", tile(0.58), 512);
  await png(site, "hunch-social", social(), 1200, 630);

  if (process.argv.includes("--kit")) {
    await mkdir(kit, { recursive: true });
    for (const [name, lead, rest] of [
      ["primary", mint, paper],
      ["ink", ink, ink],
      ["paper", paper, paper],
      ["mint", mint, mint],
    ]) {
      await vector(kit, "hunch-" + name, wordmark(lead, rest));
      await png(kit, "hunch-" + name, wordmark(lead, rest), width * 5, height * 5);
      const full = svg(835, 125, address(lead, rest), domain);
      await vector(kit, "domain-" + name, full);
      await png(kit, "domain-" + name, full, 2505, 375);
      if (name === "primary") continue;
      await vector(kit, "mark-" + name, mark(lead));
      await png(kit, "mark-" + name, mark(lead), markWidth * 12, height * 12);
    }
    for (const [name, bg, fg, rest] of [["mint", mint, ink, ink], ["ink", ink, mint, paper]]) {
      const image = tile(0.59, 0, bg, fg);
      await vector(kit, "avatar-" + name, image);
      await png(kit, "avatar-" + name, image, 1024);
      await vector(kit, "banner-" + name, banner(bg, fg, rest));
      await png(kit, "banner-" + name, banner(bg, fg, rest), 1500, 500);
    }
    await png(kit, "hunch-social", social(), 1200, 630);

    await mkdir(new URL("icons/", kit), { recursive: true });
    for (const file of [
      "favicon.svg", "favicon-32.png", "apple-touch-icon.png",
      "hunch-192.png", "hunch-512.png", "hunch-maskable.png",
    ]) {
      await asset(kit, "icons/" + file, await readFile(new URL(file, site)));
    }

    // Embed the files for offline use. Browsers may navigate to file:// links
    // instead of honoring the download attribute on them.
    const license = await readFile(
      new URL("../node_modules/@fontsource-variable/inter/LICENSE", import.meta.url),
      "utf8",
    );
    await mkdir(new URL("type/", kit), { recursive: true });
    await writeFile(new URL("type/LICENSE.txt", kit), license);
    await writeFile(new URL("type/inter.woff2", kit), Buffer.from(font, "base64"));
    const template = await readFile(new URL("brand-kit.html", import.meta.url), "utf8");
    const gallery = template
      .replace("INTER_LICENSE", () => license)
      .replace("INTER_FONT", () => font)
      .replace("/* GALLERY_ASSETS */ {}", () => JSON.stringify(images));
    await writeFile(new URL("index.html", kit), gallery);
  }
} finally {
  await browser.close();
}
