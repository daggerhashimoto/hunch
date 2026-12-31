# Hunch

[![Hunch – Predictions on Stellar Testnet](web/public/hunch-social.png)](https://hunch.today/)

[Hunch](https://hunch.today/) is a prediction market on Stellar Testnet. Make a pick with test USDC. When you’re right, you share the interest earned by the pool. Test tokens have no cash value.

## How it works

1. **Connect a wallet.** Create a passkey, join as a guest or connect Freighter. New passkey and guest wallets start with 250 test USDC.
2. **Deposit test USDC.** The Hunch vault supplies deposits to Blend V2. The interest funds a shared prize.
3. **Pick a side.** Choose a price or event and assign USDC before the cutoff. Your share depends on the amount and how early you picked. Assigned USDC stays in the vault.
4. **Collect the result.** Reflector SEP-40 prices settle price markets. A bonded resolver settles events. Correct picks split the round’s prize. A wrong pick earns no prize.
5. **Trade or withdraw.** A sale transfers the prize rights. Buyers spend wallet funds and can lose the purchase price. Withdrawing your full deposit can sell or close active picks. Withdrawals depend on contract and pool availability.

## Hunch Docs

Run `npm run web` and open `/docs/` on the local URL Vite prints. The guides, search and prize calculator work without a wallet or a running API. With the full app running, open [the local docs](http://localhost:4001/docs/).

Edit an article in [web/docs](web/docs/). Each article uses an `h1`, a short `p.lead` introduction and an `id` for each `h2`. Add new pages to [chapters.js](web/docs/chapters.js) to include them in navigation and the build. Contract links use the addresses in [deployed-testnet.json](deployed-testnet.json).

`npm run build` produces the app and documentation together in `web/dist`. Keep the shared assets and the `docs` directory together when deploying.

## Brand assets

The [wordmark](web/public/hunch.svg) and [mark](web/public/mark.svg) use original vector outlines in [brand.js](web/src/lib/brand.js). Run `npm --prefix web run brand` with Playwright Chromium installed to regenerate the browser icons and social preview.

Run `npm --prefix web run brand -- --kit` to generate the full kit. Open `output/hunch/brand/index.html` to preview and download the logos, domain lettering, avatars, banners and app icons. The gallery works offline as a single file.

The production hostname is `https://hunch.today/`. Cloudflare Pages also serves the build at `https://hunch-today.pages.dev/`. Each hostname has its own browser sessions and passkeys. A guest wallet is tied to its browser by a 30-day HttpOnly cookie. Signing out ends access to that guest wallet.

---

## Live Stellar Testnet Deployment

All contracts are deployed, wired, and running live against real **Blend V2** and **Reflector** contracts on **Stellar Testnet**:

| Component | Contract / Hash | Explorer |
|---|---|---|
| **Hunch Vault** | `CDV6YK2KG7Y7UW4I262KCV2V2SEAHGLS4M45ME6ZLQ4ECMFKPYFLXVUH` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CDV6YK2KG7Y7UW4I262KCV2V2SEAHGLS4M45ME6ZLQ4ECMFKPYFLXVUH) |
| **Hunch Dual Resolver** | `CAYY4C7JAJRR2DSBAWLR4WD45QTLLNG2W3YMYVDHXTQB224RKYNFI3R6` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CAYY4C7JAJRR2DSBAWLR4WD45QTLLNG2W3YMYVDHXTQB224RKYNFI3R6) |
| **Hunch P2P Ticket Market** | `CAZJVKCDCC4TIAFLW2ZC7DGECHDU6UNL4WLPKYVXEMWP4TXDOYXUKRFE` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CAZJVKCDCC4TIAFLW2ZC7DGECHDU6UNL4WLPKYVXEMWP4TXDOYXUKRFE) |
| **Hunch Passkey WASM (`secp256r1`)** | `88b032f1033c6a1dd00d57fe6bdb3376ee10c1c25eec17a7c3b41eb946e07e74` | Uploaded on Testnet |
| **Blend Protocol V2 Pool (Live)** | `CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF) |
| **Blend Testnet USDC (SAC)** | `CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU) |
| **Reflector SEP-40 External Oracle** | `CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) |

### Verified Live Testnet Proof Transactions

- **Native WebAuthn `secp256r1` Passkey Smart Wallet Deployed (`CADEO2KA...ZPWJAZX4Y`):** [`6766af1c...625961ca`](https://stellar.expert/explorer/testnet/tx/6766af1c7331e092d04c6b8861dab71c43237bb1fb97ab50c6f77674625961ca)
- **Gasless Passkey Deposit ($60 USDC → Blend V2):** [`a25e1d59...d3a67cd1`](https://stellar.expert/explorer/testnet/tx/a25e1d597e868c15f55c90d0295ee1e76ed952da922b69cce13beb45d3a67cd1)
- **Gasless Passkey YES Pick (60 USDC):** [`e9c13059...6dcd22b5`](https://stellar.expert/explorer/testnet/tx/e9c13059517eeb12a44b1eba53c8e799db8c94ba95eca7deb5aafccd6dcd22b5)
- **Gasless Passkey 1-Click Auto-Unwind Withdraw (100% Principal Returned):** [`95769142...6cea8487`](https://stellar.expert/explorer/testnet/tx/95769142e93a76c0167d8d32289baef440d11723b3061e53e54d13256cea8487)
- **P2P Ticket Listing ($1.00 Cash-Out Ask):** [`1b5a1cd8...10bd661`](https://stellar.expert/explorer/testnet/tx/1b5a1cd80e76cc1dd65d56630a38d11545c486972fd6daedd3a7cc57410bd661)
- **Gasless Passkey P2P Ticket Buy (Instant Cash-Out & Principal Unlock):** [`f39ad7da...5a99939`](https://stellar.expert/explorer/testnet/tx/f39ad7da655951f420e0ba1941f695a7ba4412f9e3c3242d759b1961a5a99939)
- **Permissionless Reflector Price Market Creation (SOL):** [`b9f0db17...7f97f6`](https://stellar.expert/explorer/testnet/tx/b9f0db1753cfc5b579bb2288967c12fbcf9954114ddb8c34bcd5a8a0567f97f6)
- **Autonomous Reflector SEP-40 Settlement + Live Blend V2 Yield Sweep (Market #1 → NO):** [`435494bd...ef2e861`](https://stellar.expert/explorer/testnet/tx/435494bd9e64f4496d31c1d51ddaa04997c2f601c226cb9d27b4a2165ef2e861)
- **Winner Yield Claim Auto-Compounded into Blend V2 (Bob, +$0.0032314):** [`53f909a0...d3d2b9d`](https://stellar.expert/explorer/testnet/tx/53f909a0506f3ca63cb24a51ec01426ec18bf741f56e0aac5f8d59eafd3d2b9d)
- **Loser Zero-Loss Claim (Alice, $200.0000000 Principal 100% Intact):** [`d4f8e45a...19b505d`](https://stellar.expert/explorer/testnet/tx/d4f8e45a252edca557cc1644b0f2e9dfc23984b94dae031659ff2fc7e19b505d)

---

## Architecture

```text
./
├── contracts/                  # Rust Soroban workspace (soroban-sdk 30.1.0, wasm32v1-none)
│   ├── safebet-vault/          # Global Blend V2 savings vault, time-weighted picks, winner-take-all yield sweep, 1-click auto-unwind
│   ├── safebet-resolver/       # Dual resolver: permissionless Reflector SEP-40 price markets + bonded optimistic event markets
│   ├── safebet-p2p/            # Non-reentrant P2P ticket orderbook (ask listings + escrowed standing buy bids for instant cash-out)
│   └── safebet-passkey/        # Native CustomAccountInterface smart wallet verifying WebAuthn secp256r1 signatures onchain
├── server/                     # Shared Testnet API, local Express server and private Cloudflare relay
├── web/                        # React 19 + Vite + Motion, with adapted Aceternity UI components
├── scripts/                    # Testnet deployment, seeding, Blend faucet top-up, and 12-tx live E2E verification suite
├── artifacts/                  # Compiled optimized .wasm artifacts
└── deployed-testnet.json       # Live Stellar Testnet contract IDs & network configuration
```

---

## Quick Start (Run Locally)

### Prerequisites
- Node.js 22+
- A funded Stellar Testnet relayer secret (`RELAYER_SECRET` env var, or `safebet-admin` key in Stellar CLI)

### 1. Install Dependencies & Launch Full-Stack App

```bash
npm --prefix server install
npm --prefix web install
npm start
```

Open **http://localhost:4001** in your browser. Use localhost for passkeys. Browser storage is separate on the numeric loopback address.

For frontend hot-reload during development, run the server and Vite dev server side-by-side:

```bash
# Terminal 1 (API + SSE + Relayer on :4001)
npm run server

