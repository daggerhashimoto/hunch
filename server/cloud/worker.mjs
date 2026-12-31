import { DurableObject } from "cloudflare:workers";
import { DEPLOYED, RELAYER_ADDRESS } from "../src/stellar.mjs";
import { createStore } from "../src/store.mjs";
import { createLive } from "../src/live.mjs";

function sqlite(sql) {
  return {
    exec: (query) => sql.exec(query),
    prepare(query) {
      return {
        run: (...args) => sql.exec(query, ...args),
        get: (...args) => sql.exec(query, ...args).toArray()[0],
        all: (...args) => sql.exec(query, ...args).toArray(),
      };
    },
  };
}

export class Hunch extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    if (RELAYER_ADDRESS !== DEPLOYED.accounts.relayer) throw Error("Unexpected relay identity");
    this.live = createLive(createStore(sqlite(ctx.storage.sql)), {
      hosted: true,
      onWrite: () => ctx.waitUntil(this.wakeBy(Date.now() + 1000)),
    });
  }

  async wakeBy(when) {
    const alarm = await this.ctx.storage.getAlarm();
    if (!alarm || alarm > when) await this.ctx.storage.setAlarm(Math.max(when, Date.now() + 500));
  }

  async fetch(request) {
    const { pathname: path } = new URL(request.url);
    const { method, headers } = request;
    let body = {};
    if (method === "POST") {
      try {
        body = await request.json();
      } catch {
        return Response.json({ error: "Invalid JSON" }, { status: 400 });
      }
    }
    await this.wakeBy(Date.now() + (path === "/api/stream" ? 15_000 : 60_000));
    const response = await this.live.request({ method, path, headers, body });
    if (path === "/api/health") response.headers.set("X-Hunch-Relay-Version", this.env.CF_VERSION_METADATA.id);
    return response;
  }

  async alarm() {
    try {
      await this.wakeBy(await this.live.tick());
    } catch (err) {
      console.warn("Testnet refresh failed", String(err.message).slice(0, 160));
      await this.wakeBy(Date.now() + 20_000);
    }
  }
}

// The Pages service binding is the only entry point.
export default {
  fetch() {
    return new Response("Not found", { status: 404 });
  },
};
