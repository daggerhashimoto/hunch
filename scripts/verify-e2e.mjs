#!/usr/bin/env node
/**
 * Hunch Live Stellar Testnet End-to-End Verification Suite
 *
 * Tests EVERY core path against LIVE deployed Soroban contracts + Blend V2 + Reflector:
 *   1. Native WebAuthn secp256r1 Passkey Smart Wallet deploy + gasless deposit + pick + 1-click auto-unwind withdraw
 *   2. 1-Click Guest Mode onboarding + deposit into Blend V2 + pick + P2P listing & buy + permissionless Reflector market + auto-unwind withdraw
 *   3. Live Blend V2 solvency & compounding yield check
 */
import crypto from "node:crypto";

const BASE = process.env.SAFEBET_API || "http://127.0.0.1:4001";
const P256_N =
  0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const P256_HALF_N = P256_N >> 1n;

let guestCookie;
async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(guestCookie ? { Cookie: guestCookie } : {}), ...(opts.headers || {}) },
    ...opts,
  });
  if (path === "/api/guest/create") guestCookie = res.headers.get("set-cookie")?.split(";")[0];
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${path}: ${data.error || JSON.stringify(data)}`);
  }
  return data;
}

function bytesToBigInt(buf) {
  let n = 0n;
  for (const b of buf) n = (n << 8n) | BigInt(b);
  return n;
}

function bigIntToBuf32(val) {
  const out = Buffer.alloc(32);
  let v = val;
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

function derToLowS64(der) {
  if (der[0] !== 0x30) throw new Error("Invalid DER signature");
  let offset = 2;
  if (der[1] & 0x80) offset += der[1] & 0x7f;
  const rLen = der[offset + 1];
  const rBytes = der.subarray(offset + 2, offset + 2 + rLen);
  offset += 2 + rLen;
  const sLen = der[offset + 1];
  const sBytes = der.subarray(offset + 2, offset + 2 + sLen);

  const r = bytesToBigInt(rBytes);
  let s = bytesToBigInt(sBytes);
  if (s > P256_HALF_N) s = P256_N - s;
  return Buffer.concat([bigIntToBuf32(r), bigIntToBuf32(s)]);
}

function createSyntheticWebAuthnKey() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  const spki = publicKey.export({ type: "spki", format: "der" });
  const pubKey65 = spki.subarray(spki.length - 65);
  if (pubKey65.length !== 65 || pubKey65[0] !== 0x04) {
    throw new Error("Expected 65-byte uncompressed P-256 public key");
  }
  const credentialId = crypto.randomBytes(24).toString("base64url");
  return {
    privateKey,
    publicKeyHex: pubKey65.toString("hex"),
    credentialId,
  };
}

function signWebAuthnPayload(privateKey, payloadBase64Url) {
  const rpIdHash = crypto.createHash("sha256").update("127.0.0.1").digest();
  const flags = Buffer.from([0x05]); // UP=1, UV=1
  const signCount = Buffer.alloc(4);
  const authenticatorData = Buffer.concat([rpIdHash, flags, signCount]);

  const clientDataJson = Buffer.from(
    JSON.stringify({
      type: "webauthn.get",
      challenge: payloadBase64Url,
      origin: "http://127.0.0.1:4001",
      crossOrigin: false,
    }),
    "utf8"
  );

  const clientDataHash = crypto.createHash("sha256").update(clientDataJson).digest();
  const signedMsg = Buffer.concat([authenticatorData, clientDataHash]);
  const derSig = crypto.sign("sha256", signedMsg, privateKey);
  const lowS64 = derToLowS64(derSig);

  return {
    authenticatorDataBase64Url: authenticatorData.toString("base64url"),
    clientDataJsonBase64Url: clientDataJson.toString("base64url"),
    signatureHex: lowS64.toString("hex"),
  };
}

async function runPasskeyAction(pk, address, action, params) {
  const prep = await api("/api/passkey/prepare", {
    method: "POST",
    body: JSON.stringify({ address, action, params }),
  });
  if (!prep.requiresSignature) return prep;

  const sig = signWebAuthnPayload(pk.privateKey, prep.signaturePayloadBase64Url);
  return api("/api/passkey/submit", {
    method: "POST",
    body: JSON.stringify({
      challengeId: prep.challengeId,
      ...sig,
      userAddress: address,
      action,
      params,
    }),
  });
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function main() {
  const txs = [];
  const logTx = (label, txHash) => {
    txs.push({ label, txHash });
    console.log(`  ✓ ${label}`);
    console.log(`    https://stellar.expert/explorer/testnet/tx/${txHash}`);
  };

  console.log("=== 1. Live Blend V2 & Reflector State Check ===");
  const state0 = await api("/api/state");
  assert(state0.network === "testnet", "Expected Stellar Testnet");
  assert(state0.blend.supplyApyPct > 0, "Blend APY should be > 0");
  assert(state0.stats.blendUnderlyingUsdc >= state0.stats.totalPrincipalUsdc, "Vault must be 100% solvent in Blend V2");
  assert(state0.prices.BTC?.priceUsd > 0 && state0.prices.SOL?.priceUsd > 0, "Reflector prices missing");
  console.log(
    `  ✓ Blend V2 live: ${state0.blend.supplyApyPct}% APY, ${state0.blend.utilizationPct}% util, TVL $${state0.stats.blendUnderlyingUsdc.toFixed(4)} (yield $${state0.stats.accruedYieldUsdc.toFixed(6)})`
  );

  // Both picks must fit before cutoff. An existing bid could also auto-fill
  // the withdrawal and invalidate the exact wallet-balance check.
  const earliestCutoff = Math.floor(Date.now() / 1000) + 300;
  const openMarket = state0.markets.find(
    (m) => m.status === "Open" && m.cutoffTs > earliestCutoff && !m.bids.length
  );
  assert(openMarket, "Need an open market without bids and at least 5 minutes before cutoff");
  console.log(`  ✓ Selected open market #${openMarket.id}: "${openMarket.question}"`);

  console.log("\n=== 2. Real secp256r1 WebAuthn Passkey Smart Wallet (Gasless!) ===");
  const pk = createSyntheticWebAuthnKey();
  const reg = await api("/api/passkey/register", {
    method: "POST",
    body: JSON.stringify({
      publicKeyHex: pk.publicKeyHex,
      credentialId: pk.credentialId,
      displayName: "E2E-Passkey",
    }),
  });
  assert(reg.address.startsWith("C"), `Expected Soroban C... contract wallet, got ${reg.address}`);
  logTx(`Deployed Passkey Smart Wallet (${reg.address})`, reg.deployTxHash);
  logTx(`Auto-funded $250 real Blend Testnet USDC (no trustline!)`, reg.faucetTxHash);

  const pfPk0 = await api(`/api/user/${reg.address}`);
  assert(Math.abs(pfPk0.walletUsdc - 250) < 0.01, `Expected $250 USDC in Passkey wallet, got ${pfPk0.walletUsdc}`);

  const pkDep = await runPasskeyAction(pk, reg.address, "deposit", { amountUsdc: 60 });
  logTx(`Gasless Passkey deposit $60 -> Blend V2`, pkDep.txHash);

  const pkPick = await runPasskeyAction(pk, reg.address, "place_pick", {
    marketId: openMarket.id,
    side: true,
    powerUsdc: 60,
  });
  logTx(`Gasless Passkey YES pick (60 USDC) on Market #${openMarket.id}`, pkPick.txHash);

  const pfPk1 = await api(`/api/user/${reg.address}`);
  assert(Math.abs(pfPk1.principalUsdc - 60) < 0.01, "Expected $60 principal");
  assert(Math.abs(pfPk1.allocatedPowerUsdc - 60) < 0.01, "Expected 60 USDC allocated");

  const pkWithdraw = await runPasskeyAction(pk, reg.address, "withdraw", { amountUsdc: 60 });
  logTx(`Gasless Passkey 1-Click Auto-Unwind Withdraw ($60 -> 100% returned!)`, pkWithdraw.txHash);

  const pfPk2 = await api(`/api/user/${reg.address}`);
  assert(Math.abs(pfPk2.principalUsdc) < 0.01, `Expected $0 remaining principal, got ${pfPk2.principalUsdc}`);
  assert(Math.abs(pfPk2.walletUsdc - 250) < 0.01, `Expected full $250 back in wallet, got ${pfPk2.walletUsdc}`);
  console.log(`  ✓ Verified 0.00% principal loss on Passkey auto-unwind ($250.00 intact!)`);

  console.log("\n=== 3. 1-Click Guest Mode + P2P Cash-Out + Permissionless Reflector Market ===");
  const guest = await api("/api/guest/create", {
    method: "POST",
    body: JSON.stringify({ displayName: "E2E-Guest" }),
  });
  assert(guest.address.startsWith("G"), "Expected G... guest address");
  logTx(`Created 1-Click Guest (${guest.address}) + $250 USDC`, guest.faucetTxHash);

  const gDep = await api("/api/guest/action", {
    method: "POST",
    body: JSON.stringify({ address: guest.address, action: "deposit", params: { amountUsdc: 80 } }),
  });
  logTx(`Guest deposited $80 into Blend V2`, gDep.txHash);

  const gPick = await api("/api/guest/action", {
    method: "POST",
    body: JSON.stringify({
      address: guest.address,
      action: "place_pick",
      params: { marketId: openMarket.id, side: false, powerUsdc: 50 },
    }),
  });
  const guestTicketId = Number(gPick.result);
  logTx(`Guest placed NO pick (50 USDC, Ticket #${guestTicketId})`, gPick.txHash);

  // List Guest's ticket on P2P Cash-Out Market for $1.00 USDC, then have Passkey wallet buy it gaslessly!
  const gList = await api("/api/guest/action", {
    method: "POST",
    body: JSON.stringify({
      address: guest.address,
      action: "list_ticket",
      params: { ticketId: guestTicketId, askUsdc: 1.0 },
    }),
  });
  logTx(`Guest listed Ticket #${guestTicketId} for $1.00 P2P Cash-Out`, gList.txHash);

  const pkBuy = await runPasskeyAction(pk, reg.address, "buy_ticket", {
    ticketId: guestTicketId,
  });
  logTx(`Passkey wallet bought Ticket #${guestTicketId} P2P for $1.00 (gasless!)`, pkBuy.txHash);

  const pfGuestAfterSale = await api(`/api/user/${guest.address}`);
  assert(
    Math.abs(pfGuestAfterSale.allocatedPowerUsdc) < 0.01,
    `Expected 0 USDC allocated after P2P sale, got ${pfGuestAfterSale.allocatedPowerUsdc}`
  );
  assert(
    Math.abs(pfGuestAfterSale.walletUsdc - 171) < 0.01,
    `Expected Guest wallet = $171 ($250 - $80 + $1 P2P sale), got ${pfGuestAfterSale.walletUsdc}`
  );
  console.log(`  ✓ Verified P2P Cash-Out freed Guest's $50 principal immediately + paid $1.00 USDC!`);

  // Permissionless Reflector Market Creation
  const solPx = Number(state0.prices.SOL.priceUsd.toFixed(2));
  const gMarket = await api("/api/guest/action", {
    method: "POST",
    body: JSON.stringify({
      address: guest.address,
      action: "create_price_market",
      params: {
        question: `Will SOL stay above $${solPx} in the next 30 min?`,
        assetSymbol: "SOL",
        targetPriceUsd: solPx,
        isAbove: true,
        durationMinutes: 30,
      },
    }),
  });
  logTx(`Guest created permissionless Reflector SOL market (#${gMarket.result})`, gMarket.txHash);

  // Guest withdraws 100% principal
  const gWithdraw = await api("/api/guest/action", {
    method: "POST",
    body: JSON.stringify({
      address: guest.address,
      action: "withdraw",
      params: { amountUsdc: 80 },
    }),
  });
  logTx(`Guest withdrew full $80 principal back to wallet`, gWithdraw.txHash);

  const pfGuestFinal = await api(`/api/user/${guest.address}`);
  assert(
    Math.abs(pfGuestFinal.walletUsdc - 251) < 0.01,
    `Expected Guest final wallet = $251 ($250 start + $1 P2P cash-out), got ${pfGuestFinal.walletUsdc}`
  );
  console.log(`  ✓ Guest started with $250.00 -> ended with $${pfGuestFinal.walletUsdc.toFixed(2)} (+$1.00 profit, $0 lost!)`);

  console.log(`\n✅ ALL ${txs.length} LIVE STELLAR TESTNET TRANSACTIONS SUCCEEDED!`);
}

main().catch((err) => {
  console.error("\n❌ E2E FAILED:", err);
  process.exit(1);
});
