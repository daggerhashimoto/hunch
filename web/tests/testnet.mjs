// Public live checks by default. Passing --wallets creates two disposable
// Testnet wallets and draws a total of 500 test USDC from the project faucet.
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { checkNetwork, client } from "./live-browser.mjs";

const transact = process.argv.includes("--wallets");
const folder = await checkNetwork();
console.log("Recording Testnet checks in", folder);

async function walletRoundTrip(c, passkey) {
  await checkNetwork();
  await c.page.getByLabel("Display name").fill(passkey ? "Desktop QA" : "Mobile QA");
  await c.tx(passkey ? "Create passkey" : "Try as guest", passkey ? ["deploy", "fund"] : "fund");
  const initial = await c.balance("funded");
  assert.equal(initial.walletUsdc, 250);
  assert.equal(initial.principalUsdc, 0);
  const address = c.address;
  if (passkey) {
    await c.click("Account");
    await c.click("Sign out / switch account");
    await c.click("Connect");
    await c.click("Use existing passkey");
    await c.ready();
    await c.dismiss();
    assert.equal(c.address, address);
  }
  await c.click("Account");
  await c.button(new RegExp(address.slice(-6) + " · Copy")).waitFor();
  await c.nav("Vault");
  await c.click("Deposit");
  await c.page.getByLabel("Amount", { exact: true }).fill("5.1234567");
  await c.snap("review-deposit");
  await c.tx("Confirm deposit", "deposit");
  const deposited = await c.balance("deposit");
  assert.equal(deposited.walletUsdc, 244.8765433);
  assert.equal(deposited.principalUsdc, 5.1234567);
  // Resume with money in the vault, including the guest's server-side session.
  await c.page.reload();
  await c.click("Account");
  await c.button(new RegExp(address.slice(-6) + " · Copy")).waitFor();
  await c.nav("Vault");
  await c.page.getByRole("heading", { name: "5.1234567 USDC" }).waitFor();
  await c.snap("restored");
  await c.click("Withdraw all");
  await c.snap("review-withdrawal");
  await c.tx("Confirm withdrawal", "withdraw");
  const end = await c.balance("withdraw");
  assert.equal(end.principalUsdc, 0);
  assert.equal(end.walletUsdc, initial.walletUsdc);
  await c.snap("withdrawn");
  await c.click("Account");
  const loggedOut = !passkey && c.page.waitForResponse("**/api/guest/logout");
  await c.click("Sign out / switch account");
  if (loggedOut) assert.equal((await loggedOut).status(), 200);
  await c.button("Connect").waitFor();
  await c.page.reload();
  await c.button("Connect").waitFor();
  console.log(passkey ? "Passkey" : "Guest", "restored, withdrawn and signed out");
}

for (const mobile of [true, false]) {
  const browser = await (mobile ? webkit : chromium).launch();
  try {
    const page = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      hasTouch: mobile,
      isMobile: mobile,
    });
    const c = await client(page, mobile ? "mobile" : "desktop", {
      touch: mobile,
      passkey: !mobile && transact,
    });
    await c.button(/Market details/).waitFor();
    await c.snap("home");
    await c.click(/Market details/);
    await c.snap("details");
    await c.click("Close");
    await c.nav("Markets");
    await c.snap("markets");
    await c.click("Ticket exchange");
    await c.click("Standing bids");
    await c.snap("exchange");
    await c.nav("Markets");
    await c.click("Leaderboard");
    await c.snap("leaderboard");
    await c.click("Connect");
    await c.snap("join");
    await c.click("How it works");
    await c.click("Verify reserves");
    await c.snap("reserves");
    await c.click("Hunch Testnet home");
    await c.click("Connect");
    if (transact) await walletRoundTrip(c, !mobile);
    else assert.equal(c.transactions.length, 0);
    await c.ready();
    console.log(
      mobile ? "Mobile WebKit" : "Desktop Chromium",
      "OK",
      c.transactions.length,
      "transactions",
    );
  } finally {
    await browser.close();
  }
}
