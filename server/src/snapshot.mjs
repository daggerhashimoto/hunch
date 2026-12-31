import { createLedgerReader } from "./ledger.mjs";
import {
  CONTRACTS,
  DEPLOYED,
  PASSKEY_WASM_HASH,
  RELAYER_ADDRESS,
  fetchAllMarkets,
  fetchBlendReserveTelemetry,
  fetchReflectorPrices,
  fetchUserSummary,
  fetchVaultStats,
} from "./stellar.mjs";

export function createSnapshotReader(store) {
  const { getOddsHistory, recordOddsSnapshot, listPlayers, listRecentTxs } = store;
  const settled = store.getSettled();
  for (const key of ["alice", "bob"]) {
    const address = DEPLOYED.accounts[key];
    if (!store.getPlayer(address)) {
      store.upsertPlayer({
        address,
        displayName: key === "alice" ? "Alice.xlm" : "Bob.xlm",
        authType: "seeded",
      });
    }
  }
  return async function snapshot() {
    const [stats, blend, prices] = await Promise.all([
      fetchVaultStats(),
      fetchBlendReserveTelemetry(),
      fetchReflectorPrices(),
    ]);
    const read = createLedgerReader();
    const markets = await fetchAllMarkets(stats.marketCount, read, settled);

    // Record odds history snapshots for sparklines
    for (const m of markets) {
      if (settled.has(m.id)) continue;
      if (m.status === "Open") {
        recordOddsSnapshot(m.id, m.yesPct, stats.accruedYieldUsdc);
      }
      m.oddsHistory = getOddsHistory(m.id, 30);
      // Settled pots and outcomes are immutable. An escrowed bid/listing can
      // still be withdrawn afterwards, so only cache an empty order book.
      if (m.status === "Resolved" && !m.listings.length && !m.bids.length) {
        store.saveSettled(m);
        settled.set(m.id, m);
      }
    }

    // Rankings only use vault statistics, not each user's wallet and ticket history.
    const players = listPlayers();
    const leaderboardRows = await Promise.all(
      players.map(async (p) => {
        try {
          const pf = await fetchUserSummary(p.address, read);
          return {
            address: p.address,
            displayName: p.display_name,
            authType: p.auth_type,
            principalUsdc: pf.principalUsdc,
            totalYieldWonUsdc: pf.totalYieldWonUsdc,
            wins: pf.wins,
            streak: pf.streak,
          };
        } catch {
          return null;
        }
      }),
    );
    const leaderboard = leaderboardRows
      .filter(Boolean)
      .sort(
        (a, b) =>
          b.totalYieldWonUsdc - a.totalYieldWonUsdc ||
          b.wins - a.wins ||
          b.principalUsdc - a.principalUsdc,
      )
      .slice(0, 15);

    // Compute real-time estimated Blend yield/second across total Hunch TVL
    const totalBlendUsd = stats.blendUnderlyingUsdc;
    const yieldPerSecondUsdc = (totalBlendUsd * (blend.supplyApyPct / 100)) / 31_536_000;

    return {
      updatedAt: Date.now(),
      network: DEPLOYED.network,
      contracts: CONTRACTS,
      passkeyWasmHash: PASSKEY_WASM_HASH,
      relayerAddress: RELAYER_ADDRESS,
      stats: {
        ...stats,
        yieldPerSecondUsdc,
      },
      blend,
      prices,
      markets,
      leaderboard,
      recentTxs: listRecentTxs(20),
    };
  };
}
