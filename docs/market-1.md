# BTC market #1

On December 30, 2026, Hunch settled a BTC price market with two tickets. The **No** ticket won the entire **0.0032314 USDC** prize. It accounted for 40% of the assigned USDC and 100% of the winning weight.

This example uses seeded accounts and test USDC. To inspect it without a wallet, search for `#1` in [Hunch](https://hunch.today/) or open the [saved market result](../web/public/docs/technical-overview/market-1.png).

## Ledger records

All times are UTC. The [resolver](contracts.md#price-markets) compares BTC against the target at expiry. The target stored in the creation record is `4824555821091547515` with 14 decimal places, approximately $48,245.56.

| Time | Operation | Result |
| --- | --- | --- |
| 20:49:52 | [Alice deposits](https://stellar.expert/explorer/testnet/tx/0e53cdb40551554c824a894ab3d27958f8987d6ee648d5e5cde49f5c6fb1d0a6) | The vault supplies 200 USDC to Blend. |
| 20:49:57 | [Bob deposits](https://stellar.expert/explorer/testnet/tx/b992fa782b8f53fe6f355fb6fa8b5f6735d89425a06af23d27e416cce9bd6947) | The vault supplies another 200 USDC. |
| 20:50:37 | [Create market](https://stellar.expert/explorer/testnet/tx/8ffda5d8c9d5f3e7be757715ac967ca0d7014109d08e268aaf868badff6d1e55) | Picks close at 21:02:33. The market expires at 21:05:33. |
| 20:51:02 | [Alice picks Yes](https://stellar.expert/explorer/testnet/tx/4338ed3dda6ae9b840fa40f783899a920b67f8eab9d961b8c03227510d77c73e) | The vault reserves 120 USDC with 691 seconds left. |
| 20:51:07 | [Bob picks No](https://stellar.expert/explorer/testnet/tx/a579a68ad40068940014523777c9e8f1a5a860bdd2f8a77665455517a0ddaf06) | The vault reserves 80 USDC with 686 seconds left. |
| 21:05:52 | [Resolve market](https://stellar.expert/explorer/testnet/tx/435494bd9e64f4496d31c1d51ddaa04997c2f601c226cb9d27b4a2165ef2e861) | BTC is below the target. Blend transfers 0.0032314 USDC to the vault. |
| 21:06:57 | [Bob claims ticket #2](https://stellar.expert/explorer/testnet/tx/53f909a0506f3ca63cb24a51ec01426ec18bf741f56e0aac5f8d59eafd3d2b9d) | Bob compounds the prize. The vault supplies 0.0032314 USDC back to Blend. |
| 21:07:02 | [Alice claims ticket #1](https://stellar.expert/explorer/testnet/tx/d4f8e45a252edca557cc1644b0f2e9dfc23984b94dae031659ff2fc7e19b505d) | Alice receives zero. Her principal stays unchanged. |

The two `place_pick` calls change vault allocations without transferring USDC. The [settlement record](https://horizon-testnet.stellar.org/transactions/435494bd9e64f4496d31c1d51ddaa04997c2f601c226cb9d27b4a2165ef2e861/operations) and [winning claim](https://horizon-testnet.stellar.org/transactions/53f909a0506f3ca63cb24a51ec01426ec18bf741f56e0aac5f8d59eafd3d2b9d/operations) show the two transfers of the prize in `_embedded.records[0].asset_balance_changes`.

## Check the payout

The [public snapshot](https://hunch.today/api/state) exposes the market’s final weights and pot. This query requires `curl` and `jq`.

```sh
curl -fsS https://hunch.today/api/state | jq '
  .markets[] | select(.id == 1) |
  {id, status, outcome, yesPowerUsdc, noPowerUsdc, yesWeight, noWeight, potUsdc}'
```

The [vault](contracts.md#ticket-weight) multiplies the amount in base units by the seconds remaining before cutoff. One USDC equals 10,000,000 base units.

| Ticket | Calculation | Weight |
| --- | --- | ---: |
| Yes | `120 × 10,000,000 × 691` | 829,200,000,000 |
| No | `80 × 10,000,000 × 686` | 548,800,000,000 |

The snapshot reports `outcome: false`, so `noWeight` is the denominator. Bob’s ticket accounts for all 548,800,000,000 units of winning weight. His [payout](contracts.md#settlement-and-claims) is 32,314 base units, or 0.0032314 USDC.

`potUsdc` records the original prize. It remains 0.0032314 after the claim. The vault tracks outstanding prizes across all markets in `stats.unclaimedPotsUsdc`.
