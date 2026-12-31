import {
  Address,
  Asset,
  Contract,
  Keypair,
  Operation,
  TransactionBuilder,
  hash,
  nativeToScVal,
  scValToNative,
  xdr,
} from "@stellar/stellar-base";
import * as rpc from "@stellar/stellar-sdk/no-axios/rpc";
import crypto from "node:crypto";
import { Buffer } from "node:buffer";
import { relayerSecret } from "#identity";
import deployment from "../../deployed-testnet.json" with { type: "json" };

export const DEPLOYED = deployment;
if (DEPLOYED.network !== "testnet" ||
    DEPLOYED.networkPassphrase !== "Test SDF Network ; September 2015" ||
    DEPLOYED.rpcUrl !== "https://soroban-testnet.stellar.org") {
  throw Error("This relayer only supports Stellar Testnet");
}

export const RPC_URL = DEPLOYED.rpcUrl;
export const NETWORK_PASSPHRASE = DEPLOYED.networkPassphrase;
export const CONTRACTS = DEPLOYED.contracts;
export const PASSKEY_WASM_HASH = DEPLOYED.passkeyWasmHash;

export const server = new rpc.Server(RPC_URL);
const NETWORK_ID = hash(Buffer.from(NETWORK_PASSPHRASE));

export const relayerKeypair = Keypair.fromSecret(relayerSecret());
export const RELAYER_ADDRESS = relayerKeypair.publicKey();

export const USDC_SCALE = 1e7; // 7 decimals
export const REFLECTOR_SCALE = 1e14; // 14 decimals
export const FAUCET_USDC_STROOPS = 250_0000000n; // $250 real Blend Testnet USDC

// Serialize relayer-signed transactions so Stellar account sequence numbers never race!
let relayerQueue = Promise.resolve();
function withRelayerLock(fn) {
  const run = relayerQueue.then(fn, fn);
  relayerQueue = run.then(
    () => {},
    () => {}
  );
  return run;
}

// ---------- Low-Level Read Simulation (with cached account + concurrency cap) ----------

let cachedSimAccount = null;
let cachedSimAccountAt = 0;

async function getSimAccount() {
  if (cachedSimAccount && Date.now() - cachedSimAccountAt < 60_000) {
    return cachedSimAccount;
  }
  cachedSimAccount = await server.getAccount(RELAYER_ADDRESS);
  cachedSimAccountAt = Date.now();
  return cachedSimAccount;
}

let activeSims = 0;
const simWaiters = [];
async function withSimLimit(fn) {
  while (activeSims >= 5) {
    await new Promise((r) => simWaiters.push(r));
  }
  activeSims++;
  try {
    return await fn();
  } finally {
    activeSims--;
    const next = simWaiters.shift();
    if (next) next();
  }
}

export async function simulateRead(contractId, method, args = []) {
  return withSimLimit(async () => {
    // Retry a transient RPC read once. Never retry a submitted transaction.
    let sim;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const source = await getSimAccount();
        const tx = new TransactionBuilder(source, {
          fee: "10000",
          networkPassphrase: NETWORK_PASSPHRASE,
        })
          .addOperation(new Contract(contractId).call(method, ...args))
          .setTimeout(30)
          .build();
        sim = await server.simulateTransaction(tx);
        break;
      } catch (err) {
        if (attempt) throw err;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Simulation error (${method}): ${sim.error}`);
    }
    if (!sim.result) {
      throw new Error(`No result from ${method}`);
    }
    return scValToNative(sim.result.retval);
  });
}

// Broadcast once. If the RPC stops responding after sending the envelope,
// use its deterministic Testnet transaction ID to check the ledger. Rebuilding
// the operation with a new sequence number could transfer funds twice.
async function sendAndConfirm(tx) {
  const txHash = tx.hash().toString("hex");
  const submission = await server.sendTransaction(tx).catch(() => null);
  if (submission && !["PENDING", "DUPLICATE"].includes(submission.status)) {
    throw new Error("Stellar Testnet did not accept this transaction: " + submission.status);
  }
  const start = Date.now();
  for (let attempt = 0; Date.now() - start < 45_000; attempt++) {
    const res = await server.getTransaction(txHash).catch(() => null);
    if (res?.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return {
        txHash,
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${txHash}`,
        result: res.returnValue ? sanitizeJson(scValToNative(res.returnValue)) : null,
      };
    }
    if (res?.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Error(`Transaction ${txHash} failed on Stellar Testnet`);
    }
    await new Promise((r) => setTimeout(r, attempt < 5 ? 1200 : 3000));
  }
  throw new Error(`Timed out waiting for transaction ${txHash}. Check your wallet before trying again.`);
}

