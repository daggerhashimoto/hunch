// Browser regression suite. Isolated synthetic accounts, stream and ledger.
// No requests to the relayer, wallet extensions, or Stellar.
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { preview } from "vite";
import {
  valid,
  available,
  payout,
  bestBid,
  shareEstimate,
  friendly,
  validPrice,
  fullPrice,
  decimal,
  countdown,
  marketGroups,
  marketStage,
  quotePrice,
} from "../src/lib/market.js";
import { mkdir } from "node:fs/promises";

const now = Math.floor(Date.now() / 1000);
const btc = {
  id: 1,
  category: "PRICE",
  assetSymbol: "BTC",
  targetPriceUsd: 100000,
  isAbove: true,
  question: "Will BTC be above $100,000?",
  createdTs: now - 400,
  expiryTs: now + 800,
  cutoffTs: now + 500,
  status: "Open",
  yesWeight: "250000000000",
  noWeight: "100000000",
  yesPowerUsdc: 50,
  noPowerUsdc: 25,
  yesPct: 66.7,
  noPct: 33.3,
  totalTickets: 2,
  oddsHistory: [{ yes_pct: 60 }, { yes_pct: 66.7 }],
  bids: [{ bidId: 10, buyer: "other", minWeight: "100", side: true, offerUsdc: 1.25 }],
  listings: [{ ticketId: 13, seller: "other", side: false, askUsdc: 1.2, powerUsdc: 80 }],
};
const event = {
  ...btc,
  id: 2,
  category: "SPORTS",
  assetSymbol: null,
  question: "Will Madrid win the final?",
  bids: [],
  listings: [],
};
const win = { ...event, id: 3, status: "Resolved", outcome: true, potUsdc: 0.32 };
const miss = {
  ...btc,
  id: 4,
  status: "Resolved",
  outcome: false,
  potUsdc: 0.96,
  bids: [],
  listings: [],
};
const account = {
  address: "fixture",
  walletUsdc: 250,
  principalUsdc: 0,
  allocatedPowerUsdc: 0,
  availablePowerUsdc: 0,
  totalYieldWonUsdc: 0,
  tickets: [],
};
const ticket = {
  id: 7,
  marketId: 1,
  side: true,
  active: true,
  claimed: false,
  owner: "fixture",
  staker: "fixture",
  powerUsdc: 50,
  weight: "250000000000",
};
const data = {
  stats: {
    accruedYieldUsdc: 1.6,
    totalPrincipalUsdc: 500,
    blendUnderlyingUsdc: 501.6,
    dustBufferUsdc: 0,
    unclaimedPotsUsdc: 0,
    yieldPerSecondUsdc: 0.0001,
  },
  blend: { supplyApyPct: 4, utilizationPct: 30, poolSuppliedUsdc: 4000 },
  prices: {
    BTC: { priceUsd: 99840 },
    ETH: { priceUsd: 3980 },
    SOL: { priceUsd: 113.938 },
    XLM: { priceUsd: 0.2346571 },
    XRP: { priceUsd: 1.11845 },
    LINK: { priceUsd: 13.23 },
    EURC: { priceUsd: 1.06 },
    AVAX: { priceUsd: 14.2934 },
  },
  contracts: {},
  leaderboard: [
    { address: "A", displayName: "Alex", wins: 1, streak: 1, principalUsdc: 250, totalYieldWonUsdc: 1 },
  ],
  recentTxs: [
    { tx_hash: "sample", summary: "Alex picked YES with $50 power on Market #1", created_at: now - 60 },
  ],
  markets: [
    btc,
    event,
    win,
    miss,
    { ...btc, id: 5, cutoffTs: now - 60, expiryTs: now - 10, bids: [], listings: [] },
    { ...event, id: 6, category: "CULTURE", question: "Best picture?" },
  ],
};
assert.equal(shareEstimate(btc, true, 50, now), 0.5);
assert.equal(payout(win, ticket), 0.32);
assert.equal(payout(miss, ticket), 0);
assert.equal(
  available({ ...account, principalUsdc: 100, tickets: [{ ...ticket, marketId: 3 }] }, data.markets),
  50,
);
assert.equal(bestBid(btc, ticket, "other"), undefined);
assert.equal(friendly(data.recentTxs[0].summary), "Alex picked YES with 50 USDC on Market #1");
for (const n of ["NaN", "-1", "Infinity", "0.00000001", "1.1.2", "0", "1e4"])
  assert.equal(valid(n), false);
