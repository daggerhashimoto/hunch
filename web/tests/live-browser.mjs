// Browser helpers for an opt-in Testnet run. Never intercept ledger or API responses.
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

const deployment = JSON.parse(readFileSync(new URL("../../deployed-testnet.json", import.meta.url)));
const network = "Test SDF Network ; September 2015";
const rpcUrl = "https://soroban-testnet.stellar.org";
const local = "http://localhost:" + Number(process.env.SAFEBET_PORT || 4001);
export const origin = process.env.HUNCH_ORIGIN || local;
assert(
  [local, "https://hunch.today", "https://hunch-today.pages.dev"].includes(origin),
  "Unexpected test origin",
);
const folder = resolve(
  import.meta.dirname,
  "../../output/testnet",
  new Date().toISOString().replace(/[:.]/g, "-"),
);
const json = async (response) => {
  assert.ok(response.ok, response.status + " " + response.url);
  return response.json();
};
export const state = () => fetch(origin + "/api/state").then(json);
async function rpc(method, params) {
  const data = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }).then(json);
  assert(!data.error, data.error?.message);
  return data.result;
}
export async function checkNetwork() {
  assert.equal(deployment.network, "testnet");
  assert.equal(deployment.networkPassphrase, network);
  assert.equal(deployment.rpcUrl, rpcUrl);
  const [app, chain] = await Promise.all([state(), rpc("getNetwork")]);
  assert.equal(app.network, "testnet");
  if (origin !== local) assert.equal(app.relayerAddress, deployment.accounts.relayer);
  assert.deepEqual(app.contracts, deployment.contracts);
  assert.equal(chain.passphrase, network);
  assert(Date.now() - app.updatedAt < 120000, "Stale markets");
  mkdirSync(folder, { recursive: true });
  return folder;
}
export async function verify(hash) {
  assert.match(hash, /^[\da-f]{64}$/);
  for (let i = 0; i < 8; i++) {
    const tx = await rpc("getTransaction", { hash });
    if (tx.status === "NOT_FOUND") {
      await pause(1200);
      continue;
    }
    assert.equal(tx.status, "SUCCESS", hash);
    assert(tx.ledger > 0);
    return {
      hash,
      ledger: tx.ledger,
      closedAt: new Date(tx.createdAt * 1000).toISOString(),
      status: tx.status,
    };
  }
  throw Error("No ledger receipt for " + hash);
}

export async function recordSettlement(market) {
  const current = await state();
  // Local sessions can observe markets settled by a separate hosted relay.
  if (current.relayerAddress !== deployment.accounts.relayer) return;
  const event = "resolve_price_market";
  const tx = current.recentTxs.find(
    (row) =>
      row.action === event && row.market_id === market.id && row.user_address === current.relayerAddress,
  );
  assert(tx, "Missing automatic settlement for market " + market.id);
  const receipt = {
    name: "cloudflare",
    origin,
    event,
    ...(await verify(tx.tx_hash)),
    params: { marketId: market.id },
    result: market.outcome,
  };
  appendFileSync(resolve(folder, "settlements.jsonl"), JSON.stringify(receipt) + "\n");
  console.log("Relay settled", market.id, receipt.ledger, tx.tx_hash);
}

export async function client(page, name, { touch = false, passkey = false } = {}) {
  await checkNetwork();
  page.setDefaultTimeout(30000);
  const errors = [],
    transactions = [],
    checks = [];
  const write = (file, record) =>
    appendFileSync(resolve(folder, file + ".jsonl"), JSON.stringify(record) + "\n");
  if (passkey) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
  }
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (response) => {
    if (!response.url().startsWith(origin + "/api/") || response.request().method() !== "POST") return;
    const path = new URL(response.url()).pathname;
    const req = response.request().postDataJSON();
    const action = req.action || path.split("/").at(-1);
    checks.push(
      (async () => {
        const result = await response.json();
        if (!response.ok()) {
          const message = action + " " + response.status() + " " + String(result.error).slice(0, 280);
          errors.push(message);
          console.error(message);
          return;
        }
        if (
          result.address &&
          ["/api/guest/create", "/api/passkey/register", "/api/passkey/lookup"].includes(path)
        )
          clientState.address = result.address;
        for (const [event, hash] of [
          ["deploy", result.deployTxHash],
          ["fund", result.faucetTxHash],
          [action, result.txHash],
        ]) {
          if (!hash) continue;
          const receipt = {
            name,
            origin,
            event,
            ...(await verify(hash)),
            result: result.result,
            params: req.params,
          };
          transactions.push(receipt);
          write("receipts", receipt);
          console.log(name, event, receipt.ledger, hash);
        }
      })().catch((error) => {
        errors.push(error.message);
        console.error(error.message);
      }),
    );
  });
  const button = (label, root = page) =>
    root.getByRole("button", { name: label, exact: typeof label === "string" });
  const press = (locator) => (touch ? locator.tap() : locator.click());
  const click = (label, root) => press(button(label, root));
  const nav = (label) => click(label, page.locator("nav"));
  const dialog = page.getByRole("dialog");
  const body = () => page.locator("body").innerText();
  const dismiss = async () => {
    if (await button("Dismiss").isVisible()) await click("Dismiss");
  };
  const ready = async () => {
    await page.locator('main[aria-busy="false"]').waitFor({ timeout: 120000 });
    await Promise.all(checks);
    if (errors.length) throw Error(errors.join("\n"));
    if (await page.getByRole("alert").first().isVisible())
      throw Error(await page.getByRole("alert").first().innerText());
  };
  const snap = async (label) => {
    await page.waitForTimeout(420);
    const text = await body();
    assert(!/\b(?:power|NaN|undefined)\b/i.test(text), text);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, label);
    await page.screenshot({ path: resolve(folder, name + "-" + label + ".png"), scale: "css" });
  };
  const tx = async (label, expected, root) => {
    const start = transactions.length;
    await click(label, root);
    await ready();
    const completed = transactions.slice(start).sort((a, b) => a.ledger - b.ledger);
    assert.deepEqual(
      completed.map((t) => t.event),
      [expected].flat(),
    );
    await dismiss();
    return completed.at(-1).result;
  };
  const pf = async () => {
    assert(clientState.address);
    return fetch(origin + "/api/user/" + clientState.address).then(json);
  };
  const balance = async (label) => {
    const p = await pf();
    const { walletUsdc, principalUsdc, allocatedPowerUsdc: assigned, totalYieldWonUsdc: won } = p;
    const row = {
      name,
      label,
      walletUsdc,
      principalUsdc,
      assigned,
      won,
      tickets: p.tickets.map((t) => ({
        id: t.id,
        marketId: t.marketId,
        side: t.side,
        active: t.active,
        claimed: t.claimed,
        ask: t.listedAskUsdc,
      })),
    };
    write("balances", row);
    return row;
  };
  const clientState = {
    page,
    click,
    press,
    button,
    nav,
    dialog,
    body,
    ready,
    dismiss,
    snap,
    tx,
    pf,
    balance,
    transactions,
    errors,
  };
  await page.goto(origin);
  await button("Connect").waitFor();
  return clientState;
}
