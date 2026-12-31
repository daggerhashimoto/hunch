# Development

## Local setup

Use Node.js 22.13 or later for the [SQLite server](../server/src/db.mjs). Run commands from the repository root.

```sh
npm --prefix web ci
npm --prefix server ci
```

### Relay account

The server needs a funded Stellar Testnet account. Set `RELAYER_SECRET` in the server environment or configure a Stellar CLI identity named `safebet-admin`. The [identity loader](../server/src/identity.mjs) checks the environment first. The relay uses XLM for fees and test USDC to fund new wallets. Keep the secret out of the web build and source control.

```sh
npm start
```

Open [localhost:4001](http://localhost:4001/). Express serves the built app, docs and `/api` from one origin. For hot reload, run `npm run server` and `npm run web` in separate terminals. Vite proxies `/api` to port 4001. Use a consistent hostname for passkeys and guest cookies.

The local server stores data in `server/data/safebet.sqlite` and connects to the [same contracts as the hosted app](deployment.md#contract-addresses). The [local refresh loop](../server/src/index.mjs) leaves settlement to the hosted relay by default. Setting `SAFEBET_AUTO_RESOLVE=1` enables automatic settlement and market creation on the shared network.

## Docs preview

The [user guide](https://hunch.today/docs/), search and calculator run without an API server, wallet or relay key.

```sh
npm --prefix web ci
npm run web
```

Open [127.0.0.1:5173/docs](http://127.0.0.1:5173/docs/). To preview the production build at [localhost:4173/docs](http://localhost:4173/docs/), run the following commands.

```sh
npm run build
npm --prefix web run preview
```

## Website source

- Edit articles in [web/docs](../web/docs/). Each needs an `h1`, a `p.lead` and a unique `id` on each `h2`. Register new articles in [chapters.js](../web/docs/chapters.js) for navigation and the Vite build. [layout.mjs](../web/docs/layout.mjs) expands the contract names and links from the deployment manifest.
- The [public technical overview](../web/public/docs/technical-overview/index.html) is a standalone HTML file. Edit it separately from the repository guides in `docs/`.
- The [wordmark](../web/public/hunch.svg) and [mark](../web/public/mark.svg) come from vector paths in [brand.js](../web/src/lib/brand.js). Edit the [renderer](../web/scripts/brand.mjs) before regenerating the [social preview](../web/public/hunch-social.png). With Playwright Chromium installed, run `npm --prefix web run brand`. Add `-- --kit` to generate the offline gallery in `output/hunch/brand/index.html`.

## Build the contracts

The [release artifacts](../artifacts/) were built with Rust 1.99.0, Stellar CLI 30.0.1 and the committed [Cargo lockfile](../contracts/Cargo.lock). To reproduce the build, use those versions and compare all four Wasm files byte for byte.

```sh
rustup target add wasm32v1-none
(cd contracts && stellar contract build --locked)
shasum -a 256 -c artifacts/SHA256SUMS
for file in artifacts/*.wasm; do
  cmp "$file" "contracts/target/wasm32v1-none/release/${file##*/}" || exit 1
done
```

The checksum command checks the committed files against [SHA256SUMS](../artifacts/SHA256SUMS). The loop compares each file with the local build. See [deployment verification](deployment.md#verify-the-deployed-code) to match the hashes to the creation records.

## Tests and checks

Run commands from the repository root. Browser checks require the relevant Playwright binaries. Install them from `web/` with `npx playwright install chromium webkit`.

| Scope | Command | What it exercises |
| --- | --- | --- |
| Local build | `npm run build` | Vite entry points, docs generation and asset cache rules |
| Local checksums | `shasum -a 256 -c artifacts/SHA256SUMS` | Integrity of the four checked-in binaries |
| Isolated host | `npm run contracts:test` | Rust contract tests with the Soroban test host and local substitutes for external contracts |
| Isolated server | `npm --prefix server test` | Wallet and order reads, missing trustlines, relay recovery and partial failures |
| Browser fixtures | `npm --prefix web test` | Production UI with intercepted API calls and a virtual authenticator in Chromium |
| Browser reads | `npm --prefix web run test:live` | Public screens on desktop Chromium and mobile WebKit without creating wallets |
| Ledger reads | `npm --prefix server run test:ledger` | Batched ledger entries compared with direct read simulations. Requires a local relay identity |
| Recorded receipts | `npm run verify:receipts -- path/to/receipts.jsonl` | Fetches historical records and compares arguments, hashes, ledger numbers and results |

For WebKit fixtures, run `(cd web && ENGINE=webkit node tests/flows.mjs)` after a build. `EXTENDED=1` selects eight viewport sizes per engine and `SHOTS` sets a capture directory. `test:live` defaults to the local server. Set `HUNCH_ORIGIN=https://hunch.today` to inspect the hosted release.

### Commands that sign and submit

These commands create accounts or change balances on the shared network. They run only when invoked explicitly.

- `npm --prefix web run test:live -- --wallets` creates a guest and a passkey account, draws 500 test USDC in total, makes deposits and withdrawals, and checks wallet recovery.
- `npm --prefix web run test:exchange -- --wallets` draws another 500 test USDC. It opens an ETH market, places orders and waits for settlement. It uses a virtual passkey and a Freighter-compatible test signer. `--unwind` adds a second market. `--mobile-passkey` switches the seller to mobile Chromium and the buyer to desktop WebKit.
- `npm run verify:e2e` runs the [live API scenario](../scripts/verify-e2e.mjs) against the local API by default. It creates funded wallets and submits contract calls.

Browser runs store receipts under `output/testnet/`. Pass a matching `settlements.jsonl` as a second argument to `verify:receipts` when available. The [verifier](../server/tests/verify-receipts.mjs) needs the records to remain available through Stellar RPC.
