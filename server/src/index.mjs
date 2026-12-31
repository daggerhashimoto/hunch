import express from "express";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { store } from "./db.mjs";
import { createLive } from "./live.mjs";

const PORT = Number(process.env.PORT || 4001);
const app = express();
const live = createLive(store, { onWrite: () => void refresh(false) });
let ticking = false;
async function refresh(tick) {
  try {
    if (!tick) return await live.refresh();
    if (ticking) return;
    ticking = true;
    try {
      // The hosted relay owns settlement. Opt in explicitly for a standalone network.
      await live.tick(process.env.SAFEBET_AUTO_RESOLVE === "1");
    } finally {
      ticking = false;
    }
  } catch (err) {
    console.warn("[Testnet]", err.message);
  }
}

app.use(express.json({ limit: "64kb" }));
app.use("/api", async (req, res) => {
  const response = await live.request({
    method: req.method,
    path: req.baseUrl + req.path,
    body: req.body,
    headers: new Headers(req.headers),
  });
  res.status(response.status);
  response.headers.forEach((value, key) => res.setHeader(key, value));
  res.setHeader("Cache-Control", "private, no-store");
  const body = Readable.fromWeb(response.body);
  res.on("close", () => body.destroy());
  body.on("error", () => res.destroy());
  body.pipe(res);
});

// Serve built production frontend when web/dist exists
const webDistDir = path.resolve(import.meta.dirname, "../../web/dist");
if (fs.existsSync(webDistDir)) {
  app.use(express.static(webDistDir));
  app.get(/^\/(?!api\/).*/, (_req, res) => {
    res.sendFile(path.join(webDistDir, "index.html"));
  });
}

app.listen(PORT, "127.0.0.1", async () => {
  console.log(`Hunch on Stellar Testnet at http://localhost:${PORT}`);
  await refresh(true);
  setInterval(() => void refresh(true), 20_000);
});