function sanitizeJson(val) {
  if (typeof val === "bigint") {
    return val <= BigInt(Number.MAX_SAFE_INTEGER) && val >= BigInt(Number.MIN_SAFE_INTEGER)
      ? Number(val)
      : val.toString();
  }
  if (Array.isArray(val)) return val.map(sanitizeJson);
  if (val && typeof val === "object") {
    if (Buffer.isBuffer(val) || val instanceof Uint8Array) {
      return Buffer.from(val).toString("hex");
    }
    return Object.fromEntries(Object.entries(val).map(([k, v]) => [k, sanitizeJson(v)]));
  }
  return val;
}

export async function submitSignedOperation(signerKeypair, operation) {
  const execute = async () => {
    const source = await server.getAccount(signerKeypair.publicKey());
    const tx = new TransactionBuilder(source, {
      fee: "100000",
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(operation)
      .setTimeout(60)
      .build();

    const prepared = await server.prepareTransaction(tx);
    prepared.sign(signerKeypair);
    return sendAndConfirm(prepared);
  };

  if (signerKeypair.publicKey() === RELAYER_ADDRESS) {
    return withRelayerLock(execute);
  }
  return execute();
}

// ---------- Build Hunch Contract Operations ----------

export function buildActionOperation(action, params, userAddress) {
  const vault = new Contract(CONTRACTS.vault);
  const resolver = new Contract(CONTRACTS.resolver);
  const p2p = new Contract(CONTRACTS.p2p);
  const usdc = new Contract(CONTRACTS.usdc);

  switch (action) {
    case "trust_usdc":
      return usdc.call("trust", new Address(userAddress).toScVal());

    case "deposit": {
      const amount = BigInt(Math.round(Number(params.amountUsdc) * USDC_SCALE));
      return vault.call(
        "deposit",
        new Address(userAddress).toScVal(),
        nativeToScVal(amount, { type: "i128" })
      );
    }

    case "withdraw": {
      const amount = BigInt(Math.round(Number(params.amountUsdc) * USDC_SCALE));
      return vault.call(
        "withdraw",
        new Address(userAddress).toScVal(),
        nativeToScVal(amount, { type: "i128" })
      );
    }

    case "place_pick": {
      const power = BigInt(Math.round(Number(params.powerUsdc) * USDC_SCALE));
      return vault.call(
        "place_pick",
        new Address(userAddress).toScVal(),
        nativeToScVal(BigInt(params.marketId), { type: "u64" }),
        nativeToScVal(Boolean(params.side), { type: "bool" }),
        nativeToScVal(power, { type: "i128" })
      );
    }

    case "claim_ticket":
      return vault.call(
        "claim_ticket",
        new Address(userAddress).toScVal(),
        nativeToScVal(BigInt(params.ticketId), { type: "u64" }),
        nativeToScVal(Boolean(params.autoCompound), { type: "bool" })
      );

    case "list_ticket": {
      const ask = BigInt(Math.round(Number(params.askUsdc) * USDC_SCALE));
      return p2p.call(
        "list_ticket",
        new Address(userAddress).toScVal(),
        nativeToScVal(BigInt(params.ticketId), { type: "u64" }),
        nativeToScVal(ask, { type: "i128" })
      );
    }

    case "cancel_listing":
      return p2p.call(
        "cancel_listing",
        new Address(userAddress).toScVal(),
        nativeToScVal(BigInt(params.ticketId), { type: "u64" })
      );

    case "buy_ticket":
      return p2p.call(
        "buy_ticket",
        new Address(userAddress).toScVal(),
        nativeToScVal(BigInt(params.ticketId), { type: "u64" })
      );

    case "place_bid": {
      const offer = BigInt(Math.round(Number(params.offerUsdc) * USDC_SCALE));
      const minWeight = BigInt(params.minWeight ?? "100000000");
      return p2p.call(
        "place_bid",
        new Address(userAddress).toScVal(),
        nativeToScVal(BigInt(params.marketId), { type: "u64" }),
        nativeToScVal(Boolean(params.side), { type: "bool" }),
        nativeToScVal(minWeight, { type: "i128" }),
        nativeToScVal(offer, { type: "i128" })
      );
    }

    case "cancel_bid":
      return p2p.call(
        "cancel_bid",
        new Address(userAddress).toScVal(),
        nativeToScVal(BigInt(params.bidId), { type: "u64" })
      );
    case "accept_bid":
      return p2p.call(
        "accept_bid",
        new Address(userAddress).toScVal(),
        nativeToScVal(BigInt(params.ticketId), { type: "u64" }),
        nativeToScVal(BigInt(params.bidId), { type: "u64" })
      );

    case "create_price_market": {
      const targetScaled = BigInt(Math.round(Number(params.targetPriceUsd) * REFLECTOR_SCALE));
      const now = Math.floor(Date.now() / 1000);
      const durationSec = Math.max(300, Math.round(Number(params.durationMinutes) * 60));
      const cutoffOffset = Math.max(60, Math.floor(durationSec * 0.75));
      const cutoffTs = BigInt(now + cutoffOffset);
      const expiryTs = BigInt(now + durationSec);
      return resolver.call(
        "create_price_market",
        new Address(userAddress).toScVal(),
        nativeToScVal(String(params.question), { type: "string" }),
        nativeToScVal(String(params.assetSymbol).toUpperCase(), { type: "symbol" }),
        nativeToScVal(targetScaled, { type: "i128" }),
        nativeToScVal(Boolean(params.isAbove), { type: "bool" }),
        nativeToScVal(cutoffTs, { type: "u64" }),
        nativeToScVal(expiryTs, { type: "u64" })
      );
    }

    case "resolve_price_market":
      return resolver.call(
        "resolve_price_market",
        nativeToScVal(BigInt(params.marketId), { type: "u64" })
      );

    case "propose_outcome":
      return resolver.call(
        "propose_outcome",
        new Address(userAddress).toScVal(),
        nativeToScVal(BigInt(params.marketId), { type: "u64" }),
        nativeToScVal(Boolean(params.outcome), { type: "bool" })
      );

    case "dispute_outcome":
      return resolver.call(
        "dispute_outcome",
        new Address(userAddress).toScVal(),
        nativeToScVal(BigInt(params.marketId), { type: "u64" })
      );

    case "finalize_event_market":
      return resolver.call(
        "finalize_event_market",
        nativeToScVal(BigInt(params.marketId), { type: "u64" })
      );

    default:
      throw new Error(`Unsupported action: ${action}`);
  }
}

// ---------- Native secp256r1 Passkey Smart Wallet Deployment & Gasless Relay ----------

export async function deployPasskeySmartWallet(publicKeyHex, credentialIdBase64Url) {
  const pubKeyBuf = Buffer.from(publicKeyHex, "hex");
  if (pubKeyBuf.length !== 65 || pubKeyBuf[0] !== 0x04) {
    throw new Error("Expected 65-byte uncompressed secp256r1 public key (0x04 || X || Y)");
  }
  const credBuf = Buffer.from(credentialIdBase64Url, "base64url");
  const salt = hash(credBuf); // Deterministic 32-byte salt from credential ID
  const wasmHash = Buffer.from(PASSKEY_WASM_HASH, "hex");

  const deployOp = Operation.createCustomContract({
    address: new Address(RELAYER_ADDRESS),
    wasmHash,
    salt,
    constructorArgs: [
      xdr.ScVal.scvBytes(pubKeyBuf),
      xdr.ScVal.scvBytes(credBuf),
    ],
  });

  const deployRes = await submitSignedOperation(relayerKeypair, deployOp);
  const contractAddress =
    typeof deployRes.result === "string"
      ? deployRes.result
      : Address.fromScVal(deployRes.result).toString();

  // Auto-fund $250 real Blend Testnet USDC straight to the Passkey C... smart wallet!
  // Contract addresses on Soroban SAC require NO trustline!
  const faucetRes = await sendFaucetUsdc(contractAddress, FAUCET_USDC_STROOPS);

  return {
    contractAddress,
    deployTxHash: deployRes.txHash,
    faucetTxHash: faucetRes.txHash,
    faucetUsdc: Number(FAUCET_USDC_STROOPS) / USDC_SCALE,
  };
}

// A durable challenge store can be supplied by the public relay.
const memoryChallenges = new Map();
const localChallenges = {
  set(key, pending) {
    for (const [id, p] of memoryChallenges) {
      if (p.createdAt < Date.now() - 300_000) memoryChallenges.delete(id);
    }
    memoryChallenges.set(key, pending);
  },
  take(key) {
    const pending = memoryChallenges.get(key);
    memoryChallenges.delete(key);
    return pending;
  },
};

export async function preparePasskeyAction(passkeyAddress, action, params, challenges = localChallenges) {
  const op = buildActionOperation(action, params, passkeyAddress);
  const source = await server.getAccount(RELAYER_ADDRESS);
  const tx = new TransactionBuilder(source, {
    fee: "200000",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(op)
    .setTimeout(120)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`Action simulation failed: ${sim.error}`);
  }

  const latestLedger = sim.latestLedger;
  const expirationLedger = latestLedger + 120;
  const rawAuths = sim.result?.auth || [];

  // Find the auth entry targeting the user's Passkey smart wallet C... address
  let targetIdx = -1;
  for (let i = 0; i < rawAuths.length; i++) {
    const cred = rawAuths[i].credentials();
    if (
      cred.switch().name === "sorobanCredentialsAddress" &&
      Address.fromScAddress(cred.address().address()).toString() === passkeyAddress
    ) {
      targetIdx = i;
      break;
    }
  }

  if (targetIdx === -1) {
    if (!["resolve_price_market", "finalize_event_market"].includes(action)) {
      throw Error("Wallet authorization was not requested");
    }
    // Permissionless action (e.g. resolve_price_market) — relayer can submit directly!
    const directRes = await submitSignedOperation(relayerKeypair, op);
    return {
      requiresSignature: false,
      ...directRes,
    };
  }

  const authEntry = xdr.SorobanAuthorizationEntry.fromXDR(rawAuths[targetIdx].toXDR());
  const addrCred = authEntry.credentials().address();
  addrCred.signatureExpirationLedger(expirationLedger);

  const preimage = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
    new xdr.HashIdPreimageSorobanAuthorization({
      networkId: NETWORK_ID,
      nonce: addrCred.nonce(),
      signatureExpirationLedger: expirationLedger,
      invocation: authEntry.rootInvocation(),
    })
  );
  // The browser build of stellar-base returns a Buffer polyfill without base64url.
  const signaturePayload = Buffer.from(hash(preimage.toXDR()));

  const challengeId = crypto.randomUUID();
  challenges.set(challengeId, {
    createdAt: Date.now(),
    passkeyAddress,
    action,
    params,
    opXdr: op.toXDR("base64"),
    rawAuthsXdr: rawAuths.map((a) => a.toXDR("base64")),
    targetIdx,
    expirationLedger,
  });

  return {
    requiresSignature: true,
    challengeId,
    signaturePayloadBase64Url: signaturePayload.toString("base64url"),
    signaturePayloadHex: signaturePayload.toString("hex"),
  };
}

export async function submitPasskeyAction(
  challengeId,
  { authenticatorDataBase64Url, clientDataJsonBase64Url, signatureHex },
  challenges = localChallenges,
) {
  const pending = challenges.take(challengeId);
  if (!pending || pending.createdAt < Date.now() - 300_000) {
    throw new Error("Passkey challenge expired or unknown — please tap again.");
  }

  const authDataBuf = Buffer.from(authenticatorDataBase64Url, "base64url");
  const clientDataBuf = Buffer.from(clientDataJsonBase64Url, "base64url");
  const sigBuf = Buffer.from(signatureHex, "hex");
  if (sigBuf.length !== 64) {
    throw new Error("Expected 64-byte normalized low-S secp256r1 signature");
  }

  // Construct exact WebAuthnSignature ScVal map (alphabetical keys for Soroban struct!)
  const sigScVal = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("authenticator_data"),
      val: xdr.ScVal.scvBytes(authDataBuf),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("client_data_json"),
      val: xdr.ScVal.scvBytes(clientDataBuf),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("signature"),
      val: xdr.ScVal.scvBytes(sigBuf),
    }),
  ]);

  const signedAuths = pending.rawAuthsXdr.map((b64, i) => {
    const entry = xdr.SorobanAuthorizationEntry.fromXDR(b64, "base64");
    if (i === pending.targetIdx) {
      entry.credentials().address().signatureExpirationLedger(pending.expirationLedger);
      entry.credentials().address().signature(sigScVal);
    }
    return entry;
  });

  // Re-build InvokeHostFunction op with the signed SorobanAuthorizationEntry attached
  const hostFn = xdr.Operation.fromXDR(pending.opXdr, "base64").body().invokeHostFunctionOp().hostFunction();
  const signedOp = Operation.invokeHostFunction({
    func: hostFn,
    auth: signedAuths,
  });

  // Gasless relay: relayer pays the Soroban fee & submits!
  return submitSignedOperation(relayerKeypair, signedOp);
}

