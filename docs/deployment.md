# Deployment

## Contract addresses

The [demo](https://hunch.today/docs/contracts/#data) runs on Stellar Testnet. Its deposit totals include [seeded balances](../scripts/seed-whale-tvl.mjs). Test USDC has no cash value.

The [module registration](https://stellar.expert/explorer/testnet/tx/c7c5dc467f1b64a7ad609ce8963ef41cf05fa71a8111f4ae3a0cefd00500f089) connects the vault to the resolver and exchange. Each passkey wallet has a separate contract address. The [public contract directory](https://hunch.today/docs/contracts/) lists the shared addresses.

| Contract source | Responsibility | Stellar Expert | Creation ledger |
| --- | --- | --- | ---: |
| [Vault](../contracts/safebet-vault/src/lib.rs) | Supplies USDC to Blend, accounts for principal, issues tickets and pays claims | [`CDV6…XVUH`](https://stellar.expert/explorer/testnet/contract/CDV6YK2KG7Y7UW4I262KCV2V2SEAHGLS4M45ME6ZLQ4ECMFKPYFLXVUH) | [6,528,015](https://stellar.expert/explorer/testnet/tx/6ec933da67cb3ff6539f41d48da88769170dd357f38b46a349237ceb6bbb9a7b) |
| [Resolver](../contracts/safebet-resolver/src/lib.rs) | Reads Reflector prices and manages bonded event outcomes | [`CAYY…I3R6`](https://stellar.expert/explorer/testnet/contract/CAYY4C7JAJRR2DSBAWLR4WD45QTLLNG2W3YMYVDHXTQB224RKYNFI3R6) | [6,528,017](https://stellar.expert/explorer/testnet/tx/39a913319078748ad19b8deb9eaf0fcc383474e97ab45de22dd9641e7a574eed) |
| [Exchange](../contracts/safebet-p2p/src/lib.rs) | Matches asks and escrowed bids against ticket ownership | [`CAZJ…KRFE`](https://stellar.expert/explorer/testnet/contract/CAZJVKCDCC4TIAFLW2ZC7DGECHDU6UNL4WLPKYVXEMWP4TXDOYXUKRFE) | [6,528,019](https://stellar.expert/explorer/testnet/tx/50f60c25cbe7411ccbc892542cf3ff31b0a293b7597da9b76d2ce121472ddcc4) |
| [Passkey account](../contracts/safebet-passkey/src/lib.rs) | Verifies WebAuthn assertions in Soroban’s `__check_auth` | [Example wallet](https://stellar.expert/explorer/testnet/contract/CADEO2KAIZ5VUMHOWCTZW6CFTPISOVBOKS2GGZN5R33EHFDZPWJAZX4Y) | [6,528,178](https://stellar.expert/explorer/testnet/tx/6766af1c7331e092d04c6b8861dab71c43237bb1fb97ab50c6f77674625961ca) |

The [deployment manifest](../deployed-testnet.json) lists the addresses and passkey Wasm hash. The vault uses the [USDC Stellar Asset Contract](https://stellar.expert/explorer/testnet/contract/CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU) and [Blend V2 pool](https://stellar.expert/explorer/testnet/contract/CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF). The resolver reads the [Reflector SEP-40 feed](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63).

## Verify the deployed code

1. [Build the contracts](development.md#build-the-contracts) and compare the binaries with the [release artifacts](../artifacts/).
2. Open the creation ledger link for a contract in the table above. Compare the executable’s Wasm hash in the create-contract operation with the corresponding entry in [SHA256SUMS](../artifacts/SHA256SUMS).
3. Compare the shared addresses with [`GET /api/health`](https://hunch.today/api/health). For passkey wallets, compare the code hash with `passkeyWasmHash` in the [public snapshot](architecture.md#snapshot-fields).

## Deploy new contracts

The [deployment script](../scripts/deploy-testnet.sh) creates and funds identities, borrows test USDC, deploys the contracts, registers the modules, seeds the vault and rewrites the manifest. It submits transactions to the shared network. The [seed scripts](../scripts/) also write to the ledger.

## Hosted release

[Cloudflare Pages](../web/wrangler.jsonc) serves the site and binds the [Hunch Durable Object](../server/cloud/worker.mjs) through a [Pages Function](../web/functions/api/%5B%5Bpath%5D%5D.js). The [Worker](../server/wrangler.jsonc) owns the SQLite database, alarm and relay identity. It verifies that the public key derived from its `RELAYER_SECRET` matches `accounts.relayer` in the manifest. The first API request schedules the alarm.

### Web app and public docs

Run these commands from the repository root with Wrangler authenticated to the project account. Changes to the root README or Markdown files in `docs/` require no deployment.

```sh
npm run build
(cd web && npx wrangler@4.177.0 pages deploy dist --project-name hunch-today --branch main)
```

### Relay

```sh
(cd server && npx wrangler@4.177.0 deploy --keep-vars)
```

Keep admin keys and database files out of the Pages build. Passkeys and guest sessions are scoped to their hostname.

### Release checks

```sh
HUNCH_ORIGIN=https://hunch.today npm run verify:release
```

The [release check](../scripts/verify-release.mjs) compares the deployed files with `web/dist/` and checks headers, relay identity, contract addresses, prices, faucet balance and a fresh stream update. Set `HUNCH_VERSION` to check the Worker version against `X-Hunch-Relay-Version`. An existing object can finish an earlier request before adopting a new version.

## Faucet capacity

Each new guest or passkey wallet uses 250 test USDC. Creating a guest also uses 5 test XLM for its account. Read `/api/user/<accounts.relayer>` on the hosted origin to inspect the remaining balance. Check reserve utilization before any refill.

The [refill script](../scripts/topup-faucet.sh) creates funded borrowers, supplies XLM collateral and borrows 400 test USDC per account. `RELAYER_KEY_NAME=hunch-pages-testnet bash scripts/topup-faucet.sh 1` targets the existing CLI identity with one borrower. Confirm its public address matches the hosted relay before using it.
