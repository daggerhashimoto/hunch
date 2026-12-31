// Read-only release check for a Pages hostname or the private Wrangler preview.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const manifest = JSON.parse(readFileSync(resolve(root, "deployed-testnet.json")));
const origin = process.env.HUNCH_ORIGIN || "https://hunch.today";
assert(
  ["https://hunch.today", "https://hunch-today.pages.dev", "https://localhost:8793"].includes(origin),
);
assert.equal(manifest.networkPassphrase, "Test SDF Network ; September 2015");
assert.equal(manifest.rpcUrl, "https://soroban-testnet.stellar.org");
const get = async (path) => {
  const response = await fetch(origin + path, {
    redirect: "error",
    signal: AbortSignal.timeout(45_000),
  });
  assert.equal(response.status, 200, path);
  if (path.startsWith("/api/")) assert.match(response.headers.get("Cache-Control"), /no-store/);
  return response;
};
const health = await get("/api/health");
const version = health.headers.get("X-Hunch-Relay-Version");
assert(version, "No active relay version");
if (process.env.HUNCH_VERSION) assert.equal(version, process.env.HUNCH_VERSION);
const info = await health.json();
assert.equal(info.network, "testnet");
assert.equal(info.relayerAddress, manifest.accounts.relayer);
assert.deepEqual(info.contracts, manifest.contracts);
console.log("Testnet relay", version);

const live = await get("/api/state");
const snapshot = await live.json();
assert.deepEqual(snapshot.contracts, info.contracts);
assert.equal(snapshot.passkeyWasmHash, manifest.passkeyWasmHash);
assert.equal(snapshot.network, "testnet");
assert.equal(snapshot.relayerAddress, info.relayerAddress);
assert(Date.now() - snapshot.updatedAt < 90_000);
assert.equal(snapshot.stats.marketCount, snapshot.markets.length);
assert(
  snapshot.markets.some((market) => market.status === "Open" && market.cutoffTs * 1000 > Date.now()),
);
for (const symbol of ["BTC", "XLM"]) {
  const quote = snapshot.prices[symbol];
  assert(
    quote.priceUsd > 0 && Date.now() - quote.timestamp * 1000 <= 900_000,
    "Stale " + symbol + " quote",
  );
}
console.log(snapshot.markets.length, "markets and", Object.keys(snapshot.prices).length, "prices");
const relay = await (await get("/api/user/" + info.relayerAddress)).json();
assert.equal(relay.needsTrustline, false);
assert(relay.walletUsdc >= 250);
console.log("Faucet", relay.walletUsdc, "test USDC");

const dist = resolve(root, "web/dist");
const assets = readdirSync(dist, { recursive: true, withFileTypes: true }).filter(
  (file) => file.isFile() && !file.name.startsWith("_"),
);
for (const file of assets) {
  const disk = resolve(file.parentPath, file.name);
  const path = disk.slice(dist.length).replace(/\/index\.html$/, "/");
  const response = await get(path);
  if (file.name === "index.html") {
    assert.match(response.headers.get("Content-Type"), /^text\/html/);
    assert.match(response.headers.get("Content-Security-Policy"), /connect-src 'self'/);
    assert.match(response.headers.get("Cache-Control"), /must-revalidate/);
  }
  if (path === "/site.webmanifest") assert.match(response.headers.get("Content-Type"), /manifest\+json/);
  if (path.startsWith("/assets/")) assert.match(response.headers.get("Cache-Control"), /immutable/);
  const actual = Buffer.from(await response.arrayBuffer());
  const expected = readFileSync(disk);
  assert(actual.equals(expected), "Served asset differs from local build " + path);
}
console.log("Matched", assets.length, "assets byte for byte at", origin);

// A cached snapshot alone cannot prove that orders and settlements stream live.
const updates = await get("/api/stream");
assert.match(updates.headers.get("Content-Type"), /^text\/event-stream/);
let pending = "";
let refreshed = false;
for await (const chunk of updates.body.pipeThrough(new TextDecoderStream())) {
  const events = (pending + chunk).split("\n\n");
  pending = events.pop();
  for (const event of events) {
    if (!event.startsWith("data: ")) continue;
    const message = JSON.parse(event.slice(6));
    assert.equal(message.type, "state");
    assert.equal(message.state.network, "testnet");
    assert.deepEqual(message.state.contracts, manifest.contracts);
    if (message.state.updatedAt > snapshot.updatedAt) refreshed = true;
  }
  if (refreshed) break;
}
assert(refreshed, "Stream ended before the next market update");
console.log("Received fresh market data over the live stream");
