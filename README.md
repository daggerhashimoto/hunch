# [![Hunch · Predictions on Stellar](web/public/hunch-social.png)](https://hunch.today/)

[Open Hunch](https://hunch.today/) · [Technical overview](https://hunch.today/docs/technical-overview/) · [Try the prize calculator](https://hunch.today/docs/prize-pool/#calculator) · [Inspect the contracts](https://hunch.today/docs/contracts/) · [Build from source](#build-from-source)

**Hunch is a lossless prediction market on Stellar.** Depositors pool the interest their USDC earns in Blend V2. Each pick reserves a portion of a deposit and creates a ticket. Correct tickets share the interest. A wrong pick earns zero and leaves the depositor’s principal unchanged.

Depositors give up individual interest for a chance to win the pool. Withdrawals depend on contract availability and Blend liquidity. Buying a ticket or posting a resolution bond puts those funds at risk.

The [hackathon demo](https://hunch.today/docs/contracts/#data) uses test USDC with no cash value. Its deposit totals include [seeded funds](scripts/seed-whale-tvl.mjs).

## Follow one market from deposit to payout

In [Hunch](https://hunch.today/), select the **search icon**, enter `#1` and open the resolved BTC round. No wallet is required. A [saved result](web/public/docs/technical-overview/market-1.png) is available if the network history resets.

**The No side held 40% of the assigned USDC and won the whole prize.** The board shows how much each side assigned. The vault divides the prize using only the weights of winning tickets.

The links below open the original Stellar records from December 30, 2026. All times are UTC.

| Time | Stellar record | What to inspect |
| --- | --- | --- |
| 20:49 | [Alice deposits](https://stellar.expert/explorer/testnet/tx/0e53cdb40551554c824a894ab3d27958f8987d6ee648d5e5cde49f5c6fb1d0a6) · [Bob deposits](https://stellar.expert/explorer/testnet/tx/b992fa782b8f53fe6f355fb6fa8b5f6735d89425a06af23d27e416cce9bd6947) | Each sends 200 USDC to the vault. The vault supplies both deposits to Blend. |
| 20:50:37 | [Create BTC market](https://stellar.expert/explorer/testnet/tx/8ffda5d8c9d5f3e7be757715ac967ca0d7014109d08e268aaf868badff6d1e55) | The target is about $48,245.56. Picks close at 21:02:33. The round expires at 21:05:33. |
| 20:51:02 | [Alice picks Yes](https://stellar.expert/explorer/testnet/tx/4338ed3dda6ae9b840fa40f783899a920b67f8eab9d961b8c03227510d77c73e) | 120 USDC × 691 seconds remaining. No USDC moves. |
| 20:51:07 | [Bob picks No](https://stellar.expert/explorer/testnet/tx/a579a68ad40068940014523777c9e8f1a5a860bdd2f8a77665455517a0ddaf06) | 80 USDC × 686 seconds remaining. No USDC moves. |
| 21:05:52 | [Resolve market #1](https://stellar.expert/explorer/testnet/tx/435494bd9e64f4496d31c1d51ddaa04997c2f601c226cb9d27b4a2165ef2e861) | BTC is below the target. **No** wins. Blend transfers **0.0032314 USDC** to the vault. |
| 21:06:57 | [Bob claims ticket #2](https://stellar.expert/explorer/testnet/tx/53f909a0506f3ca63cb24a51ec01426ec18bf741f56e0aac5f8d59eafd3d2b9d) | Bob compounds the full 0.0032314 USDC back into Blend. |
| 21:07:02 | [Alice claims ticket #1](https://stellar.expert/explorer/testnet/tx/d4f8e45a252edca557cc1644b0f2e9dfc23984b94dae031659ff2fc7e19b505d) | Her payout is zero. No USDC leaves her balance. |

Compare the [settlement transfers](https://horizon-testnet.stellar.org/transactions/435494bd9e64f4496d31c1d51ddaa04997c2f601c226cb9d27b4a2165ef2e861/operations) and [claim transfers](https://horizon-testnet.stellar.org/transactions/53f909a0506f3ca63cb24a51ec01426ec18bf741f56e0aac5f8d59eafd3d2b9d/operations) under `asset_balance_changes` with the [public snapshot](https://hunch.today/api/state). To see the same round with `curl` and `jq`, run this read-only query.

```sh
curl -fsS https://hunch.today/api/state | jq '
  .markets[] | select(.id == 1) |
  {id, status, outcome, yesPowerUsdc, noPowerUsdc, yesWeight, noWeight, potUsdc}'
```

`outcome: false` means No. Each USDC has 10 million base units, so Bob’s ticket weighs `80 × 10^7 × 686 = 548800000000`. That equals the entire `noWeight`. Bob therefore receives all 32,314 base units of the prize, or **0.0032314 USDC**.

## Four Soroban contracts

The [Rust workspace](contracts/Cargo.toml) uses Soroban SDK 30.1.0. Three contracts manage shared state. Each passkey wallet has its own instance of the fourth contract. The [module registration](https://stellar.expert/explorer/testnet/tx/c7c5dc467f1b64a7ad609ce8963ef41cf05fa71a8111f4ae3a0cefd00500f089) connects the vault to the resolver and exchange.

| Contract source | Responsibility | Stellar Expert | Creation ledger |
| --- | --- | --- | ---: |
| [Vault](contracts/safebet-vault/src/lib.rs) | Supplies USDC to Blend, accounts for principal, issues tickets and pays claims | [`CDV6…XVUH`](https://stellar.expert/explorer/testnet/contract/CDV6YK2KG7Y7UW4I262KCV2V2SEAHGLS4M45ME6ZLQ4ECMFKPYFLXVUH) | [6,528,015](https://stellar.expert/explorer/testnet/tx/6ec933da67cb3ff6539f41d48da88769170dd357f38b46a349237ceb6bbb9a7b) |
| [Resolver](contracts/safebet-resolver/src/lib.rs) | Reads Reflector prices and manages bonded event outcomes | [`CAYY…I3R6`](https://stellar.expert/explorer/testnet/contract/CAYY4C7JAJRR2DSBAWLR4WD45QTLLNG2W3YMYVDHXTQB224RKYNFI3R6) | [6,528,017](https://stellar.expert/explorer/testnet/tx/39a913319078748ad19b8deb9eaf0fcc383474e97ab45de22dd9641e7a574eed) |
| [Exchange](contracts/safebet-p2p/src/lib.rs) | Matches asks and escrowed bids against ticket ownership | [`CAZJ…KRFE`](https://stellar.expert/explorer/testnet/contract/CAZJVKCDCC4TIAFLW2ZC7DGECHDU6UNL4WLPKYVXEMWP4TXDOYXUKRFE) | [6,528,019](https://stellar.expert/explorer/testnet/tx/50f60c25cbe7411ccbc892542cf3ff31b0a293b7597da9b76d2ce121472ddcc4) |
| [Passkey account](contracts/safebet-passkey/src/lib.rs) | Verifies WebAuthn assertions in Soroban’s `__check_auth` | [Example wallet](https://stellar.expert/explorer/testnet/contract/CADEO2KAIZ5VUMHOWCTZW6CFTPISOVBOKS2GGZN5R33EHFDZPWJAZX4Y) | [6,528,178](https://stellar.expert/explorer/testnet/tx/6766af1c7331e092d04c6b8861dab71c43237bb1fb97ab50c6f77674625961ca) |

The [deployment manifest](deployed-testnet.json) lists the addresses and passkey Wasm hash. The vault uses the [USDC Stellar Asset Contract](https://stellar.expert/explorer/testnet/contract/CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU) and [Blend V2 pool](https://stellar.expert/explorer/testnet/contract/CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF). The resolver reads the [Reflector SEP-40 feed](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63).

## How the vault accounts for funds

### One supply position, separate balances

[`deposit`](contracts/safebet-vault/src/lib.rs#L358) requires user authorization. The vault transfers USDC from the user, [authorizes the token transfer to Blend](contracts/safebet-vault/src/lib.rs#L1086) and submits a supply request under its own address. The token transfer, Blend supply and updates to `principal` and `TotalPrincipal` share one Soroban invocation. If Blend rejects the supply, the transfer and accounting changes roll back.

[`place_pick`](contracts/safebet-vault/src/lib.rs#L458) first releases allocations from resolved rounds. It rejects picks at or after cutoff and amounts above the remaining capacity. It then increases `allocated_power` and records the ticket’s side, owner, staker and weight. This step moves no tokens.

```text
available = principal − allocated_power
weight    = power_amount × (cutoff_ts − ledger_timestamp)
```

Weight is fixed when the ledger accepts the pick. The [calculator](https://hunch.today/docs/prize-pool/#calculator) shows why two equal winning picks placed five minutes apart can receive different payouts.

### How much can a round pay?

The vault [reads its Blend supply position](contracts/safebet-vault/src/lib.rs#L1053) at the USDC reserve index. USDC uses seven decimal places and the reserve’s `b_rate` uses twelve. The [initial 2 USDC buffer](https://stellar.expert/explorer/testnet/tx/e08d95fb1e6b3197abe7bb39b96d4398a271c280795a945dd22a7be1485e8e10) absorbs small rounding differences and is excluded from prizes.

```text
underlying = floor(supplied_b_tokens × b_rate / 10^12)
surplus    = max(0, underlying − total_principal − dust_buffer)
pot        = surplus if winning_weight > 0, otherwise 0
payout     = floor(pot × ticket_weight / winning_weight)  # active winners only
```

**Settlement order matters.** All rounds share one supply position. [`settle_market`](contracts/safebet-vault/src/lib.rs#L780) withdraws the available surplus for the next round that settles with winning weight. A round with no winners leaves the interest in Blend. A correct prediction can earn zero if another round just took the surplus.

The vault records `market.pot_usdc` and increments `UnclaimedPots` by the amount withdrawn. The tokens now sit in the vault, outside the Blend balance the next round will read.

[`claim_ticket`](contracts/safebet-vault/src/lib.rs#L844) checks ownership, resolution and the claim flag. Inactive and losing tickets pay zero. A wallet claim transfers USDC directly. Compounding supplies it back to Blend and increases principal. Integer division can leave a small unclaimed remainder.

## Resolution rules and authority

The [market board](web/src/lib/market.js#L47) derives **Settling** from a market that is still `Open` on-chain but has passed `cutoff_ts`. Picks close at the cutoff. Resolution becomes eligible at `expiry_ts`. Only a recorded outcome makes the market **Resolved**.

**Price markets.** [Any creator](contracts/safebet-resolver/src/lib.rs#L194) can authorize a round for an asset with a Reflector quote. The [SOL round](https://stellar.expert/explorer/testnet/tx/b9f0db1753cfc5b579bb2288967c12fbcf9954114ddb8c34bcd5a8a0567f97f6) shows a user-created market. After expiry, anyone can call [`resolve_price_market`](contracts/safebet-resolver/src/lib.rs#L248). The resolver compares one 14-decimal price with the stored target, using `>=` for “at least” and `<` for “below”. The rounded question text never enters this comparison.

1. Request `price(asset, expiry_ts)` from Reflector.
2. If absent, accept `lastprice` when its timestamp is at least `expiry_ts − 900`. This permits a quote after expiry. A missing or older quote leaves the round pending.
3. Call `vault.settle_market`, save the observed price and emit `PriceMarketResolved` with the target, result and pot.

**Event markets.** The [admin creates a round](contracts/safebet-resolver/src/lib.rs#L311) with a USDC bond and dispute window. After expiry, a proposer escrows the bond with a Yes or No answer. A challenger can match the bond before the window closes. Anyone can [finalize an unchallenged answer](contracts/safebet-resolver/src/lib.rs#L441), refunding the proposer. A [disputed answer](contracts/safebet-resolver/src/lib.rs#L483) requires the arbiter to decide the outcome and award both bonds to the winning party.

**Trust boundary.** The vault [accepts settlement](contracts/safebet-vault/src/lib.rs#L786) from its configured resolver or the admin. The admin can [replace the modules](contracts/safebet-vault/src/lib.rs#L325) and settle directly. The [deployment script](scripts/deploy-testnet.sh) assigns the same account to the admin and arbiter roles.

## Why tickets can trade independently

A [ticket](contracts/safebet-vault/src/lib.rs#L174) stores an `owner` who can claim the prize and an optional `staker` whose deposit backs the allocation. Initially they are the same person. On sale, the [vault changes the owner](contracts/safebet-vault/src/lib.rs#L728), clears the staker and frees the allocation. The original ticket weight stays fixed. The [app](web/src/components/Tickets.jsx#L97) stops offering trades at expiry. The vault checks that the market is still `Open` when it transfers ownership.

- **Ask.** A buyer pays the seller in wallet USDC. See the [1 USDC listing](https://stellar.expert/explorer/testnet/tx/1b5a1cd80e76cc1dd65d56630a38d11545c486972fd6daedd3a7cc57410bd661) and [purchase of ticket #6](https://stellar.expert/explorer/testnet/tx/f39ad7da655951f420e0ba1941f695a7ba4412f9e3c3242d759b1961a5a99939). The buyer can lose the entire purchase price.
- **Bid.** [`place_bid`](contracts/safebet-p2p/src/lib.rs#L249) escrows USDC against a market, side and minimum weight. The bidder can cancel an unfilled bid even after settlement.
- **Withdrawal.** [`withdraw`](contracts/safebet-vault/src/lib.rs#L573) releases resolved allocations first, preserving unclaimed prizes. If idle principal falls short, the vault processes whole open tickets until it frees enough. The [exchange hook](contracts/safebet-p2p/src/lib.rs#L390) pays the highest eligible standing bid, even below a listing price. It returns the buyer’s address so the vault can transfer ownership without a callback. Without a match, the vault closes the ticket and subtracts its power and weight from the round.

## Wallets and transaction flow

| Wallet | Who authorizes the action | Who submits and pays the network fee |
| --- | --- | --- |
| Passkey | A WebAuthn credential controls a Soroban contract account | The Hunch relay signs the outer transaction |
| Freighter | The user reviews and signs the prepared transaction in Freighter | Hunch forwards the signed XDR. The user’s Stellar account pays |
| Guest | The relay holds the guest key and signs on behalf of the browser session | The relay submits a transaction sourced from the guest account |

For passkeys, the [relay](server/src/stellar.mjs#L384) simulates the invocation and finds the wallet’s authorization entry. It hashes the network ID, nonce, expiration ledger and invocation tree in the Soroban authorization preimage. The [browser](web/src/lib/webauthn.js) uses that hash as the WebAuthn challenge. [`__check_auth`](contracts/safebet-passkey/src/lib.rs#L100) checks user presence, assertion type and challenge, then invokes Soroban’s native `secp256r1_verify`. The relay attaches the signed authorization entry to the operation before paying the fee.

Follow one passkey account through a [60 USDC deposit](https://stellar.expert/explorer/testnet/tx/a25e1d597e868c15f55c90d0295ee1e76ed952da922b69cce13beb45d3a67cd1), [pick on market #2](https://stellar.expert/explorer/testnet/tx/e9c13059517eeb12a44b1eba53c8e799db8c94ba95eca7deb5aafccd6dcd22b5) and [60 USDC withdrawal](https://stellar.expert/explorer/testnet/tx/95769142e93a76c0167d8d32289baef440d11723b3061e53e54d13256cea8487). The deposit and pick are [separate transactions](web/src/components/Markets.jsx#L515). If picks close between them, the deposit remains available in the vault.

## What runs off-chain

The hosted React client calls a [Cloudflare Pages Function](web/functions/api/%5B%5Bpath%5D%5D.js) backed by one [Durable Object](server/cloud/worker.mjs). The relay serializes use of its Stellar account and stores guest keys, sessions, pending actions, receipts and chart history in [SQLite](server/src/store.mjs). Soroban holds balances, ownership, bids and outcomes.

- **Reads.** The [ledger reader](server/src/ledger.mjs) batches up to 128 persistent keys per request. Computed vault stats and price feeds use simulated reads. [`GET /api/state`](https://hunch.today/api/state) returns a snapshot. `GET /api/stream` pushes updates over server-sent events. A confirmed write invalidates reads that began before it.
- **Settlement.** The [alarm handler](server/src/live.mjs#L99) prioritizes expired price rounds after a 15-second delay, then replenishes missing 15-minute BTC and XLM markets. Each tick submits at most one operation. The resolver decides the outcome.
- **Prize counter.** The [snapshot](server/src/snapshot.mjs#L81) converts Blend’s annual supply rate into an estimated per-second increment. The [counter](web/src/components/MarketInfo.jsx#L44) stops extrapolating offline or after 45 seconds. Only the vault’s recorded pot determines claims.
- **Recovery.** If a submission response is lost, the [client](web/src/lib/api.js#L6) looks up the request ID at `GET /api/receipt/{id}` before asking the user to check their wallet. It never automatically resubmits a signed action.

## Build from source

### Contracts

We reproduced all four [release artifacts](artifacts/) byte for byte with Rust 1.99.0, Stellar CLI 30.0.1 and the committed [Cargo lockfile](contracts/Cargo.lock). Their [SHA-256 hashes](artifacts/SHA256SUMS) match the Wasm hashes in the creation records above. Run from the repository root with the Rust toolchain and Stellar CLI installed.

```sh
rustup target add wasm32v1-none
(cd contracts && stellar contract build --locked)
shasum -a 256 -c artifacts/SHA256SUMS
for file in artifacts/*.wasm; do
  cmp "$file" "contracts/target/wasm32v1-none/release/${file##*/}" || exit 1
done
```

Read the contract tests for [principal and payouts](contracts/safebet-vault/src/test.rs#L158), [time weighting](contracts/safebet-vault/src/test.rs#L217), [oracle and dispute resolution](contracts/safebet-resolver/src/test.rs#L97), [ticket sales](contracts/safebet-p2p/src/test.rs#L77) and [passkey assertions](contracts/safebet-passkey/src/test.rs#L55).

### App and documentation

Use Node.js 22.13 or newer. Building the app and guides requires no wallet or relay key.

```sh
npm --prefix web ci
npm run build
npm --prefix web run preview
```

Open [the local docs](http://localhost:4173/docs/) for the guides and interactive calculator. The market board needs the API. See the [development and operations guide](docs/development.md) for local setup, test scope, deployment and release verification.
