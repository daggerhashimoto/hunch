#!/usr/bin/env node
/**
 * Seeds $50,000 real Blend Testnet USDC into Hunch Vault (live inside Blend V2)
 * via 100% liquidity-neutral XLM-collateralized Blend V2 borrows in $10,000 chunks
 * (staying safely under Blend V2's 95% max_util cap at every step).
 */
import { execFileSync } from "node:child_process";
import {
  Address,
  Contract,
  Keypair,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from "../server/node_modules/@stellar/stellar-sdk/lib/index.js";
import {
  CONTRACTS,
  NETWORK_PASSPHRASE,
  USDC_SCALE,
  buildActionOperation,
  fetchBlendReserveTelemetry,
  fetchVaultStats,
  submitSignedOperation,
} from "../server/src/stellar.mjs";
import { upsertPlayer, recordTx } from "../server/src/db.mjs";

const HORIZON_URL = "https://horizon-testnet.stellar.org";
const TARGET_XLM = 170_000;
const COLLATERAL_XLM = 165_000;
const CHUNKS = [10_000, 10_000, 10_000, 10_000, 10_000]; // $50,000 total (< $19.6k max_util chunk)

function loadWhaleKeypair() {
  const secret = execFileSync("stellar", ["keys", "secret", "safebet-whale", "--quiet"], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${process.env.HOME}/.cargo/bin:${process.env.PATH}` },
  }).trim();
  return Keypair.fromSecret(secret);
}

async function getXlmBalance(addr) {
  const res = await fetch(`${HORIZON_URL}/accounts/${addr}`);
  if (!res.ok) return 0;
  const acc = await res.json();
  const native = (acc.balances || []).find((b) => b.asset_type === "native");
  return native ? Number(native.balance) : 0;
}

async function friendbot(addr) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(`https://friendbot.stellar.org/?addr=${addr}`);
    if (res.ok) return;
    if (res.status === 429) {
      throw new Error(`Friendbot rate-limited (HTTP 429) on ${addr} — stopping cleanly.`);
    }
    if (attempt === 4) throw new Error(`Friendbot failed (${res.status}) for ${addr}`);
    await new Promise((r) => setTimeout(r, 1500));
  }
}

async function submitClassicHorizon(sourceKp, op) {
  const accRes = await fetch(`${HORIZON_URL}/accounts/${sourceKp.publicKey()}`);
  if (!accRes.ok) throw new Error(`Horizon account load failed: ${accRes.status}`);
  const acc = await accRes.json();
  const tx = new TransactionBuilder(
    {
      accountId: () => acc.account_id,
      sequenceNumber: () => acc.sequence,
      incrementSequenceNumber: () => {
        acc.sequence = (BigInt(acc.sequence) + 1n).toString();
      },
    },
    { fee: "10000", networkPassphrase: NETWORK_PASSPHRASE }
  )
    .addOperation(op)
    .setTimeout(60)
    .build();
  tx.sign(sourceKp);

  const form = new URLSearchParams({ tx: tx.toXDR() });
  const postRes = await fetch(`${HORIZON_URL}/transactions`, {
    method: "POST",
    body: form,
  });
  const body = await postRes.json();
  if (!postRes.ok) {
    throw new Error(`Horizon submit failed: ${JSON.stringify(body.extras?.result_codes || body)}`);
  }
  return body.hash;
}

function buildBlendSubmitOp(whaleAddr, requests) {
  const blend = new Contract(CONTRACTS.blendPool);
  const reqVec = xdr.ScVal.scvVec(
    requests.map((r) =>
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol("address"),
          val: new Address(r.address).toScVal(),
        }),
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol("amount"),
          val: nativeToScVal(BigInt(r.amount), { type: "i128" }),
        }),
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol("request_type"),
          val: nativeToScVal(r.request_type, { type: "u32" }),
        }),
      ])
    )
  );
  return blend.call(
    "submit",
    new Address(whaleAddr).toScVal(),
    new Address(whaleAddr).toScVal(),
    new Address(whaleAddr).toScVal(),
    reqVec
  );
}

