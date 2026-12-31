# Hunch development and operations

[Protocol and worked example](../README.md) · [User guides](https://hunch.today/docs/) · [Deployment manifest](../deployed-testnet.json)

The demo uses Stellar Testnet. Test tokens have no cash value. You can inspect the [public state](https://hunch.today/api/state), read the source and build the client and contracts without a signing key.

## Local setup

Use Node.js 22.13 or newer for the [SQLite server](../server/src/db.mjs). Install the web and server dependencies from their lockfiles. The root package delegates to these two packages.

```sh
npm --prefix web ci
npm --prefix server ci
```

For docs editing, run `npm run web` and open [the Vite docs preview](http://127.0.0.1:5173/docs/). Navigation, search, the calculator and the example outcome switch work without the API.

For the full app, supply a funded Stellar Testnet account through `RELAYER_SECRET` in the server environment. The [local identity loader](../server/src/identity.mjs) otherwise looks up the Stellar CLI identity `safebet-admin`. Keep keys out of the browser, source control and Pages builds. The relay uses XLM to pay fees and needs test USDC for new wallets.

```sh
npm start
```

Open [localhost:4001](http://localhost:4001/). Express serves the built app, docs and `/api` from one origin. For hot reload, run `npm run server` and `npm run web` in separate terminals. Vite proxies `/api` to port 4001. Use a consistent hostname for passkeys and guest cookies.

The local server writes `server/data/safebet.sqlite`. Starting it does not create an isolated chain. The configured contracts are shared with the hosted deployment. The [local refresh loop](../server/src/index.mjs) leaves automatic settlement to the hosted relay by default. Setting `SAFEBET_AUTO_RESOLVE=1` enables writes for settlement and market creation.

## Contracts and deployment identity

Build with [the pinned versions and comparison commands](../README.md#contracts) from the repository root. The CLI reads [the Rust workspace](../contracts/Cargo.toml) and emits optimized Wasm under `contracts/target/wasm32v1-none/release/`. The [checksums](../artifacts/SHA256SUMS) identify the binaries from the original deployment.

To trace a build to a ledger record, follow a creation ledger in the [contracts table](../README.md#four-soroban-contracts). In the create-contract operation, compare the executable’s Wasm hash with the matching digest in `SHA256SUMS`. A contract address identifies an instance. The hash identifies its code. Many passkey addresses can use the same code.

| Value | Source | Interpretation |
| --- | --- | --- |
| `contracts` | [Manifest](../deployed-testnet.json) and [GET /api/health](https://hunch.today/api/health) | Contract IDs for the shared deployment and its integrations |
| `passkeyWasmHash` | [GET /api/state](https://hunch.today/api/state) | Code used to instantiate each new passkey wallet |
| `stats.accruedYieldUsdc` | [Vault stats](../contracts/safebet-vault/src/lib.rs#L973) | Available surplus in Blend, before the next settlement |
| `stats.unclaimedPotsUsdc` | [Vault settlement](../contracts/safebet-vault/src/lib.rs#L780) | USDC already reserved outside Blend for settled markets, less payouts |
| `markets[].potUsdc` | [Market projection](../server/src/stellar.mjs#L670) | Original pot for this round. Individual claims do not decrement this value |
| `markets[].yesWeight`, `noWeight` | Same projection | Decimal strings preserving integer precision. Amounts in `*Usdc` fields are display units |
| `updatedAt`, `cutoffTs`, `expiryTs` | [Snapshot](../server/src/snapshot.mjs) | Snapshot time is in milliseconds. Contract times are in Unix seconds |

The [deployment script](../scripts/deploy-testnet.sh) creates and funds identities, borrows test USDC, deploys contracts, registers modules, seeds the vault and rewrites the manifest. It changes network state. An app or docs update needs none of those steps. The [seed scripts](../scripts/) also write to the ledger. Seeded balances and example participants are demo data.

## Editing the site

- Edit articles in [web/docs](../web/docs/). Each needs an `h1`, a `p.lead` and a unique `id` on each `h2`. Register new articles in [chapters.js](../web/docs/chapters.js) for navigation and the Vite build. [layout.mjs](../web/docs/layout.mjs) expands the contract names and links from the deployment manifest.
- The [wordmark](../web/public/hunch.svg) and [mark](../web/public/mark.svg) come from vector paths in [brand.js](../web/src/lib/brand.js). Edit the [renderer](../web/scripts/brand.mjs) before regenerating the [social preview](../web/public/hunch-social.png). With Playwright Chromium installed, run `npm --prefix web run brand`. Add `-- --kit` to generate the offline gallery in `output/hunch/brand/index.html`.
- Run `npm run build` to generate the application, articles, shared assets and cache headers together under `web/dist/`. Preview the resulting guides with `npm --prefix web run preview` at [localhost:4173/docs](http://localhost:4173/docs/).

## Checks by side effect

Run commands from the repository root. Browser checks require the relevant Playwright binaries. Install them from `web/` with `npx playwright install chromium webkit`.

| Scope | Command | What it exercises |
| --- | --- | --- |
| Local build | `npm run build` | Vite entry points, docs generation and asset cache rules |
| Local checksums | `shasum -a 256 -c artifacts/SHA256SUMS` | Integrity of the four checked-in binaries |
| Isolated host | `npm run contracts:test` | Rust contract tests with the Soroban test host and local substitutes for external contracts |
| Isolated server | `npm --prefix server test` | Wallet and order reads, missing trustlines, relay recovery and partial failures |
| Browser fixtures | `npm --prefix web test` | Production UI with intercepted API calls and a virtual authenticator in Chromium |
| Hosted reads | `npm --prefix web run test:live` | Public screens on desktop Chromium and mobile WebKit without creating wallets |
| Ledger reads | `npm --prefix server run test:ledger` | Batched ledger entries compared with direct read simulations. Requires a local relay identity |
| Recorded receipts | `npm run verify:receipts -- path/to/receipts.jsonl` | Fetches historical records and compares arguments, hashes, ledger numbers and results |

For WebKit fixtures, run `(cd web && ENGINE=webkit node tests/flows.mjs)` after a build. `EXTENDED=1` selects eight viewport sizes per engine and `SHOTS` sets a capture directory. The public browser check defaults to the local server. Set `HUNCH_ORIGIN=https://hunch.today` to inspect the hosted release.

### Commands that sign and submit

These optional suites create accounts or change balances on the shared network. They are separate from building or reading the demo.

- `npm --prefix web run test:live -- --wallets` creates a guest and a passkey account, draws 500 test USDC in total, makes deposits and withdrawals, and checks wallet recovery.
- `npm --prefix web run test:exchange -- --wallets` draws another 500 test USDC. It opens an ETH market, places orders and waits for settlement. It uses a virtual passkey and a Freighter-compatible test signer. `--unwind` adds a second market. `--mobile-passkey` switches the seller to mobile Chromium and the buyer to desktop WebKit.
- `npm run verify:e2e` runs the [live API scenario](../scripts/verify-e2e.mjs) against the local API by default. It creates funded wallets and submits contract calls.

Browser runs store receipts under `output/testnet/`. Pass a matching `settlements.jsonl` as a second argument to `verify:receipts` when available. The [verifier](../server/tests/verify-receipts.mjs) needs the records to remain available through Stellar RPC.

## Hosted release

[Cloudflare Pages](../web/wrangler.jsonc) serves the site and binds the [Hunch Durable Object](../server/cloud/worker.mjs) through a [Pages Function](../web/functions/api/%5B%5Bpath%5D%5D.js). The [Worker](../server/wrangler.jsonc) owns the SQLite database, alarm and relay identity. It verifies that the public key derived from its `RELAYER_SECRET` matches `accounts.relayer` in the manifest. The first API request schedules the alarm.

For an authorized web release to the existing project, authenticate Wrangler with the project account and run the following from the root. A docs-only change goes through the same Pages build.

```sh
npm run build
(cd web && npx wrangler@4.177.0 pages deploy dist --project-name hunch-today --branch main)
```

For a separate relay release, use `(cd server && npx wrangler@4.177.0 deploy --keep-vars)`. Keep admin keys and database files off Pages. Guest access depends on a 30-day HttpOnly session cookie. Signing out ends that session. The two production hostnames have separate sessions and passkeys.

After publishing, `HUNCH_ORIGIN=https://hunch.today npm run verify:release` compares the deployed files with `web/dist/` and checks headers, relay identity, contract addresses, prices, faucet balance and a fresh stream update. Set `HUNCH_VERSION` to check the Worker version against `X-Hunch-Relay-Version`. An existing object can finish an earlier request before adopting a new version.

### Faucet capacity

Each new guest or passkey wallet uses 250 test USDC. Creating a guest also uses 5 test XLM for its account. Read `/api/user/<accounts.relayer>` on the hosted origin to inspect the remaining balance. Check reserve utilization before any refill.

The [refill script](../scripts/topup-faucet.sh) creates funded borrowers, supplies XLM collateral and borrows 400 test USDC per account. `RELAYER_KEY_NAME=hunch-pages-testnet bash scripts/topup-faucet.sh 1` targets the existing CLI identity with one borrower. Confirm its public address matches the hosted relay before using it.
