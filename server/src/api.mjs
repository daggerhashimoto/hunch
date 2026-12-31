import { randomBytes, createHash } from "node:crypto";
import { Address, TransactionBuilder } from "@stellar/stellar-base";
import {
  CONTRACTS,
  DEPLOYED,
  FAUCET_USDC_STROOPS,
  NETWORK_PASSPHRASE,
  RELAYER_ADDRESS,
  USDC_SCALE,
  buildUnsignedFreighterTx,
  createFundedGuestAccount,
  deployPasskeySmartWallet,
  executeGuestAction,
  fetchUserPortfolio,
  preparePasskeyAction,
  sendFaucetUsdc,
  submitPasskeyAction,
  submitSignedXdr,
  simulateRead,
} from "./stellar.mjs";
import { createLedgerReader } from "./ledger.mjs";

const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers });
const fail = (message, status = 400) => json({ error: message }, status);
const digest = (input) => createHash("sha256").update(input).digest("hex");
const label = (name, fallback) =>
  typeof name === "string" && name.trim() ? name.trim().slice(0, 32) : fallback;
const shorten = (a) => a.slice(0, 6) + "..." + a.slice(-4);
const isAddress = (a) => typeof a === "string" && /^[GC][A-Z2-7]{55}$/.test(a);
const amount = Number(FAUCET_USDC_STROOPS) / USDC_SCALE;
const requestIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export function createApi({ store, afterWrite, hosted = false }) {
  const pending = new Set();
  const submitting = new Set();
  const cookieName = hosted ? "__Host-hunch-guest" : "hunch-guest";
  const cookie = (token, seconds) => ({
    "Set-Cookie":
      cookieName +
      "=" +
      token +
      "; Max-Age=" +
      seconds +
      "; Path=/; HttpOnly; SameSite=Strict" +
      (hosted ? "; Secure" : ""),
  });

  function record(result, address, action, params, requestId) {
    if (requestId) store.saveReceipt(requestId, result);
    const name = store.getPlayer(address)?.display_name || shorten(address);
    store.recordTx({
      txHash: result.txHash,
      userAddress: address,
      action,
      marketId:
        action === "create_price_market" ? Number(result.result) : Number(params.marketId) || null,
      summary: formatActionSummary(name, action, params),
    });
    afterWrite();
    return json(result);
  }

  async function issue(key, client, fn) {
    if (pending.has(key)) return fail("Wallet funding is already in progress.", 409);
    if (hosted && !store.consume("wallet:" + client, 8, 3_600_000)) {
      return fail("Wallet creation limit reached. Try again in an hour.", 429);
    }
    pending.add(key);
    try {
      const balance = await simulateRead(CONTRACTS.usdc, "balance", [
        new Address(RELAYER_ADDRESS).toScVal(),
      ]);
      if (BigInt(balance) < BigInt(pending.size) * FAUCET_USDC_STROOPS) {
        return fail("The Testnet faucet needs more USDC. Please try again later.", 503);
      }
      return await fn();
    } finally {
      pending.delete(key);
    }
  }

  async function route({ method, path, body = {}, headers }, requestId) {
    if (method === "GET" && path === "/api/health") {
      return json({
        ok: true,
        network: DEPLOYED.network,
        contracts: CONTRACTS,
        relayerAddress: RELAYER_ADDRESS,
      });
    }
    if (method === "GET" && path.startsWith("/api/user/")) {
      const address = path.slice("/api/user/".length);
      if (!isAddress(address)) return fail("Invalid wallet");
      const player = store.getPlayer(address);
      return json({
        ...(await fetchUserPortfolio(address, createLedgerReader())),
        faucetClaimed: store.hasFaucetClaim(address),
        displayName: player?.display_name || shorten(address),
        authType: player?.auth_type || "external",
      });
    }
    if (method !== "POST" || !body || typeof body !== "object") return fail("Unknown request", 404);
    const { address, action, params = {}, displayName, credentialId, publicKeyHex } = body;
    const token = (headers.get("Cookie") || "")
      .split(/; */)
      .find((c) => c.startsWith(cookieName + "="))
      ?.slice(cookieName.length + 1);
    const client = digest(headers.get("CF-Connecting-IP") || "local");
    if (hosted && !store.consume("api:" + client, 90, 60_000))
      return fail("Please wait a minute and retry.", 429);
    switch (path) {
      case "/api/passkey/register": {
        if (
          !/^04[0-9a-f]{128}$/i.test(publicKeyHex) ||
          typeof credentialId !== "string" ||
          !/^[A-Za-z0-9_-]{1,1400}$/.test(credentialId)
        )
          return fail("Invalid passkey details");
        const existing = store.getPlayerByCredential(credentialId);
        if (existing) {
          if (existing.public_key_hex !== publicKeyHex) return fail("Register a new passkey.", 409);
          return json({
            address: existing.address,
            displayName: existing.display_name,
            credentialId,
            reused: true,
          });
        }
        return issue(credentialId, client, async () => {
          const { contractAddress, deployTxHash, faucetTxHash, faucetUsdc } =
            await deployPasskeySmartWallet(publicKeyHex, credentialId);
          const name = label(displayName, "Player-" + contractAddress.slice(1, 5));
          store.upsertPlayer({
            address: contractAddress,
            displayName: name,
            authType: "passkey",
            credentialId,
            publicKeyHex,
          });
          store.recordFaucetClaim(contractAddress, FAUCET_USDC_STROOPS, faucetTxHash);
          store.recordTx({
            txHash: deployTxHash,
            action: "passkey_register",
            userAddress: contractAddress,
            summary: name + " created a passkey wallet with " + faucetUsdc + " test USDC",
          });
          afterWrite();
          return json({
            address: contractAddress,
            displayName: name,
            credentialId,
            deployTxHash,
            faucetTxHash,
            faucetUsdc,
          });
        });
      }
      case "/api/passkey/lookup": {
        if (typeof credentialId !== "string") return fail("Passkey required");
        const player = store.getPlayerByCredential(credentialId);
        if (!player) return fail("Passkey wallet not found", 404);
        return json({ address: player.address, displayName: player.display_name, credentialId });
      }
      case "/api/passkey/prepare": {
        if (!isAddress(address) || store.getPlayer(address)?.auth_type !== "passkey")
          return fail("Unknown passkey wallet", 403);
        const prepared = await preparePasskeyAction(address, action, params, { set: store.putPending });
        return prepared.requiresSignature
          ? json(prepared)
          : record(prepared, address, action, params, requestId);
      }
      case "/api/passkey/submit": {
        if (typeof body.challengeId !== "string") return fail("Missing challenge");
        const challenge = store.takePending(body.challengeId);
        if (!challenge?.passkeyAddress) return fail("This signature request expired. Tap again.");
        const result = await submitPasskeyAction(body.challengeId, body, { take: () => challenge });
        return record(result, challenge.passkeyAddress, challenge.action, challenge.params, requestId);
      }
      case "/api/guest/create":
        return issue("guest:" + client, client, async () => {
          const guest = await createFundedGuestAccount();
          const name = label(displayName, "Guest-" + guest.address.slice(1, 5));
          store.upsertPlayer({
            address: guest.address,
            displayName: name,
            authType: "guest",
            guestSecret: guest.secret,
          });
          store.recordFaucetClaim(guest.address, FAUCET_USDC_STROOPS, guest.faucetTxHash);
          store.recordTx({
            txHash: guest.faucetTxHash,
            action: "guest_onboarding",
            userAddress: guest.address,
            summary: name + " joined with " + guest.faucetUsdc + " test USDC",
          });
          const session = randomBytes(32).toString("hex");
          const ttl = 30 * 86_400;
          store.rememberSession(guest.address, digest(session), Date.now() + ttl * 1000);
          afterWrite();
          return json(
            {
              address: guest.address,
              displayName: name,
              authType: "guest",
              faucetTxHash: guest.faucetTxHash,
              faucetUsdc: guest.faucetUsdc,
            },
            200,
            cookie(session, ttl),
          );
        });
      case "/api/guest/logout":
        if (token) store.forgetSession(digest(token));
        return json({ ok: true }, 200, cookie("", 0));
      case "/api/guest/action": {
        if (!isAddress(address) || !token || !store.checkSession(address, digest(token))) {
          return fail("This guest session expired. Sign out and try a new guest wallet.", 403);
        }
        const player = store.getPlayer(address);
        if (player?.auth_type !== "guest" || !player.guest_secret)
          return fail("Guest wallet unavailable", 403);
        return record(
          await executeGuestAction(player.guest_secret, action, params),
          address,
          action,
          params,
          requestId,
        );
      }
      case "/api/freighter/prepare": {
        if (!isAddress(address) || !address.startsWith("G")) return fail("Invalid account");
        const prepared = await buildUnsignedFreighterTx(address, action, params);
        const hash = TransactionBuilder.fromXDR(prepared.xdr, NETWORK_PASSPHRASE).hash().toString("hex");
        store.putPending("tx:" + hash, { address, action, params });
        return json(prepared);
      }
      case "/api/freighter/submit": {
        const tx = TransactionBuilder.fromXDR(body.signedXdr, NETWORK_PASSPHRASE);
        const prepared = store.takePending("tx:" + tx.hash().toString("hex"));
        if (!prepared || tx.source !== prepared.address || tx.source !== address) {
          return fail("Transaction changed or expired. Request a new signature.");
        }
        const result = await submitSignedXdr(body.signedXdr);
        if (!store.getPlayer(address))
          store.upsertPlayer({ address, displayName: shorten(address), authType: "freighter" });
        return record(result, address, prepared.action, prepared.params, requestId);
      }
      case "/api/faucet": {
        if (!isAddress(address) || !address.startsWith("G") || address === RELAYER_ADDRESS)
          return fail("Invalid account");
        if (store.hasFaucetClaim(address))
          return json({ alreadyClaimed: true, message: "Already received test USDC" });
        return issue(address, client, async () => {
          const { txHash, explorerUrl } = await sendFaucetUsdc(address, FAUCET_USDC_STROOPS);
          if (requestId) store.saveReceipt(requestId, { txHash, explorerUrl, amountUsdc: amount });
          store.recordFaucetClaim(address, FAUCET_USDC_STROOPS, txHash);
          store.recordTx({
            txHash,
            action: "faucet",
            userAddress: address,
            summary: "Sent " + amount + " test USDC",
          });
          afterWrite();
          return json({ txHash, explorerUrl, amountUsdc: amount });
        });
      }
      default:
        return fail("Unknown request", 404);
    }
  }

  return async (request) => {
    try {
      if (request.method === "GET" && request.path.startsWith("/api/receipt/")) {
        const id = request.path.slice("/api/receipt/".length);
        if (!requestIdPattern.test(id)) return fail("Invalid receipt ID");
        const receipt = store.getReceipt(id);
        if (receipt) return json(receipt);
        return submitting.has(id) ? json({ pending: true }, 202) : fail("No receipt found", 404);
      }
      const id = request.method === "POST" && request.headers.get("X-Hunch-Request-Id");
      if (!id) return await route(request);
      if (!requestIdPattern.test(id)) return fail("Invalid request ID");
      if (submitting.has(id) || store.getReceipt(id)) return fail("Request already submitted", 409);
      submitting.add(id);
      try {
        return await route(request, id);
      } finally {
        submitting.delete(id);
      }
    } catch (error) {
      const detail = String(error.message || error)
        .split("\n")[0]
        .slice(0, 190);
      if (request.path === "/api/faucet" && detail.includes("Error(Contract, #13)")) {
        return json(
          { needsTrustline: true, error: "Select Trust USDC in Account, then claim again." },
          400,
        );
      }
      if (hosted) {
        const code = detail.match(/Error\(Contract, #\d+\)/)?.[0];
        console.warn(
          "Testnet request failed",
          request.path.split("/").slice(0, 4).join("/"),
          error.name,
          code || detail.replace(/\b[A-Za-z0-9_+/=-]{32,}/g, "[redacted]"),
        );
        if (code) return fail("Stellar Testnet rejected the action. " + code);
        if (detail.includes("Timed out waiting for transaction")) return fail(detail);
        return fail("Could not complete the Testnet request. Refresh your wallet and try again.");
      }
      return fail(detail);
    }
  };
}

function formatActionSummary(name, action, params) {
  switch (action) {
    case "deposit":
      return `${name} deposited ${params.amountUsdc} USDC into the vault`;
    case "withdraw":
      return `${name} withdrew ${params.amountUsdc} USDC`;
    case "place_pick":
      return `${name} picked ${params.side ? "Yes" : "No"} with ${params.powerUsdc} USDC on Market #${params.marketId}`;
    case "claim_ticket":
      return `${name} claimed the result of Ticket #${params.ticketId}`;
    case "list_ticket":
      return `${name} listed Ticket #${params.ticketId} for ${params.askUsdc} USDC`;
    case "cancel_listing":
      return `${name} removed the listing for Ticket #${params.ticketId}`;
    case "buy_ticket":
      return `${name} bought Ticket #${params.ticketId} P2P`;
    case "place_bid":
      return `${name} placed a ${params.offerUsdc} USDC bid on Market #${params.marketId}`;
    case "cancel_bid":
      return `${name} canceled bid #${params.bidId}`;
    case "accept_bid":
      return `${name} cashed out Ticket #${params.ticketId} instantly!`;
    case "create_price_market":
      return `${name} launched Reflector market: ${params.assetSymbol} ${params.isAbove ? ">=" : "<"} $${params.targetPriceUsd}`;
    case "resolve_price_market":
      return `${name} settled Market #${params.marketId} via Reflector`;
    default:
      return `${name} ran ${action}`;
  }
}
