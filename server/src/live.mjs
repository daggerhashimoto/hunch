import {
  RELAYER_ADDRESS,
  buildActionOperation,
  relayerKeypair,
  submitSignedOperation,
} from "./stellar.mjs";
import { createSnapshotReader } from "./snapshot.mjs";
import { createApi } from "./api.mjs";

const encoder = new TextEncoder();
const streamData = (msg) => encoder.encode("data: " + JSON.stringify(msg) + "\n\n");

// The single Testnet relay owns the signing queue and one live order book.
// Drop reads begun before a write. They must never overwrite a confirmed fill.
export function createLive(store, { hosted = false, onWrite = () => {} } = {}) {
  const snapshot = createSnapshotReader(store);
  const clients = new Set();
  let revision = 0,
    current = null,
    reading;
  function publish(payload) {
    if (!clients.size) return;
    const data = streamData(payload);
    for (const client of clients) {
      try {
        client.enqueue(data);
      } catch {
        clients.delete(client);
      }
    }
  }
  function invalidate() {
    revision++;
    current = null;
    onWrite();
  }

  async function refresh(maxAge = 15_000) {
    if (current && Date.now() - current.updatedAt < maxAge) return current;
    while (true) {
      const version = revision;
      reading ??= snapshot()
        .then((state) => {
          if (version === revision) {
            current = state;
            publish({ type: "state", state });
          }
        })
        .catch((error) => {
          current = null;
          publish({ type: "unavailable" });
          throw error;
        })
        .finally(() => {
          reading = null;
        });
      await reading;
      if (current) return current;
    }
  }

  function stream() {
    let client;
    const body = new ReadableStream({
      start(controller) {
        client = controller;
        clients.add(client);
        client.enqueue(encoder.encode("retry: 3500\n\n"));
        if (current) client.enqueue(streamData({ type: "state", state: current }));
      },
      cancel() {
        clients.delete(client);
      },
    });
    return new Response(body, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store, no-transform",
      },
    });
  }

  const api = createApi({ store, afterWrite: invalidate, hosted });
  async function request(req) {
    if (req.method === "GET" && req.path === "/api/state") {
      try {
        return Response.json(await refresh());
      } catch (err) {
        console.warn("Market read failed", err.message.slice(0, 140));
        return Response.json({ error: "Unable to refresh markets" }, { status: 503 });
      }
    }
    if (req.method === "GET" && req.path === "/api/stream") return stream();
    return api(req);
  }

  // At most one paid Testnet operation per tick. Re-read after a ledger close
  // before choosing the next action, even if an earlier round was settled manually.
  async function tick(resolve = true) {
    const { markets, prices } = await refresh(0);
    const now = Date.now();
    let next = now + 300_000;
    if (resolve) {
      const live = markets.filter((m) => m.category === "PRICE" && m.status === "Open");
      const expired = live.find((m) => now >= (m.expiryTs + 15) * 1000);
      const missing = ["BTC", "XLM"].find(
        (sym) =>
          prices[sym]?.priceUsd && !live.some((m) => m.assetSymbol === sym && m.expiryTs * 1000 > now),
      );
      if (expired || missing) {
        const action = expired ? "resolve_price_market" : "create_price_market";
        const price = prices[missing]?.priceUsd;
        const params = expired
          ? { marketId: expired.id }
          : {
              question:
                "Will " +
                missing +
                " stay above $" +
                (missing === "BTC"
                  ? price.toLocaleString("en-US", { maximumFractionDigits: 0 })
                  : price.toFixed(4)) +
                " in the next 15 min?",
              assetSymbol: missing,
              targetPriceUsd: price,
              isAbove: true,
              durationMinutes: 15,
            };
        const op = buildActionOperation(action, params, RELAYER_ADDRESS);
        const { txHash, result } = await submitSignedOperation(relayerKeypair, op);
        store.recordTx({
          txHash,
          action,
          userAddress: RELAYER_ADDRESS,
          marketId: expired ? expired.id : Number(result),
          summary: expired
            ? "Settled Market #" + expired.id + " via Reflector (" + (result ? "Yes" : "No") + ")"
            : "Opened a 15-minute " + missing + " market",
        });
        invalidate();
        return Date.now() + 1500;
      }
      for (const m of live) next = Math.min(next, (m.expiryTs + 15) * 1000);
    }
    return clients.size ? Math.min(next, Date.now() + 15_000) : next;
  }
  return { request, refresh, tick };
}