// ---------- Instant 1-Click Guest Account & Freighter Faucet ----------

export async function sendFaucetUsdc(recipientAddress, amountStroops = FAUCET_USDC_STROOPS) {
  const usdc = new Contract(CONTRACTS.usdc);
  const op = usdc.call(
    "transfer",
    new Address(RELAYER_ADDRESS).toScVal(),
    new Address(recipientAddress).toScVal(),
    nativeToScVal(amountStroops, { type: "i128" })
  );
  return submitSignedOperation(relayerKeypair, op);
}

export async function createFundedGuestAccount() {
  // Create the account, establish its trustline and pay test USDC in the
  // same ledger. A failed operation rolls back all three. There is no
  // per-visitor Friendbot request or race between two RPC replicas.
  const guest = Keypair.random();
  const address = guest.publicKey();
  const [code, issuer] = (await simulateRead(CONTRACTS.usdc, "name")).split(":");
  const asset = new Asset(code, issuer);
  if (code !== "USDC" || asset.contractId(NETWORK_PASSPHRASE) !== CONTRACTS.usdc) {
    throw Error("Unexpected Testnet asset");
  }
  const faucetUsdc = Number(FAUCET_USDC_STROOPS) / USDC_SCALE;
  return withRelayerLock(async () => {
    const source = await server.getAccount(RELAYER_ADDRESS);
    const tx = new TransactionBuilder(source, { fee: "1000", networkPassphrase: NETWORK_PASSPHRASE })
      .addOperation(Operation.createAccount({ destination: address, startingBalance: "5" }))
      .addOperation(Operation.changeTrust({ source: address, asset }))
      .addOperation(Operation.payment({ destination: address, asset, amount: String(faucetUsdc) }))
      .setTimeout(60)
      .build();
    tx.sign(relayerKeypair, guest);
    const { txHash } = await sendAndConfirm(tx);
    return { address, secret: guest.secret(), faucetTxHash: txHash, faucetUsdc };
  });
}

