// Read-only replay of receipts recorded by web/tests/live-browser.mjs.
// This script deliberately imports neither the relayer nor a wallet.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Address, Networks, TransactionBuilder, rpc, scValToNative } from "@stellar/stellar-sdk";

const manifest = JSON.parse(readFileSync(new URL("../../deployed-testnet.json", import.meta.url)));
const server = new rpc.Server("https://soroban-testnet.stellar.org");
assert.equal(manifest.networkPassphrase, Networks.TESTNET);
assert.equal((await server.getNetwork()).passphrase, Networks.TESTNET);

const files = process.argv.slice(2);
assert(files.length, "Pass one or more receipts.jsonl files.");
const rows = files
  .flatMap((file) => readFileSync(file, "utf8").trim().split(/\r?\n/).map(JSON.parse))
  .sort((a, b) => a.ledger - b.ledger);
assert.equal(new Set(rows.map((row) => row.hash)).size, rows.length, "Repeated transaction hash");
const wallets = new Map();
const units = (amount) => BigInt(Math.round(amount * 1e7));
const normalize = (value) =>
  JSON.parse(
    JSON.stringify(value, (_key, v) => {
      if (typeof v !== "bigint") return v;
      return Number.isSafeInteger(Number(v)) ? Number(v) : String(v);
    }),
  );

function wallet(name, address) {
  assert.match(address, /^[GC][A-Z2-7]{55}$/);
  if (!wallets.has(name)) wallets.set(name, address);
  assert.equal(wallets.get(name), address, name + " wallet changed");
}

function verifyOperation(op, { event, name, params: p }, result) {
  assert.equal(op.type, "invokeHostFunction");
  if (event === "deploy") {
    assert.equal(op.func.switch().name, "hostFunctionTypeCreateContractV2");
    assert.equal(
      op.func.createContractV2().executable().wasmHash().toString("hex"),
      manifest.passkeyWasmHash,
    );
    wallet(name, result);
    return;
  }
  const invocation = op.func.invokeContract();
  const target = Address.fromScAddress(invocation.contractAddress()).toString();
  const method = invocation.functionName().toString();
  const args = invocation.args().map((v) => scValToNative(v));
  const check = (contract, fn, expected) => {
    assert.equal(target, manifest.contracts[contract]);
    assert.equal(method, fn);
    assert.deepEqual(args, expected);
  };
  if (event === "fund" || event === "faucet") {
    assert([manifest.accounts.admin, manifest.accounts.relayer].includes(args[0]), "Unknown faucet");
    check("usdc", "transfer", [args[0], args[1], units(250)]);
    wallet(name, args[1]);
    return;
  }
  if (event === "resolve_price_market") {
    check("resolver", event, [BigInt(p.marketId)]);
    return;
  }
  const user = args[0];
  wallet(name, user);
  switch (event) {
    case "trust_usdc":
      return check("usdc", "trust", [user]);
    case "deposit":
    case "withdraw":
      return check("vault", event, [user, units(p.amountUsdc)]);
    case "place_pick":
      return check("vault", event, [user, BigInt(p.marketId), p.side, units(p.powerUsdc)]);
    case "claim_ticket":
      return check("vault", event, [user, BigInt(p.ticketId), p.autoCompound]);
    case "list_ticket":
      return check("p2p", event, [user, BigInt(p.ticketId), units(p.askUsdc)]);
    case "cancel_listing":
    case "buy_ticket":
      return check("p2p", event, [user, BigInt(p.ticketId)]);
    case "place_bid":
      return check("p2p", event, [
        user,
        BigInt(p.marketId),
        p.side,
        BigInt(p.minWeight),
        units(p.offerUsdc),
      ]);
    case "cancel_bid":
      return check("p2p", event, [user, BigInt(p.bidId)]);
    case "accept_bid":
      return check("p2p", event, [user, BigInt(p.ticketId), BigInt(p.bidId)]);
    case "create_price_market": {
      const seconds = p.durationMinutes * 60;
      assert.equal(args[6] - args[5], BigInt(seconds - Math.floor(seconds * 0.75)));
      return check("resolver", event, [
        user,
        p.question,
        p.assetSymbol,
        BigInt(Math.round(p.targetPriceUsd * 1e14)),
        p.isAbove,
        args[5],
        args[6],
      ]);
    }
    default:
      assert.fail("Unexpected transaction type " + event);
  }
}

for (const row of rows) {
  assert.match(row.hash, /^[a-f\d]{64}$/);
  const receipt = await server.getTransaction(row.hash);
  assert.equal(receipt.status, "SUCCESS", row.hash + " is " + receipt.status);
  assert.equal(receipt.ledger, row.ledger);
  assert.equal(new Date(receipt.createdAt * 1000).toISOString(), row.closedAt);
  const tx = TransactionBuilder.fromXDR(receipt.envelopeXdr, Networks.TESTNET);
  assert.equal(tx.hash().toString("hex"), row.hash);
  if (row.name === "cloudflare") assert.equal(tx.source, manifest.accounts.relayer);
  if (row.event === "fund" && tx.operations.length === 3) {
    const [create, trust, pay] = tx.operations;
    const address = create.destination;
    assert([manifest.accounts.admin, manifest.accounts.relayer].includes(tx.source));
    assert.equal(create.type, "createAccount");
    assert.equal(Number(create.startingBalance), 5);
    assert.equal(trust.type, "changeTrust");
    assert.equal(trust.source, address);
    assert.equal(trust.line.contractId(Networks.TESTNET), manifest.contracts.usdc);
    assert.equal(pay.type, "payment");
    assert.equal(pay.destination, address);
    assert.equal(pay.asset.contractId(Networks.TESTNET), manifest.contracts.usdc);
    assert.equal(units(pay.amount), units(250));
    assert.equal(tx.signatures.length, 2);
    wallet(row.name, address);
    console.log(row.ledger, row.name, row.event, row.hash);
    continue;
  }
  assert.equal(tx.operations.length, 1);
  const result = receipt.returnValue ? scValToNative(receipt.returnValue) : null;
  if ("result" in row) assert.deepEqual(normalize(result), row.result);
  verifyOperation(tx.operations[0], row, result);
  console.log(row.ledger, row.name, row.event, row.hash);
}
console.log(
  "Verified",
  rows.length,
  "unique Stellar Testnet transactions across",
  wallets.size,
  "wallets",
);
