<p align="center">
  <a href="https://hunch.today/">
    <img src="web/public/hunch-social.png" width="560" alt="Hunch · Predictions on Stellar">
  </a>
</p>

<p align="center">
  <a href="https://hunch.today/">Live demo</a> ·
  <a href="https://hunch.today/docs/">User guide</a> ·
  <a href="https://hunch.today/docs/technical-overview/">Technical overview</a>
</p>

**Hunch** is a lossless prediction market on Stellar. A Soroban vault supplies USDC deposits to Blend V2. Winning predictions split the interest. Losing predictions leave the original deposits unchanged.

The demo uses test USDC with no cash value.

## Documentation

| Guide | Contents |
| --- | --- |
| [Architecture](docs/architecture.md) | Web client, relay, wallets and Stellar RPC |
| [Contracts](docs/contracts.md) | Vault accounting, ticket trading and settlement |
| [BTC example](docs/market-1.md) | Ledger records and payout for market #1 |
| [Development](docs/development.md) | Local setup, Wasm builds and tests |
| [Deployment](docs/deployment.md) | Contract addresses, hosting and release checks |

## Run locally

Requires Node.js 22.13 or later and a [funded relay account](docs/development.md#relay-account).

```sh
npm --prefix web ci
npm --prefix server ci
npm start
```

Open [localhost:4001](http://localhost:4001/). The [docs preview](docs/development.md#docs-preview) runs without a relay account.
