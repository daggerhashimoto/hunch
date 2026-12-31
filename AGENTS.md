# AGENTS.md

Repository guide for coding agents working on **Hunch** (`https://hunch.today/`), a lossless prediction market on Stellar Testnet. USDC deposits are supplied to Blend V2; winning predictions split the accrued interest while losing predictions preserve 100% of original deposits.

For deeper design and ledger detail, read the guides in [`docs/`](docs/):
- [`docs/architecture.md`](docs/architecture.md) — client, relay, wallet auth, snapshots, receipts
- [`docs/contracts.md`](docs/contracts.md) — vault accounting, weights, settlement, P2P tickets
- [`docs/development.md`](docs/development.md) — local setup, reproducible Wasm builds, test matrix
- [`docs/deployment.md`](docs/deployment.md) — Testnet addresses, Cloudflare Pages/Worker deploys, faucet ops
- [`docs/market-1.md`](docs/market-1.md) — worked ledger example and payout math

## Repository Layout

- `contracts/` — Rust Soroban workspace (`soroban-sdk 30.1.0`, target `wasm32v1-none`). The four crates keep their legacy `safebet-*` names (`safebet-vault`, `safebet-resolver`, `safebet-p2p`, `safebet-passkey`); do not rename them without an explicit migration plan.
- `artifacts/` — Checked-in release `.wasm` binaries and `SHA256SUMS` matching deployed Testnet contracts.
- `deployed-testnet.json` — Shared manifest of Stellar Testnet contract IDs, `passkeyWasmHash`, RPC/Horizon URLs, and relay/admin/seeded accounts.
- `server/` — Dual-runtime relay and snapshot indexer:
  - `server/src/` — Shared Fetch-based API handlers (`api.mjs`), snapshot/ledger readers (`snapshot.mjs`, `ledger.mjs`), Stellar RPC adapter (`stellar.mjs`), refresh/settlement loop (`live.mjs`), SQLite store (`store.mjs`), and local Node Express entry (`index.mjs`, `db.mjs`, `identity.mjs`).
  - `server/cloud/` — Cloudflare Worker + SQLite Durable Object entry (`worker.mjs`, `identity.mjs`) selected in `workerd` via `#identity` in `server/package.json`.
  - `server/tests/` — Isolated server unit tests (`reads.mjs`, `relay.mjs`), ledger comparison (`ledger-live.mjs`), and historical receipt verifier (`verify-receipts.mjs`).
- `web/` — React 19 + Vite 6 + Tailwind v4 client (`web/src/`), interactive user guide (`web/docs/`), standalone technical overview (`web/public/docs/technical-overview/index.html`), brand SVG/PNG generator (`web/scripts/brand.mjs`), Cloudflare Pages API proxy (`web/functions/api/[[path]].js`), and Playwright tests (`web/tests/`).
- `scripts/` — Testnet deployment, seeding, faucet top-up, E2E, and live release verification scripts.

## Setup and Commands

Run all commands from the repository root. Requires **Node.js 22.13+** (for `node:sqlite`) and **Rust 1.99.0 + Stellar CLI 30.0.1** when building contracts.

```sh
# Install dependencies
npm --prefix web ci
npm --prefix server ci

# Local full-stack server (builds web/dist + serves app, docs, and /api on :4001)
npm start

# Local hot-reload (two terminals; Vite on :5173 proxies /api -> :4001)
npm run server
npm run web

# Docs-only preview (no relay secret or wallet required; open http://127.0.0.1:5173/docs/)
npm run web
```

### Safe Verification Checks (No Onchain Writes)

Run the checks relevant to your change before finishing:

```sh
npm run build                          # Vite app + docs build + asset headers
npm --prefix server test               # Isolated server reads, relay recovery, trustline/failure cases
npm --prefix web test                  # Production UI flows with mocked API & virtual WebAuthn in Chromium
npm run contracts:test                 # Rust Soroban contract tests on isolated host
shasum -a 256 -c artifacts/SHA256SUMS  # Verify checked-in Wasm checksums
```

Additional read-only checks against a running server or hosted release:
- `npm --prefix web run test:live` — Public UI checks on desktop Chromium and mobile WebKit (set `HUNCH_ORIGIN=https://hunch.today` for production).
- `npm --prefix server run test:ledger` — Compares batched ledger reads against direct simulations (requires local relay identity).
- `HUNCH_ORIGIN=https://hunch.today npm run verify:release` — Verifies deployed static assets, headers, relay identity, contracts, prices, faucet balance, and SSE stream.

### Onchain Commands (Do Not Run Unless Explicitly Requested)