export async function executeGuestAction(guestSecret, action, params) {
  const kp = Keypair.fromSecret(guestSecret);
  const op = buildActionOperation(action, params, kp.publicKey());
  return submitSignedOperation(kp, op);
}

export async function buildUnsignedFreighterTx(userAddress, action, params) {
  const op = buildActionOperation(action, params, userAddress);
  const source = await server.getAccount(userAddress);
  const tx = new TransactionBuilder(source, {
    fee: "100000",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(op)
    .setTimeout(120)
    .build();
  const prepared = await server.prepareTransaction(tx);
  return { xdr: prepared.toXDR() };
}

export async function submitSignedXdr(signedXdr) {
  const tx = TransactionBuilder.fromXDR(signedXdr, NETWORK_PASSPHRASE);
  return sendAndConfirm(tx);
}

// ---------- Onchain State Queries (Blend V2 APY, Reflector, Markets, Portfolio) ----------

export async function fetchBlendReserveTelemetry() {
  const reserve = await simulateRead(CONTRACTS.blendPool, "get_reserve", [
    new Address(CONTRACTS.usdc).toScVal(),
  ]);
  const bSupply = Number(reserve.data.b_supply);
  const dSupply = Number(reserve.data.d_supply);
  const bRate = Number(reserve.data.b_rate) / 1e12;
  const dRate = Number(reserve.data.d_rate) / 1e12;
  const totalSupplied = bSupply * bRate;
  const totalBorrowed = dSupply * dRate;
  const utilization = totalSupplied > 0 ? Math.min(1, totalBorrowed / totalSupplied) : 0;

  // Blend V2 piecewise interest rate curve approximation (7-decimal rates)
  const cfg = reserve.config;
  const targetUtil = Number(cfg.util) / 1e7;
  const rBase = Number(cfg.r_base) / 1e7;
  const rOne = Number(cfg.r_one) / 1e7;
  const rTwo = Number(cfg.r_two) / 1e7;
  const rThree = Number(cfg.r_three) / 1e7;
  const irMod = Number(reserve.data.ir_mod) / 1e7;

  let borrowRate = rBase;
  if (utilization <= targetUtil) {
    borrowRate = (utilization / Math.max(0.01, targetUtil)) * rOne * irMod + rBase;
  } else if (utilization <= 0.95) {
    const excess = (utilization - targetUtil) / Math.max(0.01, 0.95 - targetUtil);
    borrowRate = (excess * rTwo + rOne) * irMod + rBase;
  } else {
    const extreme = (utilization - 0.95) / 0.05;
    borrowRate = extreme * rThree + (rTwo + rOne) * irMod + rBase;
  }
  const backstopTake = 0.1;
  const supplyApy = Math.max(0.01, borrowRate * utilization * (1 - backstopTake));

  return {
    bRate,
    dRate,
    utilizationPct: Number((utilization * 100).toFixed(2)),
    supplyApyPct: Number((supplyApy * 100).toFixed(2)),
    poolSuppliedUsdc: Number((totalSupplied / USDC_SCALE).toFixed(2)),
    poolBorrowedUsdc: Number((totalBorrowed / USDC_SCALE).toFixed(2)),
    lastTime: Number(reserve.data.last_time),
  };
}

export const REFLECTOR_SYMBOLS = ["BTC", "ETH", "XLM", "SOL", "EURC", "XRP", "LINK", "AVAX"];

export async function fetchReflectorPrices() {
  const entries = await Promise.all(
    REFLECTOR_SYMBOLS.map(async (sym) => {
      try {
        const assetScVal = xdr.ScVal.scvVec([
          xdr.ScVal.scvSymbol("Other"),
          xdr.ScVal.scvSymbol(sym),
        ]);
        const data = await simulateRead(CONTRACTS.reflector, "lastprice", [assetScVal]);
        if (!data) return [sym, null];
        return [
          sym,
          {
            symbol: sym,
            priceUsd: Number(data.price) / REFLECTOR_SCALE,
            rawPrice: String(data.price),
            timestamp: Number(data.timestamp),
          },
        ];
      } catch {
        return [sym, null];
      }
    })
  );
  return Object.fromEntries(entries.filter(([, v]) => v !== null));
}

export async function fetchVaultStats() {
  const s = await simulateRead(CONTRACTS.vault, "get_stats", []);
  return {
    totalPrincipalUsdc: Number(s.total_principal) / USDC_SCALE,
    dustBufferUsdc: Number(s.dust_buffer) / USDC_SCALE,
    blendUnderlyingUsdc: Number(s.blend_underlying) / USDC_SCALE,
    accruedYieldUsdc: Number(s.accrued_yield) / USDC_SCALE,
    unclaimedPotsUsdc: Number(s.unclaimed_pots) / USDC_SCALE,
    marketCount: Number(s.market_count),
    ticketCount: Number(s.ticket_count),
  };
}

export async function fetchAllMarkets(marketCount, read = simulateRead, settled = new Map()) {
  const ids = Array.from({ length: marketCount }, (_, i) => i + 1);
  const markets = await Promise.all(
    ids.map(async (id) => {
      if (settled.has(id)) return settled.get(id);
      const m = await read(CONTRACTS.vault, "get_market", [
        nativeToScVal(BigInt(id), { type: "u64" }),
      ]);
      // A failed order-book read must not look like a filled or refunded order.
      const [listings, yesBids, noBids] = await Promise.all([
        read(CONTRACTS.p2p, "get_market_listings", [
          nativeToScVal(BigInt(id), { type: "u64" }),
        ]),
        read(CONTRACTS.p2p, "get_market_bids", [
          nativeToScVal(BigInt(id), { type: "u64" }),
          nativeToScVal(true, { type: "bool" }),
        ]),
        read(CONTRACTS.p2p, "get_market_bids", [
          nativeToScVal(BigInt(id), { type: "u64" }),
          nativeToScVal(false, { type: "bool" }),
        ]),
      ]);
      if (![listings, yesBids, noBids].every(Array.isArray)) {
        throw new Error("Incomplete market orders");
      }

      let eventSpec = null;
      if (m.category !== "PRICE") {
        eventSpec = await read(CONTRACTS.resolver, "get_event_spec", [
          nativeToScVal(BigInt(id), { type: "u64" }),
        ]).catch(() => null);
      }

      const yesPower = Number(m.yes_power) / USDC_SCALE;
      const noPower = Number(m.no_power) / USDC_SCALE;
      const totalPower = yesPower + noPower;
      const yesPct = totalPower > 0 ? Number(((yesPower / totalPower) * 100).toFixed(1)) : 50;

      return {
        id: Number(m.id),
        question: m.question,
        category: m.category,
        assetSymbol: m.asset_symbol || null,
        targetPriceUsd: m.target_price ? Number(m.target_price) / REFLECTOR_SCALE : null,
        isAbove: Boolean(m.is_above),
        cutoffTs: Number(m.cutoff_ts),
        expiryTs: Number(m.expiry_ts),
        status: Array.isArray(m.status) ? m.status[0] : String(m.status),
        outcome: m.outcome === null || m.outcome === undefined ? null : Boolean(m.outcome),
        yesPowerUsdc: yesPower,
        noPowerUsdc: noPower,
        yesWeight: String(m.yes_weight),
        noWeight: String(m.no_weight),
        yesPct,
        noPct: Number((100 - yesPct).toFixed(1)),
        potUsdc: Number(m.pot_usdc) / USDC_SCALE,
        totalTickets: Number(m.total_tickets),
        createdTs: Number(m.created_ts),
        eventSpec: eventSpec
          ? {
              state: Array.isArray(eventSpec.state)
                ? eventSpec.state[0]
                : String(eventSpec.state),
              bondUsdc: Number(eventSpec.bond_amount) / USDC_SCALE,
              disputeWindow: Number(eventSpec.dispute_window),
              proposer: eventSpec.proposer || null,
              proposedOutcome:
                eventSpec.proposed_outcome === null || eventSpec.proposed_outcome === undefined
                  ? null
                  : Boolean(eventSpec.proposed_outcome),
              proposedTs: Number(eventSpec.proposed_ts),
            }
          : null,
        listings: (listings || []).map((l) => ({
          ticketId: Number(l.ticket_id),
          marketId: Number(l.market_id),
          seller: l.seller,
          side: Boolean(l.side),
          powerUsdc: Number(l.power) / USDC_SCALE,
          weight: String(l.weight),
          askUsdc: Number(l.ask_usdc) / USDC_SCALE,
        })),
        bids: [...(yesBids || []), ...(noBids || [])].map((b) => ({
          bidId: Number(b.bid_id),
          marketId: Number(b.market_id),
          buyer: b.buyer,
          side: Boolean(b.side),
          minWeight: String(b.min_weight),
          offerUsdc: Number(b.offer_usdc) / USDC_SCALE,
        })),
      };
    })
  );
  return markets;
}

export async function fetchUserSummary(address, read = simulateRead) {
  const uv = await read(CONTRACTS.vault, "get_user_vault", [new Address(address).toScVal()]);
  const principalUsdc = Number(uv.principal) / USDC_SCALE;
  const allocatedPowerUsdc = Number(uv.allocated_power) / USDC_SCALE;
  return {
    address,
    principalUsdc,
    allocatedPowerUsdc,
    availablePowerUsdc: Math.max(0, principalUsdc - allocatedPowerUsdc),
    totalYieldWonUsdc: Number(uv.total_yield_won) / USDC_SCALE,
    wins: Number(uv.wins),
    streak: Number(uv.streak),
  };
}

async function fetchWallet(address) {
  try {
    const balance = await simulateRead(CONTRACTS.usdc, "balance", [new Address(address).toScVal()]);
    if (balance == null) throw new Error("USDC balance unavailable");
    return { walletUsdc: Number(balance) / USDC_SCALE, needsTrustline: false };
  } catch (error) {
    // The asset contract reports #13 on a classic wallet without a trustline.
    // That wallet can still create one. A network failure is never a zero balance.
    if (address.startsWith("G") && error.message.includes("Error(Contract, #13)")) {
      return { walletUsdc: 0, needsTrustline: true };
    }
    throw error;
  }
}

export async function fetchUserPortfolio(address, read = simulateRead) {
  const [summary, wallet, ticketIds] = await Promise.all([
    fetchUserSummary(address, read),
    fetchWallet(address),
    read(CONTRACTS.vault, "get_user_tickets", [new Address(address).toScVal()]),
  ]);
  if (!Array.isArray(ticketIds)) throw new Error("Incomplete wallet data");

  const tickets = await Promise.all(
    ticketIds.map(async (tid) => {
      const [t, listing] = await Promise.all([
        read(CONTRACTS.vault, "get_ticket", [
          nativeToScVal(BigInt(tid), { type: "u64" }),
        ]),
        read(CONTRACTS.p2p, "get_listing", [
          nativeToScVal(BigInt(tid), { type: "u64" }),
        ]),
      ]);
      return {
        id: Number(t.id),
        marketId: Number(t.market_id),
        owner: t.owner,
        staker: t.staker || null,
        side: Boolean(t.side),
        powerUsdc: Number(t.power) / USDC_SCALE,
        weight: String(t.weight),
        active: Boolean(t.active),
        claimed: Boolean(t.claimed),
        createdTs: Number(t.created_ts),
        listedAskUsdc: listing && listing.active ? Number(listing.ask_usdc) / USDC_SCALE : null,
      };
    })
  );

  return {
    ...summary,
    ...wallet,
    tickets,
  };
}
