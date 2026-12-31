#!/usr/bin/env node
/**
 * Adds additional real Blend Testnet USDC TVL (default +$150,000) to Hunch Vault
 * in $50,000 milestones using liquidity-neutral $7,500 borrow -> vault-deposit cycles
 * (always staying safely below Blend V2's 95% max_util ceiling).
 *
 * Usage: node scripts/topup-whale-tvl.mjs [additionalUsdc=150000]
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
const ADD_TOTAL_USD = Number(process.argv[2] || 150_000);
const MILESTONE_USD = 50_000;
const CHUNK_USD = 7_500; // Keeps Blend utilization safely < 95% even at $200k+ TVL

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

async function mergeXlm(whaleAddr, targetExtraXlm) {
  const merges = Math.ceil(targetExtraXlm / 9999);
  let done = 0;
  while (done < merges) {
    const batch = Math.min(4, merges - done);
    await Promise.all(
      Array.from({ length: batch }, async () => {
        const tmp = Keypair.random();
        await friendbot(tmp.publicKey());
        await submitClassicHorizon(tmp, Operation.accountMerge({ destination: whaleAddr }));
        done++;
      })
    );
    console.log(`    Merged ${done}/${merges} (+${(done * 10_000).toLocaleString()} XLM)`);
    await new Promise((r) => setTimeout(r, 350));
  }
}

async function main() {
  const whale = loadWhaleKeypair();
  const whaleAddr = whale.publicKey();
  let remaining = ADD_TOTAL_USD;
  let milestoneIdx = 0;

  console.log(`=== Adding +$${ADD_TOTAL_USD.toLocaleString()} Real Blend Testnet USDC TVL via ${whaleAddr} ===`);

  while (remaining > 0) {
    milestoneIdx++;
    const thisMilestone = Math.min(MILESTONE_USD, remaining);
    // Collateral needed with ~15% buffer above max LTV (0.42 * 0.90 * 0.95 = $0.3591/XLM)
    const collateralXlm = Math.ceil((thisMilestone / 0.3591) * 1.15);
    const curXlm = await getXlmBalance(whaleAddr);
    const needXlm = Math.max(0, collateralXlm + 500 - curXlm);

    console.log(
      `\n--- Milestone #${milestoneIdx}: +$${thisMilestone.toLocaleString()} USDC (need ${collateralXlm.toLocaleString()} XLM collateral, current free XLM: ${curXlm.toFixed(0)}) ---`
    );
    if (needXlm > 0) {
      await mergeXlm(whaleAddr, needXlm);
    }

    // Break this milestone into <= $7,500 liquidity-neutral borrow->deposit chunks
    let left = thisMilestone;
    let firstChunk = true;
    let lastDepHash = null;
    while (left > 0) {
      const chunk = Math.min(CHUNK_USD, left);
      const chunkStroops = BigInt(chunk) * BigInt(USDC_SCALE);
      const reqs = firstChunk
        ? [
            {
              address: CONTRACTS.xlm,
              amount: BigInt(collateralXlm) * BigInt(USDC_SCALE),
              request_type: 2,
            },
            { address: CONTRACTS.usdc, amount: chunkStroops, request_type: 4 },
          ]
        : [{ address: CONTRACTS.usdc, amount: chunkStroops, request_type: 4 }];
      firstChunk = false;

      const bRes = await submitSignedOperation(whale, buildBlendSubmitOp(whaleAddr, reqs));
      const dRes = await submitSignedOperation(
        whale,
        buildActionOperation("deposit", { amountUsdc: chunk }, whaleAddr)
      );
      lastDepHash = dRes.txHash;
      left -= chunk;
      console.log(
        `    ✓ +$${chunk.toLocaleString()} borrowed (${bRes.txHash.slice(0, 8)}) -> deposited into Hunch Vault (${dRes.txHash.slice(0, 8)}) [${thisMilestone - left}/${thisMilestone}]`
      );
    }

    upsertPlayer({
      address: whaleAddr,
      displayName: "StellarWhale.xlm",
      authType: "seeded",
    });
    if (lastDepHash) {
      recordTx({
        txHash: lastDepHash,
        action: "deposit",
        userAddress: whaleAddr,
        summary: `StellarWhale.xlm added +$${thisMilestone.toLocaleString()} into the Hunch vault (Blend V2)`,
      });
    }
    remaining -= thisMilestone;
  }

  const [stats, blend] = await Promise.all([
    fetchVaultStats(),
    fetchBlendReserveTelemetry(),
  ]);
  const yieldPerSec = (stats.blendUnderlyingUsdc * (blend.supplyApyPct / 100)) / 31_536_000;
  console.log("\n=== LIVE HUNCH VAULT AFTER TOP-UP ===");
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
  console.error("\n❌ Top-up failed:", err);
  process.exit(1);
});