These submit live transactions on Stellar Testnet and consume faucet USDC/XLM:
- `npm --prefix web run test:live -- --wallets`
- `npm --prefix web run test:exchange -- --wallets`
- `npm run verify:e2e`
- `scripts/deploy-testnet.sh`, `scripts/seed-testnet.sh`, `scripts/seed-whale-tvl.mjs`, `scripts/topup-whale-tvl.mjs`, `scripts/topup-faucet.sh`

## Critical Invariants and Gotchas

1. **Keep `server/src/` compatible with both Node.js and Cloudflare Workers (`workerd`).**
   - Shared modules (`api.mjs`, `live.mjs`, `snapshot.mjs`, `ledger.mjs`, `stellar.mjs`, `store.mjs`) run inside the Cloudflare Durable Object (`server/cloud/worker.mjs`) as well as local Express (`server/src/index.mjs`).
   - Load relay credentials only through `#identity` (resolved via `server/package.json` `imports`). Do not add Node-only filesystem or `child_process` calls to shared request handlers.
   - Keep `server/src/api.mjs` returning standard Web `Response` objects.

2. **Respect Soroban cross-contract and accounting invariants.**
   - **No reentrancy:** `safebet-vault::withdraw` calls `safebet-p2p::try_auto_fill_for_vault`, which pays escrowed USDC and returns `Option<Address>` without calling back into the vault; the vault updates ownership and power itself.
   - **Fixed-point scales:** USDC uses 7 decimals (`1e7`), Blend `b_rate` uses 12 (`1e12`), and Reflector SEP-40 prices use 14 (`1e14`). Preserve integer precision by passing weights as decimal strings across JSON.
   - **Solvent prize accounting:** `dust_buffer` is always excluded from distributable yield; `UnclaimedPots` tracks reserved USDC withdrawn from Blend for settled markets.
   - **Contract reproducibility:** Any contract change requires rebuilding with Rust `1.99.0` + Stellar CLI `30.0.1` (`cd contracts && stellar contract build --locked`), updating `artifacts/*.wasm` and `artifacts/SHA256SUMS`, and only updating `deployed-testnet.json` when actually redeploying.

3. **Relay concurrency, caching, and idempotency.**
   - All transactions signed by the relay account must go through the serialized relayer queue so Stellar sequence numbers never collide.
   - Confirmed writes must bump the snapshot revision counter so older in-flight snapshot reads cannot overwrite newer state.
   - Cache a resolved market only when its P2P order book is empty (open bids can still be cancelled after settlement).
   - Write endpoints rely on UUIDv4 `X-Hunch-Request-Id` deduplication (`409` on duplicates) and `/api/receipt/:id` polling for recovery.

4. **Shared Testnet and secrets discipline.**
   - Local `npm start` / `npm run server` connects to the same Testnet contracts as production; keep `SAFEBET_AUTO_RESOLVE` unset locally unless intentionally testing automated settlement.
   - Local server reads `RELAYER_SECRET` from env first, falling back to Stellar CLI identity `safebet-admin`. Hosted Worker validates that `RELAYER_SECRET` derives `accounts.relayer` in `deployed-testnet.json`.
   - Never log, commit, or bundle `RELAYER_SECRET`, `.dev.vars`, `server/data/safebet.sqlite`, or `~/.config/stellar/identity/` keys into `web/dist/` or git.
   - Passkeys (`secp256r1`) and guest session cookies (`__Host-hunch-guest` in prod, `hunch-guest` locally) are hostname-scoped—use a consistent hostname during local testing.

5. **Web, docs, and brand conventions.**
   - Keep user-facing UI and `web/docs/` copy in plain consumer language (no DeFi jargon such as bTokens, PT/YT, or yield tokenization).
   - Every article in `web/docs/` must have an `<h1>`, a `<p class="lead">`, a unique `id` on every `<h2>`, and an entry in `web/docs/chapters.js`.
   - `web/public/docs/technical-overview/index.html` is standalone HTML and must be updated separately from `docs/*.md`.
   - Brand SVGs and social PNGs derive from `web/src/lib/brand.js` via `web/scripts/brand.mjs` (`npm --prefix web run brand`).
   - Do not commit scratch captures or backups under `.impeccable/` or `output/` (both are gitignored).

## Deployment and Git Conventions

- **Commits:** Use Conventional Commits (`feat:`, `fix:`, `docs:`, `style:`, `chore:`) with clear imperative summaries.
- **Hosted deploys** (only when asked):
  - Web & public docs (changes to `README.md` or `docs/*.md` need no deploy):
    ```sh
    npm run build
    (cd web && npx wrangler@4.177.0 pages deploy dist --project-name hunch-today --branch main)
    ```
  - Relay Worker:
    ```sh
    (cd server && npx wrangler@4.177.0 deploy --keep-vars)
    ```
  - Always follow hosted deploys with `HUNCH_ORIGIN=https://hunch.today npm run verify:release`.
