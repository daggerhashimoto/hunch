import { Address, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-base";
import { server } from "./stellar.mjs";

// These keys mirror the persistent DataKey enums in the three deployed
// contracts. Calculated views (vault stats, Blend and prices) still simulate.
const types = {
  get_market: "Market",
  get_market_listings: "MarketListings",
  get_market_bids: "MarketSideBids",
  get_event_spec: "EventSpec",
  get_user_vault: "UserVault",
  get_user_tickets: "UserOwnedTickets",
  get_ticket: "Ticket",
  get_listing: "Listing",
};
const emptyVault = {
  principal: 0n,
  allocated_power: 0n,
  total_yield_won: 0n,
  wins: 0,
  streak: 0,
};

// Scope the queue to one snapshot. Never share responses or pending I/O
// between Worker requests. Missing optional entries differ from a failed RPC.
export function createLedgerReader(rpc = server) {
  const waiting = new Map();
  async function flush() {
    const items = Array.from(waiting.values());
    waiting.clear();
    try {
      for (let i = 0; i < items.length; i += 128) {
        const part = items.slice(i, i + 128);
        const { entries } = await rpc.getLedgerEntries(...part.map(({ key }) => key));
        const rows = new Map(
          entries.map(({ key, val }) => [key.toXDR("base64"), scValToNative(val.contractData().val())]),
        );
        for (const item of part) item.resolve(rows.get(item.id));
      }
    } catch (err) {
      for (const item of items) item.reject(err);
    }
  }

  function lookup(contract, type, args) {
    if (!type) throw Error("Unknown ledger view");
    const key = xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(contract).toScAddress(),
        key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(type), ...args]),
        durability: xdr.ContractDataDurability.persistent(),
      }),
    );
    const id = key.toXDR("base64");
    if (waiting.has(id)) return waiting.get(id).promise;
    if (!waiting.size) queueMicrotask(flush);
    const item = { key, id };
    item.promise = new Promise((resolve, reject) => Object.assign(item, { resolve, reject }));
    waiting.set(id, item);
    return item.promise;
  }

  return async (contract, method, args) => {
    const row = await lookup(contract, types[method], args);
    switch (method) {
      case "get_market_listings":
      case "get_market_bids": {
        const type = method === "get_market_listings" ? "Listing" : "Bid";
        const orders = await Promise.all(
          (row ?? []).map((id) => lookup(contract, type, [nativeToScVal(id, { type: "u64" })])),
        );
        return orders.filter((order) => order?.active);
      }
      case "get_user_tickets":
        return row ?? [];
      case "get_user_vault":
        return row ?? emptyVault;
      case "get_listing":
      case "get_event_spec":
        return row ?? null;
      default:
        if (!row) throw Error("Missing ledger entry for " + method);
        return row;
    }
  };
}