assert(valid("0.0000001"));
assert.equal(decimal(0.0000001), "0.0000001");
assert(validPrice("0.10629601796467"));
assert.equal(fullPrice(0.10629601796467), "$0.10629601796467");
assert(!validPrice("0.000000000000001"));
assert.equal(marketStage(btc, btc.cutoffTs - 1), "Open");
assert.equal(marketStage(btc, btc.cutoffTs), "Settling");
assert.equal(marketStage(btc, btc.expiryTs + 1), "Settling");
assert.equal(marketStage(miss, now), "Resolved");
assert.equal(marketStage({ ...btc, status: "Cancelled" }, now), "Cancelled");
assert.equal(countdown(119), "1m 59s");
assert.equal(countdown(59), "59s");
assert.equal(quotePrice(99840), "$99,840.00");
assert.equal(quotePrice(0.2346571), "$0.2347");
assert.equal(quotePrice(null), "—");
const ordered = marketGroups([btc, { ...event, cutoffTs: now + 1, expiryTs: now + 999 }], now);
assert.deepEqual(ordered.Open.map((m) => m.id), [2, 1], "Prioritize pick cutoffs over settlements");
assert.equal(friendly("Alex withdrew $50 principal (100% safe)"), "Alex withdrew 50 USDC principal");

async function suite(browser, origin, width, height) {
  const p = await browser.newPage({
    viewport: { width, height },
    isMobile: width < 760,
    hasTouch: width < 760,
    reducedMotion: width === 320 ? "reduce" : "no-preference",
  });
  const pf = structuredClone(account);
  const snapshot = structuredClone(data);
  let registeredId;
  let pickRequest, receiptReads = 0;
  const errors = [],
    calls = [];
  let fail = true,
    updatedAt = Date.now(),
    walletUnavailable = false,
    marketUnavailable = false;
  // Fresh fixture messages must not trigger the 25-second stale-feed recovery
  // while a long browser flow is testing a manual retry.
  const timestamp = () => {
    updatedAt = Math.max(Date.now(), updatedAt + 1);
    return updatedAt;
  };
  p.setDefaultTimeout(7000);
  p.on("pageerror", (err) => errors.push(err.message));
  await p.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { async writeText(text) { window.copied = text; } },
    });
    window.EventSource = class {
      static OPEN = 1;
      readyState = 1;
      constructor() {
        window.feed = this;
      }
      close() {}
    };
    window.freighterApi = {
      requestAccess: async () => ({ address: "fixture" }),
      getNetwork: async () => ({
        networkPassphrase: window.wrongNetwork ? "Wrong network" : "Test SDF Network ; September 2015",
      }),
      signTransaction: async () => ({ signedTxXdr: "test" }),
    };
  });
  await p.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (url.origin !== origin) return route.abort();
    if (!path.startsWith("/api/")) return route.continue();
    const json = (json, status = 200) => route.fulfill({ json, status });
    if (path.startsWith("/api/receipt/")) {
      assert.equal(req.method(), "GET");
      assert.equal(path, "/api/receipt/" + pickRequest);
      receiptReads++;
      return json({ txHash: "b".repeat(64) });
    }
    if (path === "/api/state" && marketUnavailable) return json({}, 503);
    if (path === "/api/user/fixture" && walletUnavailable) return json({}, 503);
    if (path === "/api/state") return json({ ...snapshot, updatedAt: timestamp() });
    if (path === "/api/user/fixture") return json(pf);
    if (path === "/api/passkey/register") {
      const { credentialId, publicKeyHex } = req.postDataJSON();
      registeredId = credentialId;
      assert.match(publicKeyHex, /^04[0-9a-f]{128}$/i);
      return json({ address: pf.address, displayName: "Test", credentialId, faucetUsdc: 250 });
    }
    if (path === "/api/passkey/lookup") {
      assert(registeredId);
      assert.equal(req.postDataJSON().credentialId, registeredId);
      return json({ address: pf.address, displayName: "Test", credentialId: registeredId });
    }
    if (path === "/api/passkey/prepare")
      return json({
        requiresSignature: true,
        challengeId: "local",
        signaturePayloadBase64Url: Buffer.alloc(32, 7).toString("base64url"),
      });
    if (path === "/api/passkey/submit") {
      const body = req.postDataJSON();
      assert.equal(body.challengeId, "local");
      assert.match(body.signatureHex, /^[0-9a-f]{128}$/i);
      calls.push({ action: "passkey:" + body.action, params: body.params });
      return json({ txHash: "fixture" });
    }
    if (path === "/api/guest/logout") return json({ ok: true });
    if (path === "/api/guest/create")
      return json({ address: pf.address, displayName: "Alex", faucetUsdc: 250 });
    if (path === "/api/freighter/prepare") return json({ xdr: "test" });
    if (path === "/api/guest/action" || path === "/api/freighter/submit" || path === "/api/faucet") {
      const { action = "faucet", params } = req.postDataJSON();
      calls.push({ action, params });
      if (action === "trust_usdc") pf.needsTrustline = false;
      if (action === "faucet") pf.faucetClaimed = true;
      if (action === "place_bid") {
        snapshot.markets[0].bids.unshift({ ...params, buyer: pf.address, bidId: 31 });
        pf.walletUsdc -= params.offerUsdc;
      }
      if (action === "cancel_bid") {
        const bid = snapshot.markets[0].bids.shift();
        assert.equal(bid.bidId, params.bidId);
        pf.walletUsdc += bid.offerUsdc;
      }
      if (action === "deposit") {
        pf.walletUsdc -= params.amountUsdc;
        pf.principalUsdc += params.amountUsdc;
        pf.availablePowerUsdc += params.amountUsdc;
      }
      if (action === "place_pick") {
        if (fail) {
          fail = false;
          return json({ error: "Fixture rejection" }, 400);
        }
        pf.availablePowerUsdc -= params.powerUsdc;
        pf.allocatedPowerUsdc += params.powerUsdc;
        pf.tickets = [
          { ...ticket, id: 8, staker: null, marketId: 3 },
          { ...ticket, id: 9, staker: null, marketId: 4 },
          { ...ticket },
        ];
        // The pick landed. Lose the POST response before the browser reads it.
        pickRequest = req.headers()["x-hunch-request-id"];
        assert.match(pickRequest, /^[a-f0-9-]{36}$/);
        return route.abort("failed");
      }
      if (action === "list_ticket") pf.tickets.at(-1).listedAskUsdc = params.askUsdc;
      if (action === "cancel_listing") pf.tickets.at(-1).listedAskUsdc = null;
      if (action === "claim_ticket") pf.tickets.find((t) => t.id === params.ticketId).claimed = true;
      return json({ txHash: "fixture" });
    }
    errors.push("Unknown API " + path);
    return json({}, 404);
  });
  const button = (name, root = p) => root.getByRole("button", { name, exact: typeof name === "string" });
  const click = async (name, root = p) =>
    width < 760 ? button(name, root).tap() : button(name, root).click();
  const dialog = p.getByRole("dialog");
  const wait = async (text) => p.getByText(text, { exact: true }).first().waitFor();
  async function snap(label) {
    await p.waitForTimeout(270);
    const text = await p.locator("body").innerText();
    assert(!/power|NaN|undefined|safebet/i.test(text), text);
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth),
      width,
      label + " overflow",
    );
    if (["deposit", "withdraw", "review", "bid", "home"].includes(label) && width < 760) {
      const clearance = await p.evaluate(() => {
        const button = document.querySelector("main .cta").getBoundingClientRect();
        const nav = document.querySelector("nav").getBoundingClientRect();
        return { gap: nav.top - button.bottom, bottom: button.bottom };
      });
      assert(clearance.gap >= 0, label + " obscured by the mobile dock at " + width);
      assert(clearance.bottom <= height, label + " action falls below the viewport at " + width);
    }
    if (process.env.SHOTS)
      await p.screenshot({ path: process.env.SHOTS + "/" + label + width + ".png", fullPage: false });
  }
  const dismiss = async () => {
    if (await button("Dismiss").count()) await click("Dismiss");
  };
  const action = async (name) => {
    await p.waitForFunction(() => document.querySelector("main[aria-busy=false]") !== null);
    assert.equal(calls.at(-1).action, name);
    await dismiss();
  };
  const update = async (snapshot) =>
    p.evaluate((state) => window.feed.onmessage({ data: JSON.stringify({ type: "state", state }) }), {
      ...snapshot,
      updatedAt: timestamp(),
    });
  try {
    const started = Date.now();
    await p.goto(origin);
    const intro = p.getByRole("dialog", { name: "Hunch predictions on Stellar" });
    await intro.waitFor();
    assert.deepEqual((await intro.locator("#intro-copy").innerText()).split("\n"), [
      "A lossless prediction market",
      "Wrong prediction? Keep your deposit.",
      "Right prediction? Win interest too.",
    ]);
    await p.locator(".app[inert] main .cta").waitFor({ state: "attached" });
    assert.equal(await button("Connect").count(), 0, "The market behind the intro must be inaccessible");
    assert.equal(await intro.locator("canvas").isVisible(), true);
    if (width === 320) {
      await p.waitForFunction(() => document.querySelector("#intro-copy")?.style.opacity === "1");
      const scene = intro.locator("canvas");
      const still = await scene.screenshot();
      await snap("intro");
      assert(still.equals(await scene.screenshot()), "Reduced motion should hold a still frame");
      await click("Skip intro");
    } else if (width === 390) {
      await p.keyboard.press("Escape");
    } else if (width === 1366) {
      // A round can close while the visitor reads the intro.
      const closed = structuredClone(data);
      closed.markets[0].cutoffTs = now - 1;
      await update(closed);
      await wait(event.question);
      await update(data);
    } else {
      await click("Skip intro");
    }
    await intro.waitFor({ state: "detached", timeout: 10000 });
    if (width === 1366) assert(Date.now() - started >= 5800, "Intro ended before the reading interval");
    await p.waitForFunction(() => document.activeElement === document.querySelector("main"));
    await wait("Review pick");
    assert.equal(await p.title(), "Hunch · Predictions on Stellar");
    assert.equal(await p.locator('link[rel="canonical"]').getAttribute("href"), "https://hunch.today/");
    await button("Hunch home").waitFor();
    await snap("home");
    await button(/^Prize pool · 1.6 USDC/).waitFor();
    await button(/Market details · BTC now \$99,840.00/).waitFor();
    await click(/^Prize pool ·/);
    await wait("Total deposits");
    await click("Close");
    await button(/^Choose side ·/).focus();
    await p.keyboard.press("Enter");
    await dialog.waitFor();
    await p.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert(
      await button(/^Choose side ·/).evaluate((e) => document.activeElement === e),
      "Dialog should return focus",
    );
    await click(/^Choose side ·/);
    await click(/No · below/, dialog);
    await click(/^Choose side ·/);
    await click(/Yes · at least/, dialog);
    await click(/^View target and market details ·/);
    await wait("Shared prize pool");
    await wait("Picks close");
    await wait("Settlement time");
    await snap("details");
    await p.keyboard.press("Escape");
    await click("Increase amount");
    await click("Decrease amount");
    await click(/^Edit USDC amount ·/);
    await p.getByLabel("Amount", { exact: true }).fill("0");
    assert(await button("Set amount").isDisabled());
    await click("50", dialog);
    await click("Set amount");
    await click("Review pick");
    await wait("Try as guest");
    await snap("join");
    await click("Try as guest");
    await wait("Deposit & confirm pick");
    await dismiss();
    await snap("review");
    await click("Deposit & confirm pick");
    await p
      .getByText(/Fixture rejection/)
      .first()
      .waitFor();
    await dismiss();
    await click("Confirm pick");
    await wait("Pick confirmed");
    assert.equal(receiptReads, 1);
    assert.equal(
      await p.getByRole("link", { name: /View transaction/ }).getAttribute("href"),
      "https://stellar.expert/explorer/testnet/tx/" + "b".repeat(64),
    );
    await snap("share");
    assert.deepEqual(
      calls.map((x) => x.action),
      ["deposit", "place_pick", "place_pick"],
    );
    assert.deepEqual(calls.at(-1).params, { marketId: 1, side: true, powerUsdc: 50 });
    const [dl] = await Promise.all([p.waitForEvent("download"), click("Save image")]);
    assert.equal(dl.suggestedFilename(), "hunch-1.png");
    if (process.env.SHOTS) await dl.saveAs(process.env.SHOTS + "/pick" + width + ".png");
    await click("Copy caption");
    await wait("Caption copied");
    const caption = await p.evaluate(() => window.copied);
    assert(caption.startsWith("I picked BTC at least $100,000\n50 test USDC · "));
    assert(caption.endsWith(" UTC\nHunch · Predictions on Stellar · https://hunch.today/"));
    await dismiss();
    await click("My picks", p.locator("main"));
    await snap("picks");
    await click("List for sale");
    await p.getByLabel("Amount", { exact: true }).fill("1.25");
    await click("Post listing");
    await action("list_ticket");
    await click("Cancel listing");
    await click("Remove listing");
    await action("cancel_listing");
    await click("Cash out");
    await click(/Accept 1.25 USDC/);
    await action("accept_bid");
    await click("Settled");
    await click(/Madrid/);
    await snap("claim");
    await click("Share pick");
    await p.getByRole("img", { name: /I picked Yes · Will Madrid win the final\?/ }).waitFor();
    await snap("event-share");
    await click("Copy caption");
    await wait("Caption copied");
    const eventCaption = await p.evaluate(() => window.copied);
    assert.equal(
      eventCaption,
      "I picked Yes · Will Madrid win the final?\n" + ticket.powerUsdc + " test USDC\nHunch · Predictions on Stellar · https://hunch.today/",
    );
    await dismiss();
    await click("My picks", p.locator("main"));
    await click("Settled");
    await click(/Madrid/);
    await p.getByLabel("Add winnings to vault").uncheck();
    await click("Claim to wallet");
    await action("claim_ticket");
    assert.deepEqual(calls.at(-1).params, { ticketId: 8, autoCompound: false });
    await click(/Missed/);
    await click("Acknowledge");
    await action("claim_ticket");
    await click("Vault");
    await snap("vault");
    await click("Deposit");
    await snap("deposit");
    await click("25");
    await click("Confirm deposit");
    await action("deposit");
    await click("Withdraw all");
    await snap("withdraw");
    await click("Confirm withdrawal");
    await action("withdraw");
    await click("Verify reserves");
    await snap("reserves");
    await click("Markets");
    await snap("markets");
    const rows = p.locator(".market-list .row");
    const tab = (stage) => button(new RegExp("^" + stage + "\\s*\\d+$"));
    assert.equal(await tab("Open").getAttribute("aria-pressed"), "true");
    assert.equal(await rows.count(), 3);
    assert.equal(await rows.filter({ hasText: "Closes in" }).count(), 3);
    await click(/^BTC \$99,840/);
    assert.equal(await rows.count(), 1);
    await click(/^Resolved\s/);
    assert.equal(await rows.count(), 1);
    assert.match(await rows.first().innerText(), /0\.96 USDC/);
    assert.doesNotMatch(await rows.first().innerText(), /Closes|% Yes|99,840/);
    await rows.first().click();
    await wait("Round prize");
    assert.equal(await dialog.getByText("No", { exact: true }).count(), 1);
    assert.equal(await dialog.getByText(/BTC price|Shared prize pool/).count(), 0);
    await click("Close");
    await click(/^BTC \$99,840/);
    assert.equal(await rows.count(), 2);
    await click(/^Open\s/);
    if (width === 390) {
      const cutoff = structuredClone(data);
      cutoff.markets[0].cutoffTs = now - 10;
      await update(cutoff);
      await button("Settling 2").waitFor();
      assert.equal(await rows.count(), 2);
      await click("Settling 2");
      await click(/BTC.*Settles in/);
      assert.equal(await button(/^Choose side/).count(), 0);
      assert.equal(await button("Settle via Reflector").count(), 0);
      const resolved = structuredClone(cutoff);
      Object.assign(resolved.markets[0], { status: "Resolved", outcome: false, potUsdc: 0.5 });
      await update(resolved);
      await wait("Round prize");
      await wait("0.5 USDC");
      assert.equal(await button("Review pick").count(), 0);
      await click("Browse open markets");
      await button("Resolved 3").waitFor();
      assert.equal(await tab("Open").getAttribute("aria-pressed"), "true");
      await update(data);
      await button("Open 3").waitFor();
    }
    const categories = p.getByLabel("Category", { exact: true });
    await categories.selectOption("Sports");
    await click(/Madrid.*Closes/);
    await snap("sport");
    await click(/^Choose side ·/);
    await click("No", dialog);
    await click("Markets");
    await categories.selectOption("Culture");
    await button(/Best picture/).waitFor();
    await click("Search markets");
    const marketSearch = p.getByLabel("Find a market");
    await marketSearch.fill("BTC");
    await click("Clear");
    assert.equal(await marketSearch.inputValue(), "");
    assert(await marketSearch.evaluate((el) => el === document.activeElement));
    await marketSearch.fill("nothing");
    await wait("No matching markets.");
    await click("Clear filters");
    await marketSearch.fill("#4");
    assert.equal(await tab("Resolved").getAttribute("aria-pressed"), "true");
    await click("Clear");
    await click(/^Settling\s/);
    assert.equal(await rows.count(), 1);
    await click(/Awaiting settlement/);
    assert.equal(await button(/^Choose side/).count(), 0);
    assert.equal(await button("Review pick").count(), 0);
    await click("Settle via Reflector");
    await action("resolve_price_market");
    await click("Markets");
    await click("Create");
    await click(/^Asset ·/);
    await snap("asset-choices");
    assert.equal(await dialog.locator(".asset svg").count(), 8);
    assert(
      await dialog
        .locator(".asset-choice")
        .evaluateAll((rows) => rows.every((row) => row.scrollWidth <= row.clientWidth + 1)),
    );
    await click(/ETH ·/, dialog);
    await click(/^Duration ·/);
    await click("1 hour", dialog);
    await snap("create");
    await click(/^Target price ·/);
    await p.getByLabel("Amount", { exact: true }).fill("1234.567891234");
    await click("Set price");
    await click("Create market", p.locator("main .controls"));
    await action("create_price_market");
    assert.equal(calls.at(-1).params.durationMinutes, 60);
    assert.equal(calls.at(-1).params.targetPriceUsd, 1234.567891234);
    assert(calls.at(-1).params.question.includes("$1,234.567891234"));
    await click("Leaderboard");
    await snap("leaders");
    await click("Markets", p.locator("nav"));
    await click("Ticket exchange");
    await snap("exchange");
    await click("Standing bids");
    await click("Place a bid");
    await snap("bid");
    await click("Review bid");
    await click(/Lock 1.75/);
    await action("place_bid");
    await click("Standing bids");
    await click("Cancel bid");
    await snap("refund");
    await click("Return 1.75 USDC");
    await action("cancel_bid");
    assert.equal(calls.at(-1).params.bidId, 31);
    await click("For sale");
    await click("Review purchase");
    await click(/Buy for/);
    await action("buy_ticket");
    await click("Account");
    await snap("account");
    await click("Sign out / switch account");
    await click("Connect");
    pf.needsTrustline = true;
    await p.evaluate(() => (window.wrongNetwork = true));
    await click("Connect Freighter");
    await wait("Switch your wallet to Stellar Testnet, then try again.");
    await dismiss();
    await p.evaluate(() => (window.wrongNetwork = false));
    await click("Connect Freighter");
    await click("Account");
    assert(await button("Get test USDC").isDisabled());
    await click("Trust USDC");
    await action("trust_usdc");
    assert.equal(await button("Trust USDC").count(), 0);
    await click("Get test USDC");
    await action("faucet");
    await wait("Test USDC already received.");
    if (browser.browserType().name() === "chromium" && width === 390) {
      await click("Sign out / switch account");
      const cdp = await p.context().newCDPSession(p);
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
      await click("Connect");
      await click("Create passkey");
      await click("Account");
      await click("Sign out / switch account");
      await click("Connect");
      await click("Use existing passkey");
      await button("Account").waitFor();
      await dismiss();
      await click("Vault");
      await click("Deposit");
      await click("25");
      await click("Confirm deposit");
      await action("passkey:deposit");
      await cdp.send("WebAuthn.disable");
    }
    await click("Markets", p.locator("nav"));
    await button(/BTC.*Closes/)
      .first()
      .click();
    await click("Review pick");
    await button(/confirm pick/i).waitFor();
    const closed = structuredClone(data);
    closed.markets[0].cutoffTs = now - 1;
    await update(closed);
    await wait("Picks are closed.");
    assert.equal(await button(/confirm pick/i).count(), 0);
    const full = structuredClone(data);
    full.markets[0].targetPriceUsd = 48838.7439468012;
    full.markets[0].listings[0].seller = pf.address;
    pf.principalUsdc = 200710.0032314;
    pf.availablePowerUsdc = 200710.0032314;
    await update(full);
    await button(/Vault\s*200,710 USDC/).waitFor();
    await wait("Full target");
    await wait("$48,838.7439468012");
    await click("Edit pick");
    await click(/^Edit USDC amount ·/);
    await click("Max", dialog);
    await click("Set amount");
    await snap("max");
    await click("Vault");
    await snap("big-vault");
    await click("Markets");
    await click("Ticket exchange");
    await wait("Manage my pick");
    assert.equal(await button("Review purchase").count(), 0);
    await update(data);
    await click("Review purchase");
    const changed = structuredClone(data);
    changed.markets[0].listings[0].askUsdc = 8;
    await update(changed);
    await wait("Listing changed. Refresh your selection.");
    assert(await button(/Buy for/).isDisabled());
    await click("Close");
    const expired = structuredClone(data);
    expired.markets[0].expiryTs = now - 1;
    expired.markets[0].cutoffTs = now - 10;
    expired.markets[0].bids[0].buyer = pf.address;
    await update(expired);
    await click("Standing bids");
    await click("Cancel bid");
    await update(data);
    await wait("This bid is no longer available.");
    assert(await button(/Return 1.25/).isDisabled());
    await click("Close");
    // Keep the relay unavailable until the stream recovers. The automatic
    // reconnect timer can otherwise race a tap during the manual retry test.
    marketUnavailable = true;
    await p.evaluate(() => window.feed.onerror());
    await wait("Reconnecting · Refresh markets");
    marketUnavailable = false;
    await update(data);
    await button("Reconnecting · Refresh markets").waitFor({ state: "hidden" });
    await p.evaluate(() => window.feed.onmessage({ data: JSON.stringify({ type: "unavailable" }) }));
    await wait("Reconnecting · Refresh markets");
    const walletResponse = (code) =>
      p.waitForResponse((r) => r.url().endsWith("/api/user/fixture") && r.status() === code);
    await Promise.all([walletResponse(200), click("Reconnecting · Refresh markets")]);
    await button("Reconnecting · Refresh markets").waitFor({ state: "hidden" });
    await click("Vault");
    await wait("Vault allocation");
    walletUnavailable = true;
    await Promise.all([walletResponse(503), update(data)]);
    await button("Retry").waitFor();
    walletUnavailable = false;
    await Promise.all([walletResponse(200), click("Retry")]);
    await wait("Vault allocation");
    await update({ ...data, markets: [] });
    await click("Hunch home");
    await wait("No market selected.");
    marketUnavailable = true;
    await p.reload();
    await wait("Markets are unavailable.");
    assert.equal(await intro.count(), 0, "Reload should go straight to the app");
    marketUnavailable = false;
    await click("Retry");
    await wait("Review pick");
    await button("Account").waitFor();
    // The browser can lose its network while EventSource still reports OPEN.
    await p.context().setOffline(true);
    await wait("Reconnecting · Refresh markets");
    assert(await button("Review pick").isDisabled());
    await Promise.all([walletResponse(200), p.context().setOffline(false)]);
    await button("Reconnecting · Refresh markets").waitFor({ state: "hidden" });
    assert(await button("Review pick").isEnabled());
    assert.deepEqual(errors, []);
    console.log(browser.browserType().name(), width, "OK", calls.map((c) => c.action).join(", "));
  } catch (e) {
    console.error("Failed", width, errors, await p.locator("body").innerText());
    throw e;
  } finally {
    await p.close();
  }
}
if (process.env.SHOTS) await mkdir(process.env.SHOTS, { recursive: true });
const server = await preview({ preview: { port: 0, host: "127.0.0.1" }, configFile: false });
try {
  const engine = process.env.ENGINE === "webkit" ? webkit : chromium;
  const browser = await engine.launch();
  try {
    const sizes = [
      [320, 568],
      [390, 844],
      [1366, 900],
    ];
    if (process.env.EXTENDED) sizes.push([375, 667], [412, 915], [768, 1024], [1024, 768], [1440, 900]);
    for (let i = 0; i < sizes.length; i += 3) {
      await Promise.all(
        sizes
          .slice(i, i + 3)
          .map(([w, h]) => suite(browser, "http://localhost:" + server.httpServer.address().port, w, h)),
      );
    }
  } finally {
    await browser.close();
  }
} finally {
  server.httpServer.close();
}
