export const cash = (n) =>
  n == null ? "—" : Number(n).toLocaleString("en-US", { maximumFractionDigits: 7 }) + " USDC";
export const price = (n) =>
  n == null ? "—" : "$" + Number(n).toLocaleString("en-US", { maximumSignificantDigits: 8 });
// A compact quote is useful for browsing. Keep the full API value in confirmations.
export const fullPrice = (n) =>
  n == null ? "—" : "$" + Number(n).toLocaleString("en-US", { maximumFractionDigits: 14 });
export const decimal = (n) =>
  n.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 7 });
export const validPrice = (n) =>
  /^(?:\d+(?:\.\d{0,14})?|\.\d{1,14})$/.test(String(n)) &&
  Number(n) > 0 &&
  Number.isSafeInteger(Math.trunc(Number(n)));
export const round = (n) => Math.round(n * 1e7) / 1e7;
export const valid = (n) =>
  /^(?:\d+(?:\.\d{0,7})?|\.\d{1,7})$/.test(String(n)) &&
  Number(n) > 0 &&
  Number.isSafeInteger(Math.round(n * 1e7)) &&
  round(n) === Number(n);
export const utc = (seconds, precise) =>
  new Date(seconds * 1000).toISOString().slice(11, precise && seconds % 60 ? 19 : 16) + " UTC";
const shortDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
});
export function roundDate(seconds, now) {
  return Math.floor(seconds / 86400) === Math.floor(now / 86400)
    ? ""
    : shortDate.format(seconds * 1000);
}
export function when(seconds, now, precise = false) {
  const date = roundDate(seconds, now);
  return (date ? date + " · " : "") + utc(seconds, precise);
}
export function countdown(sec) {
  sec = Math.max(0, sec);
  if (sec >= 86400) return Math.floor(sec / 86400) + "d " + Math.floor((sec % 86400) / 3600) + "h";
  if (sec >= 3600) return Math.floor(sec / 3600) + "h " + Math.floor((sec % 3600) / 60) + "m";
  if (sec < 60) return sec + "s";
  return Math.floor(sec / 60) + "m " + String(sec % 60).padStart(2, "0") + "s";
}
export const sideText = (side) => (side ? "Yes" : "No");
export const open = (m, now) => m?.status === "Open" && m.cutoffTs > now;

// The chain still calls a round Open between the pick cutoff and resolution.
export function marketStage(m, now) {
  if (m.status !== "Open") return m.status;
  return open(m, now) ? "Open" : "Settling";
}

export function marketGroups(markets, now) {
  const groups = { Open: [], Settling: [], Resolved: [] };
  for (const m of markets) (groups[marketStage(m, now)] ??= []).push(m);
  groups.Open.sort((a, b) => a.cutoffTs - b.cutoffTs || a.expiryTs - b.expiryTs);
  groups.Settling.sort((a, b) => a.expiryTs - b.expiryTs);
  groups.Resolved.sort((a, b) => b.expiryTs - a.expiryTs || b.id - a.id);
  return groups;
}

export function quotePrice(value) {
  if (value == null || !Number.isFinite(value)) return "—";
  if (value < 0.01) return price(value);
  const digits = value < 10 ? 4 : 2;
  return (
    "$" +
    value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })
  );
}
export const isPrice = (m) => m.category === "PRICE";
export const direction = (m, side) => (m.isAbove === side ? "at least" : "below");
export const prediction = (m, side) =>
  isPrice(m)
    ? m.assetSymbol + " " + direction(m, side) + " " + price(m.targetPriceUsd)
    : sideText(side) + " · " + m.question;
export const txLink = (hash) => "https://stellar.expert/explorer/testnet/tx/" + hash;
export const friendly = (str) =>
  String(str)
    .replace(/InsufficientPower/gi, "Not enough available USDC")
    .replace(/\$([\d.,]+) (?:safe )?power\b/gi, "$1 USDC")
    .replace(/\b(?:safe |betting )?power\b/gi, "USDC")
    .replace(/ \(100% safe\)/g, "")
    .replace(/Safe Balance/gi, "vault")
    .replace(/(deposited|withdrew|listed .*? for|placed) \$([\d.,]+)/gi, "$1 $2 USDC")
    .replace("in your vault, then claim again", "in Account, then claim again");
export function shareEstimate(m, side, amount, now) {
  const weight = Math.round(amount * 1e7) * Math.max(0, m.cutoffTs - now);
  return weight ? weight / (Number(side ? m.yesWeight : m.noWeight) + weight) : 0;
}
export function payout(m, t) {
  const total = BigInt((t.side ? m.yesWeight : m.noWeight) || 0);
  if (!total || !t.active || m.outcome !== t.side) return 0;
  return Number((BigInt(Math.round(m.potUsdc * 1e7)) * BigInt(t.weight)) / total) / 1e7;
}
export function available(pf, markets) {
  if (!pf) return 0;
  const released = pf.tickets
    .filter(
      (t) =>
        t.staker === pf.address &&
        markets.some((m) => m.id === t.marketId && m.status === "Resolved"),
    )
    .reduce((sum, t) => sum + t.powerUsdc, 0);
  return Math.min(pf.principalUsdc, round(pf.availablePowerUsdc + released));
}
export function bestBid(m, t, address) {
  return m.bids
    .filter(
      (b) => b.side === t.side && b.buyer !== address && BigInt(t.weight) >= BigInt(b.minWeight),
    )
    .sort((a, b) => b.offerUsdc - a.offerUsdc)[0];
}