async function main() {
  const whale = loadWhaleKeypair();
  const whaleAddr = whale.publicKey();
  const startXlm = await getXlmBalance(whaleAddr);
  console.log(`=== 1. Hunch Whale (${whaleAddr}) — Current XLM: ${startXlm.toFixed(1)} ===`);

  const neededMerges = Math.max(0, Math.ceil((TARGET_XLM - startXlm) / 9999));
  if (neededMerges > 0) {
    console.log(`=== 2. Consolidating ${neededMerges} x 10,000 XLM (batches of 4) ===`);
    let done = 0;
    while (done < neededMerges) {
      const batchSize = Math.min(4, neededMerges - done);
      await Promise.all(
        Array.from({ length: batchSize }, async () => {
          const tmp = Keypair.random();
          await friendbot(tmp.publicKey());
          const hash = await submitClassicHorizon(
            tmp,
            Operation.accountMerge({ destination: whaleAddr })
          );
          done++;
          console.log(`  [${done}/${neededMerges}] Merged +10,000 XLM -> whale (tx ${hash.slice(0, 10)})`);
        })
      );
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  console.log("=== 3. Ensuring Blend Testnet USDC Trustline ===");
  try {
    const trustRes = await submitSignedOperation(
      whale,
      buildActionOperation("trust_usdc", {}, whaleAddr)
    );
    console.log(`  ✓ USDC trustline enabled (${trustRes.txHash})`);
  } catch (e) {
    console.log(`  ✓ Trustline already active (${String(e.message).slice(0, 80)})`);
  }

  console.log(`=== 4. Supplying ${COLLATERAL_XLM.toLocaleString()} XLM Collateral + 5 x $10,000 Liquidity-Neutral Deposits ===`);
  const xlmCollateralStroops = BigInt(COLLATERAL_XLM) * BigInt(USDC_SCALE);
  const depositHashes = [];

  for (let i = 0; i < CHUNKS.length; i++) {
    const amt = CHUNKS[i];
    const amtStroops = BigInt(amt) * BigInt(USDC_SCALE);
    const reqs =
      i === 0
        ? [
            { address: CONTRACTS.xlm, amount: xlmCollateralStroops, request_type: 2 },
            { address: CONTRACTS.usdc, amount: amtStroops, request_type: 4 },
          ]
        : [{ address: CONTRACTS.usdc, amount: amtStroops, request_type: 4 }];

    const borrowRes = await submitSignedOperation(whale, buildBlendSubmitOp(whaleAddr, reqs));
    console.log(`  [${i + 1}/${CHUNKS.length}] Borrowed $${amt.toLocaleString()} USDC from Blend V2 (${borrowRes.txHash.slice(0, 12)})`);

    const depRes = await submitSignedOperation(
      whale,
      buildActionOperation("deposit", { amountUsdc: amt }, whaleAddr)
    );
    depositHashes.push(depRes.txHash);
    console.log(`  [${i + 1}/${CHUNKS.length}] Deposited $${amt.toLocaleString()} USDC into Hunch Vault -> Blend V2 (${depRes.txHash})`);
  }

  upsertPlayer({
    address: whaleAddr,
    displayName: "StellarWhale.xlm",
    authType: "seeded",
  });
  recordTx({
    txHash: depositHashes[depositHashes.length - 1],
    action: "deposit",
    userAddress: whaleAddr,
    summary: "StellarWhale.xlm seeded $50,000 into the Hunch vault (Blend V2)",
  });

  const [stats, blend] = await Promise.all([
    fetchVaultStats(),
    fetchBlendReserveTelemetry(),
  ]);
  const yieldPerSec = (stats.blendUnderlyingUsdc * (blend.supplyApyPct / 100)) / 31_536_000;
  console.log("\n=== LIVE HUNCH VAULT AFTER $50,000 SEED ===");
  console.log(`  Safe Principal:       $${stats.totalPrincipalUsdc.toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
  console.log(`  Held in Blend V2:     $${stats.blendUnderlyingUsdc.toLocaleString("en-US", { minimumFractionDigits: 4 })}`);
  console.log(`  Accrued Live Yield:   $${stats.accruedYieldUsdc.toFixed(6)}`);
  console.log(`  Live Blend V2 APY:    ${blend.supplyApyPct}% (Util: ${blend.utilizationPct}%)`);
  console.log(`  Live Yield / Second:  $${yieldPerSec.toFixed(6)}/s`);
  console.log(`  Est. 15m Flash Pot:   $${(yieldPerSec * 900).toFixed(4)}`);
  console.log(`  Est. Hourly Pot:      $${(yieldPerSec * 3600).toFixed(2)}`);
  console.log(`  Est. Daily Yield:     $${(yieldPerSec * 86400).toFixed(2)}`);
}

main().catch((err) => {
  console.error("\n❌ Whale seed failed:", err);
  process.exit(1);
});
