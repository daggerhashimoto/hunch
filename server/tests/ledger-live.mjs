// Read-only parity check. New storage layouts must match the deployed getters.
import assert from "node:assert/strict";
import { createLedgerReader } from "../src/ledger.mjs";
import {
  DEPLOYED,
  fetchVaultStats,
  fetchAllMarkets,
  fetchUserPortfolio,
  server,
} from "../src/stellar.mjs";

let batches = 0;
const read = createLedgerReader({
  getLedgerEntries(...keys) {
    batches++;
    return server.getLedgerEntries(...keys);
  },
});
assert.equal((await server.getNetwork()).passphrase, DEPLOYED.networkPassphrase);
const { marketCount } = await fetchVaultStats();
const book = await fetchAllMarkets(marketCount, read);
assert.deepEqual(book, await fetchAllMarkets(marketCount));
console.log("Matched all", book.length, "markets and their orders in", batches, "batches");
for (const address of Object.values(DEPLOYED.accounts)) {
  assert.deepEqual(await fetchUserPortfolio(address, read), await fetchUserPortfolio(address));
}
console.log("Wallet, vault, ticket and listing reads match simulations");
