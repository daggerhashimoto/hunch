// Exercise the production read path with deterministic RPC responses. No CLI
// identity, network requests or transactions are needed for these checks.
import assert from "node:assert/strict";
import { Account, Keypair, nativeToScVal } from "@stellar/stellar-sdk";

const identity = Keypair.random();
process.env.RELAYER_SECRET = identity.secret();
const { server, CONTRACTS, fetchUserPortfolio, fetchAllMarkets } = await import("../src/stellar.mjs");
const address = identity.publicKey();
server.getAccount = async () => new Account(address, "10");

const value = (data) => ({ result: { retval: nativeToScVal(data) } });
const replies = {
  get_user_vault: () =>
    value({ principal: 100000000n, allocated_power: 0n, total_yield_won: 0n, wins: 0, streak: 0 }),
  get_user_tickets: () => value([]),
  balance: () => value(1887500000n),
};
server.simulateTransaction = async (tx) => {
  const method = tx.operations[0].func.invokeContract().functionName().toString();
  assert(Object.hasOwn(replies, method), method);
  return replies[method]();
};

const initial = await fetchUserPortfolio(address);
assert.equal(initial.principalUsdc, 10);
assert.equal(initial.walletUsdc, 188.75);
assert.equal(initial.needsTrustline, false);

replies.balance = () => ({ error: "Error(Contract, #13)" });
const empty = await fetchUserPortfolio(address);
assert.equal(empty.walletUsdc, 0);
assert.equal(empty.needsTrustline, true);
await assert.rejects(fetchUserPortfolio(CONTRACTS.vault), /#13/);
replies.balance = () => ({ error: "Error(Contract, #12)" });
await assert.rejects(fetchUserPortfolio(address), /#12/);

let attempts = 0;
replies.balance = () => {
  if (attempts++ === 0) throw Error("RPC disconnected");
  return value(1887500000n);
};
assert.equal((await fetchUserPortfolio(address)).walletUsdc, 188.75);
assert.equal(attempts, 2);
attempts = 0;
replies.balance = () => {
  attempts++;
  throw Error("RPC offline");
};
await assert.rejects(fetchUserPortfolio(address), /RPC offline/);
assert.equal(attempts, 2);
replies.balance = () => ({});
await assert.rejects(fetchUserPortfolio(address), /No result from balance/);
replies.balance = () => value(0n);
replies.get_user_tickets = () => ({ error: "Tickets unavailable" });
await assert.rejects(fetchUserPortfolio(address), /Tickets unavailable/);

replies.get_market = () => value({ category: "PRICE" });
replies.get_market_listings = () => value([]);
replies.get_market_bids = () => ({ error: "Order book unavailable" });
await assert.rejects(fetchAllMarkets(1), /Order book unavailable/);
console.log("Wallet balances, trustlines, transient RPC failures and incomplete order books OK");
