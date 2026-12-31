import { readdirSync, readFileSync, writeFileSync } from "node:fs";

// A wildcard also caches the HTML fallback when a new asset reaches an older
// Pages deployment. Only fingerprinted files in this build are immutable.
const dist = new URL("../dist/", import.meta.url);
const base = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");
const rules = readdirSync(new URL("assets/", dist))
  .filter((name) => /-[\w-]{8}\.\w+$/.test(name))
  .sort()
  .map((name) => `/assets/${name}\n  Cache-Control: public, max-age=31536000, immutable\n`);
writeFileSync(new URL("_headers", dist), [base, ...rules].join("\n"));