# Terminal 2 (Vite HMR on :5173, proxying /api -> :4001)
npm run web
```

### Browser checks

Run the production UI against isolated test data. No live wallet or relayer is needed.

```bash
cd web
npx playwright install chromium webkit
npm test
ENGINE=webkit node tests/flows.mjs
```

The suite covers small and standard mobile layouts and desktop. Chromium also checks registration, returning to an existing wallet and transaction signing with a virtual authenticator. Set `EXTENDED=1` to exercise eight phone, tablet and desktop sizes in each engine. Set `SHOTS` to an output directory to save screen captures.

Run `npm --prefix server test` from the project root for isolated wallet and order book checks. The tests simulate missing trustlines, temporary RPC errors and incomplete reads.

### Cloudflare deployment

`web/wrangler.jsonc` configures the `hunch-today` Pages project. The Pages Function forwards same-origin API requests to the `Hunch` Durable Object in `hunch-testnet-relayer`. The object owns its SQLite database, serializes signatures on a dedicated Testnet account, updates connected clients and schedules Reflector settlement even with no browser open. The first API call schedules the first alarm.

The hosted relay requires the Worker secret `RELAYER_SECRET` corresponding to `accounts.relayer` in `deployed-testnet.json`. Keep the local admin identity, guest secrets and database off Pages. New relay deployments retain the Worker secret. The Worker rejects a different relay address. The local server uses a separate database and leaves automatic settlement to the hosted service by default.

For an update to these existing projects, run from the repository root with the Cloudflare account signed in.

```sh
npm --prefix server ci
npm --prefix web ci
npm --prefix server test
npm --prefix web test
(cd server && npx wrangler@4.177.0 deploy --keep-vars)
(cd web && npx wrangler@4.177.0 pages deploy dist --project-name hunch-today --branch main)
```

Run `HUNCH_ORIGIN=https://hunch.today npm run verify:release` after building locally. It compares all deployed assets byte for byte, verifies the app headers, checks the Testnet relay, prices and faucet, and waits for a fresh market update on `/api/stream`. Compare the `X-Hunch-Relay-Version` header from the health check with the version Wrangler printed. An existing object can finish work on the prior release before adopting an update. The network must be `testnet`, the relay must match the deployment file, and the latest price and market data must be fresh. `npm --prefix server run test:ledger` compares the batched reads to direct Testnet simulations. It requires a local Testnet identity.

