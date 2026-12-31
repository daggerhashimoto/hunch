// Opt-in two-party Testnet flow. No API or ledger responses are mocked.
// A virtual platform authenticator and a disposable external signer authorize
// real transactions. Two faucet claims use 500 Testnet USDC in total.
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { checkNetwork, client, origin, state, recordSettlement } from "./live-browser.mjs";
import { installTestSigner } from "../../server/tests/test-signer.mjs";

assert(process.argv.includes("--wallets"), "Pass --wallets to run live Testnet trades");
const folder = await checkNetwork();
console.log("Recording Testnet trades in", folder);
const mobilePasskey = process.argv.includes("--mobile-passkey");
const chrome = await chromium.launch();
const safari = await webkit.launch();
try {
  const desktop = { viewport: { width: 1440, height: 900 } };
  const mobile = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  const sellerPage = await chrome.newPage(mobilePasskey ? mobile : desktop);
  const buyerPage = await safari.newPage(mobilePasskey ? desktop : mobile);
  const addr = await installTestSigner(buyerPage, origin);
  const seller = await client(sellerPage, "seller", { touch: mobilePasskey, passkey: true });
  const buyer = await client(buyerPage, "buyer", { touch: !mobilePasskey });
  buyer.address = addr;
  console.log(
    mobilePasskey
      ? "Mobile Chromium seller, desktop WebKit buyer"
      : "Desktop Chromium seller, mobile WebKit buyer",
  );

  const amount = (c, value) => c.page.getByLabel("Amount", { exact: true }).fill(String(value));
  const selectRow = (c, label) => c.press(c.page.locator("button.row").filter({ hasText: label }));
  const market = async (id) => (await state()).markets.find((m) => m.id === id);
  async function fund() {
    await buyer.click("Connect");
    await buyer.click("Connect Freighter");
    await buyer.ready();
    await buyer.dismiss();
    await buyer.click("Account");
    await buyer.button("Trust USDC").waitFor();
    assert(await buyer.button("Get test USDC").isDisabled());
    await buyer.tx("Trust USDC", "trust_usdc");
    await buyer.tx("Get test USDC", "faucet");
    assert.equal((await buyer.balance("funded")).walletUsdc, 250);

    await seller.click("Connect");
    await sellerPage.getByLabel("Display name").fill("Hunch QA");
    await seller.tx("Create passkey", ["deploy", "fund"]);
    assert.equal((await seller.balance("funded")).walletUsdc, 250);
  }
  async function createMarket() {
    await seller.nav("Markets");
    await seller.click("Create");
    await seller.click(/^Asset ·/);
    await seller.click(/^ETH ·/, seller.dialog);
    await seller.click(/^Duration ·/);
    await seller.click("5 minutes", seller.dialog);
    await seller.snap("new-market");
    const id = Number(
      await seller.tx("Create market", "create_price_market", sellerPage.locator("main .controls")),
    );
    const m = await market(id);
    assert.equal(m.status, "Open");
    assert.equal(m.assetSymbol, "ETH");
    return id;
  }
  async function pick(c, id, side, usdc, deposit = true) {
    await c.nav("Markets");
    await c.page.getByLabel("Find a market").fill("#" + id);
    await selectRow(c, /Closes in/);
    if (!side) {
      await c.click(/^Choose side ·/);
      await c.click(/^No · below/, c.dialog);
    }
    await c.click(/^Edit USDC amount ·/);
    await amount(c, usdc);
    await c.click("Set amount");
    await c.click("Review pick");
    await c.snap("review-" + usdc);
    const ticket = deposit
      ? await c.tx("Deposit & confirm pick", ["deposit", "place_pick"])
      : await c.tx("Confirm pick", "place_pick");
    const receipt = c.transactions.find((row) => row.event === "place_pick" && row.result === ticket);
    assert.equal(receipt.params.marketId, id);
    const link = c.page.getByRole("link", { name: /View transaction/ });
    assert.equal(
      await link.getAttribute("href"),
      "https://stellar.expert/explorer/testnet/tx/" + receipt.hash,
    );
    await c.snap("share-" + usdc);
    await c.click("My picks", c.page.locator("main"));
    return Number(ticket);
  }
  async function list(ask) {
    await seller.click("List for sale");
    await amount(seller, ask);
    await seller.tx("Post listing", "list_ticket");
  }
  async function exchange(c) {
    await c.nav("Markets");
    await c.click("Ticket exchange");
  }
  async function bid(id, offer) {
    await exchange(buyer);
    await buyer.click("Bid");
    await amount(buyer, offer);
    await buyer.click(/^Select market ·/);
    await buyer.click(new RegExp("^#" + id + " ·"), buyer.dialog);
    await buyer.click("Review bid");
    return Number(await buyer.tx("Lock " + offer + " USDC", "place_bid"));
  }
  async function refund(bidId, offer) {
    await exchange(buyer);
    await buyer.click("Standing bids");
    await selectRow(buyer, "#" + bidId + " ·");
    await buyer.click("Cancel bid");
    await buyer.tx("Return " + offer + " USDC", "cancel_bid");
  }
  async function withdraw(c) {
    await c.nav("Vault");
    await c.click("Withdraw all");
    await c.tx("Confirm withdrawal", "withdraw");
    assert.equal((await c.balance("withdrawn")).principalUsdc, 0);
    await c.snap("withdrawn");
  }

  const data = {};
  await fund();
  data.id = await createMarket();
  console.log("Market", data.id);
  data.first = await pick(seller, data.id, true, 6);
  console.log("Ticket", data.first);
  await list(1.25);
  await seller.balance("listed");
  await seller.click("Cancel listing");
  await seller.tx("Remove listing", "cancel_listing");
  await list(1.25);
  await seller.snap("listed");

  data.second = await pick(buyer, data.id, false, 7);
  await exchange(buyer);
  await selectRow(buyer, "#" + data.first + " ·");
  await buyer.click("Review purchase");
  await buyer.snap("purchase");
  await buyer.tx("Buy for 1.25 USDC", "buy_ticket");
  assert((await buyer.balance("purchase")).tickets.some((t) => t.id === data.first));
  assert(!(await seller.balance("sale")).tickets.some((t) => t.id === data.first));

  data.third = await pick(seller, data.id, true, 5, false);
  data.cancelled = await bid(data.id, 1.75);
  await buyer.balance("in-escrow");
  await refund(data.cancelled, 1.75);
  await buyer.balance("refunded");
  data.completed = await bid(data.id, 1.5);
  await seller.button("Cash out").waitFor();
  await seller.click("Cash out");
  await seller.snap("accept");
  await seller.tx("Accept 1.5 USDC", "accept_bid");
  assert((await buyer.balance("after-bid")).tickets.some((t) => t.id === data.third));
  assert.equal((await seller.balance("cashed-out")).assigned, 0);
  data.expiring = await bid(data.id, 0.5);
  await buyer.snap("escrow");
  await withdraw(seller);
  console.log(
    "Awaiting Reflector",
    data.id,
    new Date((await market(data.id)).expiryTs * 1000).toISOString(),
  );

  const written = await market(data.id);
  await buyer.nav("My picks");
  await buyer.snap("before-settlement");
  const ms = written.expiryTs * 1000 - Date.now();
  await buyerPage
    .locator("button.row")
    .filter({ hasText: /Won|Missed/ })
    .first()
    .waitFor({ timeout: Math.max(ms, 0) + 120_000 });
  const settled = await market(data.id);
  assert.equal(settled.status, "Resolved");
  await recordSettlement(settled);
  console.log("Settled", data.id, settled.outcome, "pot", settled.potUsdc);
  await buyer.snap("settled");
  await refund(data.expiring, 0.5);
  assert(!(await market(data.id)).bids.some((b) => b.bidId === data.expiring));
  await buyer.balance("expiry-refund");
  await buyer.nav("My picks");
  await buyer.click("Settled");
  let wins = 0;
  for (const t of (await buyer.pf()).tickets.filter((ticket) => ticket.marketId === data.id)) {
    await selectRow(buyer, t.powerUsdc + " USDC ·");
    const winning = t.side === settled.outcome;
    if (winning && wins === 0) await buyerPage.getByLabel("Add winnings to vault").uncheck();
    await buyer.snap("claim-" + t.id);
    const reward = await buyer.tx(
      winning ? (wins === 0 ? "Claim to wallet" : "Claim to vault") : "Acknowledge",
      "claim_ticket",
    );
    if (winning) wins++;
    if (!winning) assert.equal(reward, 0);
  }
  const claimed = await buyer.balance("after-claims");
  assert(claimed.tickets.length === 3 && claimed.tickets.every((t) => t.claimed));
  assert.equal(claimed.assigned, 0);
  assert.equal((await buyer.pf()).wins, settled.potUsdc > 0 ? wins : 0);
  await withdraw(buyer);
  const finalBuyer = await buyer.balance("final");
  const finalSeller = await seller.balance("final");
  assert.equal(finalSeller.walletUsdc, 252.75);
  assert.equal(finalBuyer.walletUsdc.toFixed(7), (247.25 + finalBuyer.won).toFixed(7));
  console.log(
    "Testnet exchange reconciled",
    finalBuyer.walletUsdc,
    finalSeller.walletUsdc,
    finalBuyer.won,
  );
  if (process.argv.includes("--unwind")) {
    data.round = await createMarket();
    console.log("Unwind test market", data.round);
    data.yes = await pick(seller, data.round, true, 8);
    data.no = await pick(seller, data.round, false, 9);
    data.hedge = await pick(buyer, data.round, false, 10);
    data.openBid = await bid(data.round, 0.75);
    await seller.nav("Vault");
    await seller.click("Withdraw all");
    await seller.snap("unwind");
    await seller.tx("Confirm withdrawal", "withdraw");
    const afterUnwind = await seller.balance("unwound");
    assert.equal(afterUnwind.principalUsdc, 0);
    assert.equal(afterUnwind.assigned, 0);
    assert.equal(afterUnwind.walletUsdc, 253.5);
    assert(afterUnwind.tickets.some((t) => t.id === data.no && !t.active));
    assert(!(await market(data.round)).bids.some((b) => b.bidId === data.openBid));
    assert((await buyer.balance("unwound")).tickets.some((t) => t.id === data.yes && t.active));
    console.log("Matched and unmatched picks reconciled");
    const prospect = await market(data.round);
    await buyer.nav("My picks");
    await buyer.click("All");
    await buyer.snap("unwind-positions");
    await buyerPage
      .locator("button.row")
      .filter({ hasText: /10 USDC · (Won|Missed)/ })
      .first()
      .waitFor({ timeout: Math.max(0, prospect.expiryTs * 1000 - Date.now()) + 120000 });
    const completed = await market(data.round);
    assert.equal(completed.status, "Resolved");
    await recordSettlement(completed);
    await buyer.click("Settled");
    const before = await buyer.balance("pre-compound");
    for (const t of (await buyer.pf()).tickets.filter((t) => t.marketId === data.round && t.active)) {
      await selectRow(buyer, t.powerUsdc + " USDC ·");
      if (completed.outcome === t.side) {
        await buyer.snap("claim-to-vault");
        const earnings = await buyer.tx("Claim to vault", "claim_ticket");
        assert.equal(earnings, Math.round(completed.potUsdc * 1e7));
      } else {
        assert.equal(await buyer.tx("Acknowledge", "claim_ticket"), 0);
      }
    }
    const after = await buyer.balance("compounded");
    assert.equal(after.principalUsdc.toFixed(7), (10 + completed.potUsdc).toFixed(7));
    assert.equal(after.walletUsdc, before.walletUsdc);
    await withdraw(buyer);
    const combined = (await seller.pf()).walletUsdc + (await buyer.pf()).walletUsdc;
    assert.equal(combined.toFixed(7), (500 + after.won).toFixed(7));
    console.log("All deposits returned. Combined USDC", combined.toFixed(7), "total rewards", after.won);
  }
  for (const participant of [seller, buyer]) {
    const position = await participant.balance("signed-out-balance");
    assert.equal(position.principalUsdc, 0);
    assert.equal(position.assigned, 0);
    assert(position.tickets.every((ticket) => ticket.claimed || !ticket.active));
    await participant.click("Account");
    await participant.snap("final-account");
    await participant.click("Sign out / switch account");
    await participant.button("Connect").waitFor();
    await participant.ready();
  }
} finally {
  await chrome.close();
  await safari.close();
}
