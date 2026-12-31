# Soroban contracts

The [Rust workspace](../contracts/Cargo.toml) contains four contracts built with Soroban SDK 30.1.0. The vault, resolver and exchange are shared. Each passkey wallet has its own account contract.

| Contract | State | Tests |
| --- | --- | --- |
| [Vault](../contracts/safebet-vault/src/lib.rs) | Principal, allocations, markets, tickets and claim balances | [Payouts and principal](../contracts/safebet-vault/src/test.rs#L158) |
| [Resolver](../contracts/safebet-resolver/src/lib.rs) | Price targets, recorded quotes, event proposals and disputes | [Price resolution](../contracts/safebet-resolver/src/test.rs#L97) and [bond distribution](../contracts/safebet-resolver/src/test.rs#L148) |
| [Exchange](../contracts/safebet-p2p/src/lib.rs) | Listings, bids and escrowed USDC | [Sales and bid matching](../contracts/safebet-p2p/src/test.rs#L77) |
| [Passkey account](../contracts/safebet-passkey/src/lib.rs) | Credential ID and P-256 public key | [WebAuthn assertions](../contracts/safebet-passkey/src/test.rs#L55) |

See [deployment addresses](deployment.md#contract-addresses), [Wasm builds](development.md#build-the-contracts) and the [wallet authorization flow](architecture.md#wallet-authorization).

## Deposits

[`deposit`](../contracts/safebet-vault/src/lib.rs#L358) requires the depositor’s authorization. The vault receives USDC, [authorizes a transfer to Blend V2](../contracts/safebet-vault/src/lib.rs#L1086) and submits a supply request under its own address. The transfer, supply and principal updates share one Soroban invocation. If the supply fails, the invocation rolls back.

The vault maintains one Blend supply position and a separate `UserVault` for each depositor. Depositors pool the interest they would otherwise earn individually. Deposits and compounded winnings increase principal. Losing a prediction leaves principal unchanged. Withdrawals depend on the vault and on available liquidity in Blend.

## Ticket weight

[`place_pick`](../contracts/safebet-vault/src/lib.rs#L458) first releases allocations from resolved rounds. It requires an open market, a ledger timestamp strictly before cutoff and a positive amount within the user’s available balance.

```text
available = principal − allocated_power
weight    = power_amount × (cutoff_ts − ledger_timestamp)
```

Placing a pick increases `allocated_power` and records a [ticket](../contracts/safebet-vault/src/lib.rs#L174). The USDC stays in Blend. The ticket’s weight stays fixed.

The market board reports each side’s share of assigned USDC. Payouts depend on the weights of winning tickets. In the [calculator example](https://hunch.today/docs/prize-pool/#calculator), two winners assign 50 USDC each. With 600 and 300 seconds left, they split a 12 USDC prize 8 to 4. The [time-weighting test](../contracts/safebet-vault/src/test.rs#L217) covers unequal entry times.

## Settlement and claims

The vault [reads its supply balance](../contracts/safebet-vault/src/lib.rs#L1053) at the USDC reserve index. USDC amounts use seven decimal places. Blend’s `b_rate` uses twelve. The [initial 2 USDC buffer](https://stellar.expert/explorer/testnet/tx/e08d95fb1e6b3197abe7bb39b96d4398a271c280795a945dd22a7be1485e8e10) covers rounding differences and is excluded from prizes.

```text
underlying = floor(supplied_b_tokens × b_rate / 10^12)
surplus    = max(0, underlying − total_principal − dust_buffer)
pot        = surplus if winning_weight > 0, otherwise 0
```

All markets share the surplus. [`settle_market`](../contracts/safebet-vault/src/lib.rs#L780) withdraws it from Blend for the next market that settles with winning weight. The call records `market.pot_usdc`, increases `UnclaimedPots` and marks the market resolved. Reserved prizes sit in the vault, outside the Blend balance used for the next settlement.

A round without winners leaves the interest in Blend. A round with winners can pay zero if a preceding settlement exhausted the surplus.

[`claim_ticket`](../contracts/safebet-vault/src/lib.rs#L844) requires the current owner, a resolved market and an unclaimed ticket. The vault rounds each winning ticket’s share down to a whole USDC base unit.

```text
payout = floor(market.pot_usdc × ticket.weight / winning_weight)
```

Inactive and losing tickets pay zero. The vault deducts each payout from `UnclaimedPots`. Rounding down can leave a remainder. A direct claim transfers USDC to the owner. Compounding supplies the payout to Blend and increases the owner’s principal and `TotalPrincipal`.

See [BTC market #1](market-1.md) for the ledger records and a payout calculation.

## Price markets

[`create_price_market`](../contracts/safebet-resolver/src/lib.rs#L194) requires creator authorization, a positive target and a Reflector quote for the symbol. The [SOL market creation record](https://stellar.expert/explorer/testnet/tx/b9f0db1753cfc5b579bb2288967c12fbcf9954114ddb8c34bcd5a8a0567f97f6) shows the arguments.

Anyone can call [`resolve_price_market`](../contracts/safebet-resolver/src/lib.rs#L248) at or after expiry.

1. Request `price(asset, expiry_ts)` from Reflector.
2. If unavailable, use `lastprice` when its timestamp is at least `expiry_ts − 900`. The fallback can return a quote after expiry. A missing or older quote leaves the market unresolved.
3. Compare the 14-decimal price with the stored target. “At least” uses `>=` and “below” uses `<`. The comparison uses one observation, independent of the rounded text in the question.
4. Call `vault.settle_market`, store the observed price and emit `PriceMarketResolved`.

## Event markets

The [admin sets the bond and dispute window](../contracts/safebet-resolver/src/lib.rs#L311) when creating the market.

| Transition | Condition | Bond movement |
| --- | --- | --- |
| [Propose](../contracts/safebet-resolver/src/lib.rs#L357) | Expiry reached, no proposal yet | The proposer escrows the configured bond in USDC. |
| [Dispute](../contracts/safebet-resolver/src/lib.rs#L401) | Proposal active, window still open | The challenger matches the bond. |
| [Finalize](../contracts/safebet-resolver/src/lib.rs#L441) | Window closed without a dispute | Anyone can finalize. The proposer receives the bond back. |
| [Adjudicate](../contracts/safebet-resolver/src/lib.rs#L483) | Disputed, arbiter authorized | The arbiter chooses the outcome. The winning party receives both bonds. |

The vault [accepts settlement](../contracts/safebet-vault/src/lib.rs#L786) from the configured resolver or the admin. The admin can settle directly and [replace the resolver and exchange](../contracts/safebet-vault/src/lib.rs#L325). The [deployment script](../scripts/deploy-testnet.sh) assigns the same account to the admin and arbiter roles.

## Ticket transfers and withdrawals

A ticket’s `owner` holds the claim. Its optional `staker` supplies the allocation. Initially both are the depositor. A [transfer](../contracts/safebet-vault/src/lib.rs#L728) changes the owner, clears the staker and frees the allocation without changing ticket weight. The buyer acquires the prize rights only and can lose the full purchase price.

- **Listings.** A buyer pays the seller from their wallet. See the [1 USDC listing](https://stellar.expert/explorer/testnet/tx/1b5a1cd80e76cc1dd65d56630a38d11545c486972fd6daedd3a7cc57410bd661) and [purchase of ticket #6](https://stellar.expert/explorer/testnet/tx/f39ad7da655951f420e0ba1941f695a7ba4412f9e3c3242d759b1961a5a99939).
- **Bids.** [`place_bid`](../contracts/safebet-p2p/src/lib.rs#L249) escrows an offer for a market, side and minimum weight. The bidder can [cancel an unfilled bid](../contracts/safebet-p2p/src/lib.rs#L300) even after settlement.
- **Trading cutoff.** The [client](../web/src/components/Tickets.jsx#L97) stops offering trades at expiry. The vault checks for `Open` status when transferring ownership.

[`withdraw`](../contracts/safebet-vault/src/lib.rs#L573) releases resolved allocations while preserving unclaimed prizes. If idle principal is insufficient, the vault processes whole open tickets until it frees enough.

For each ticket the [exchange hook](../contracts/safebet-p2p/src/lib.rs#L390) pays the highest eligible standing bid, even below the listing price, and returns the buyer’s address to the vault. Without a match, the vault closes the ticket and subtracts its power and weight from the market. The [withdrawal test](../contracts/safebet-vault/src/test.rs#L261) checks the remaining claim and market weights.