Each new user receives 250 test USDC. Guest setup also needs 5 test XLM from the relay for the account reserve and fees. To check remaining USDC, read `/api/user/<accounts.relayer>` on the hosted site. A refill through this project's existing Blend flow uses test XLM collateral and borrows 400 test USDC per new account. Check the reserve utilization before a refill.

```sh
RELAYER_KEY_NAME=hunch-pages-testnet bash scripts/topup-faucet.sh 1
```

### Browser checks on Stellar Testnet

Start the app with `npm start` from the project root. In a second terminal, run `npm --prefix web run test:live` for a read-only pass through the public screens in mobile WebKit and desktop Chromium. The browser uses the local app and the real Stellar Testnet services. Captures go under `output/testnet/`.

To exercise signed transactions, run `npm --prefix web run test:live -- --wallets`. This creates a disposable guest wallet and a passkey wallet with a virtual authenticator, uses **500 test USDC** from the faucet, and checks deposits, wallet recovery after reloading, full withdrawals and sign-out. The test wallets are temporary. Keep the app on Testnet. The normal browser suite and read-only checks never request funds.

Set `HUNCH_ORIGIN=https://hunch.today` or `HUNCH_ORIGIN=https://hunch-today.pages.dev` to run either browser suite against a hosted release. The tests check the configured relay, network and contract addresses before opening the wallets.

`npm --prefix web run test:exchange -- --wallets` uses a desktop virtual passkey and a mobile Freighter-compatible Testnet signer in Playwright. It creates two wallets, uses another 500 test USDC, opens a five-minute ETH market and waits for settlement. It exercises listings, purchases, bid cancellation, cash-out, refunds, claims and withdrawals. The external signer is a test adapter. Its private key stays inside the test process. Append `--unwind` to test a second market with matching and unmatched bids, a withdrawal during trading and a claim back into the vault. This takes about another five minutes and reuses the two wallets. Use `--mobile-passkey` to run the seller on mobile Chromium with touch input and the buyer on desktop WebKit.

The transaction run records browser receipts in `receipts.jsonl`. Hosted exchange tests also write `settlements.jsonl` for the Cloudflare relay. Pass either file or both from the same run to `npm run verify:receipts -- path/to/receipts.jsonl path/to/settlements.jsonl` while the transactions remain available on Stellar RPC. The verifier checks the Testnet network, ledger, hash, contract, operation, arguments and recorded results without loading the relayer or signing anything.

### 2. Run Smart Contract Tests (Rust)

```bash
cd contracts && cargo test
```

### 3. Run the Live Stellar Testnet E2E Suite

With the server running on `:4001`:

```bash
npm run verify:e2e
```

### 4. Refill the Testnet Blend USDC Faucet (Optional)

```bash
./scripts/topup-faucet.sh 3
```

---

## Demo walkthrough

1. Select **Connect** and use a passkey, guest account or Freighter. Testnet USDC has no cash value.
2. Open **Markets** to choose a round. Select the countdown for the cutoff, settlement time, USDC split and estimated next prize.
3. Choose a side and an amount in USDC. **Review pick** shows any deposit needed from the wallet before placing the pick. A deposit and a pick are separate transactions.
4. Save the confirmation image or copy its caption. Open **My picks** to claim a result, list a pick or accept a matching offer. **Markets → Ticket exchange** shows listings and bids. Buyers spend wallet USDC and can lose the purchase price.
5. Open **Vault** to check available USDC, verify reserves or review how withdrawing affects active picks.
