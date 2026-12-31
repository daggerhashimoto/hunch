# Architecture

The [React client](../web/src/App.jsx) uses a same-origin HTTP API. In production a [Pages Function](../web/functions/api/%5B%5Bpath%5D%5D.js) forwards requests to a single [Cloudflare Durable Object](../server/cloud/worker.mjs). The [local Express server](../server/src/index.mjs) uses the same [request handlers](../server/src/api.mjs) and [market update loop](../server/src/live.mjs).

| Component | Responsibility |
| --- | --- |
| [Soroban contracts](contracts.md) | Deposits, ticket ownership, escrow, market outcomes and claims |
| [Stellar adapter](../server/src/stellar.mjs) | Contract calls, transaction preparation, authorization entries and confirmations |
| [SQLite store](../server/src/store.mjs) | Guest keys and sessions, passkey registrations, pending actions, receipts, display names and chart history |
| [Client state](../web/src/lib/useLive.js) | Public market snapshots, account data and stream reconnection |

## Market data

The [snapshot reader](../server/src/snapshot.mjs) combines vault statistics, Blend reserve data, Reflector prices and market records. The [ledger reader](../server/src/ledger.mjs) groups persistent keys into batches of up to 128 per Stellar RPC request. Computed contract views use read simulations.

A resolved market enters the cache only when its order book is empty. An outstanding bid can still be cancelled after settlement. A failed order lookup cannot establish that a bid filled or that the bidder received a refund.

| Read endpoint | Response |
| --- | --- |
| [`GET /api/health`](https://hunch.today/api/health) | Network, relay address and contract addresses |
| [`GET /api/state`](https://hunch.today/api/state) | Public snapshot, including market and reserve data |
| `GET /api/stream` | Server-sent events carrying a new snapshot or an `unavailable` notification |
| `GET /api/user/{address}` | Wallet balance, vault position and owned tickets |
| `GET /api/receipt/{id}` | Recorded result, pending status or missing receipt |

The [relay](../server/src/live.mjs#L38) shares an in-flight snapshot read across requests. A confirmed write increments a revision counter. A read started under an older revision cannot overwrite the new state.

### Snapshot fields

| Value | Source | Interpretation |
| --- | --- | --- |
| `contracts` | [Manifest](../deployed-testnet.json) and [GET /api/health](https://hunch.today/api/health) | Contract IDs for the shared deployment and its integrations |
| `passkeyWasmHash` | [GET /api/state](https://hunch.today/api/state) | Code used to instantiate each new passkey wallet |
| `stats.accruedYieldUsdc` | [Vault stats](../contracts/safebet-vault/src/lib.rs#L973) | Available surplus in Blend, before the next settlement |
| `stats.unclaimedPotsUsdc` | [Vault settlement](../contracts/safebet-vault/src/lib.rs#L780) | USDC already reserved outside Blend for settled markets, less payouts |
| `markets[].potUsdc` | [Market projection](../server/src/stellar.mjs#L670) | Original pot for this round. Individual claims do not decrement this value |
| `markets[].yesWeight`, `noWeight` | [Market projection](../server/src/stellar.mjs#L670) | Decimal strings preserving integer precision. Amounts in `*Usdc` fields are display units |
| `updatedAt`, `cutoffTs`, `expiryTs` | [Snapshot](../server/src/snapshot.mjs) | Snapshot time is in milliseconds. Contract times are in Unix seconds |

The [prize counter](../web/src/components/MarketInfo.jsx#L44) interpolates between snapshots using the [estimated supply rate](../server/src/snapshot.mjs#L81).

```text
yieldPerSecondUsdc = blendUnderlyingUsdc × (supplyApyPct / 100) / 31,536,000
```

The client stops estimating when offline or when a snapshot reaches 45 seconds old. The [vault calculation](contracts.md#settlement-and-claims) determines the final pot.

## Market lifecycle

| App status | Condition |
| --- | --- |
| Open | The contract reports `Open` and the current time precedes `cutoffTs`. |
| Settling | The contract still reports `Open` at or after `cutoffTs`. |
| Resolved | The contract records a final outcome and pot. |

The [client derives Settling](../web/src/lib/market.js#L47) so a round can stop accepting picks before the resolver can settle it. The [hosted scheduler](../server/src/live.mjs#L99) attempts price settlement starting 15 seconds after `expiryTs`. It prioritizes expired rounds, then creates missing 15-minute BTC and XLM markets. Each tick submits at most one operation. The resolver enforces the [price and event rules](contracts.md#price-markets).

## Wallet authorization

The [client](../web/src/lib/api.js#L144) routes actions by wallet type. The relay serializes transactions that use its Stellar account to avoid competing sequence numbers.

| Wallet | Authorization | Fee payer |
| --- | --- | --- |
| Passkey | A WebAuthn assertion authorizes a Soroban contract invocation. | Relay account |
| Freighter | The wallet signs the prepared transaction. | User’s Stellar account |
| Guest | The relay holds the guest key and signs for the active session. | Guest account |

### Passkey

1. [`/api/passkey/prepare`](../server/src/stellar.mjs#L384) simulates the operation and locates the wallet’s authorization entry. The relay sets the expiration ledger to the latest ledger plus 120.
2. The relay hashes the Soroban authorization preimage containing the network ID, nonce, expiration ledger and invocation tree. The [browser](../web/src/lib/webauthn.js) uses the resulting hash as the WebAuthn challenge.
3. [`/api/passkey/submit`](../server/src/stellar.mjs#L464) attaches the assertion to the stored authorization entry. The relay signs and submits the outer transaction.
4. The account’s [`__check_auth`](../contracts/safebet-passkey/src/lib.rs#L100) checks user presence, assertion type and challenge, then verifies the P-256 signature with Soroban’s `secp256r1_verify`.

A recorded passkey session shows a [60 USDC deposit](https://stellar.expert/explorer/testnet/tx/a25e1d597e868c15f55c90d0295ee1e76ed952da922b69cce13beb45d3a67cd1), a [pick on market #2](https://stellar.expert/explorer/testnet/tx/e9c13059517eeb12a44b1eba53c8e799db8c94ba95eca7deb5aafccd6dcd22b5) and a [60 USDC withdrawal](https://stellar.expert/explorer/testnet/tx/95769142e93a76c0167d8d32289baef440d11723b3061e53e54d13256cea8487).

### Freighter and guest accounts

The [Freighter handler](../server/src/api.mjs#L230) stores the hash of the prepared transaction. Submission requires a matching hash and source account. The guest path uses an [HttpOnly session cookie](../server/src/api.mjs#L179) that expires after 30 days. Signing out ends the session.

## Confirmation and recovery

The [pick review](../web/src/components/Markets.jsx#L515) submits a deposit only for the shortfall in available principal. Deposit and pick are separate transactions. If the cutoff passes after the deposit confirms, the funds remain in the vault.

The client sends `X-Hunch-Request-Id` on submissions. The relay rejects duplicate IDs with `409` while the first submission is pending or its receipt is stored.

If the response is lost, the client [polls for the receipt](../web/src/lib/api.js#L6) without resubmitting. The [receipt endpoint](../server/src/api.mjs#L274) returns `200` for a recorded result, `202` for an in-flight request and `404` when neither exists. Polling stops after a valid receipt, two `404` responses or one minute. A missing receipt alone does not establish transaction failure.

[Pending actions](../server/src/store.mjs#L177) expire after five minutes and are consumed on lookup. Confirmed receipts remain available for one hour.
