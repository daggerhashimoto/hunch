#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.cargo/bin:$PATH"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BLEND_POOL="CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF"
BLEND_USDC="CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU"
BLEND_XLM="CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
REFLECTOR="CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63"

VAULT_ID="CDV6YK2KG7Y7UW4I262KCV2V2SEAHGLS4M45ME6ZLQ4ECMFKPYFLXVUH"
RESOLVER_ID="CAYY4C7JAJRR2DSBAWLR4WD45QTLLNG2W3YMYVDHXTQB224RKYNFI3R6"
P2P_ID="CAZJVKCDCC4TIAFLW2ZC7DGECHDU6UNL4WLPKYVXEMWP4TXDOYXUKRFE"
PASSKEY_WASM_HASH="88b032f1033c6a1dd00d57fe6bdb3376ee10c1c25eec17a7c3b41eb946e07e74"

ADMIN_ADDR=$(stellar keys address safebet-admin)
ALICE_ADDR=$(stellar keys address safebet-alice)
BOB_ADDR=$(stellar keys address safebet-bob)

echo "=== 1. Read Live Reflector Prices ==="
BTC_RAW=$(stellar contract invoke --id "$REFLECTOR" --source-account safebet-admin --network testnet --send=no -- lastprice --asset '{"Other":"BTC"}')
XLM_RAW=$(stellar contract invoke --id "$REFLECTOR" --source-account safebet-admin --network testnet --send=no -- lastprice --asset '{"Other":"XLM"}')
ETH_RAW=$(stellar contract invoke --id "$REFLECTOR" --source-account safebet-admin --network testnet --send=no -- lastprice --asset '{"Other":"ETH"}')

NOW=$(python3 -c 'import time; print(int(time.time()))')
BTC_PRICE=$(printf '%s' "$BTC_RAW" | python3 -c 'import sys,json; print(int(json.load(sys.stdin)["price"]))')
XLM_PRICE=$(printf '%s' "$XLM_RAW" | python3 -c 'import sys,json; print(int(json.load(sys.stdin)["price"]))')
ETH_PRICE=$(printf '%s' "$ETH_RAW" | python3 -c 'import sys,json; print(int(json.load(sys.stdin)["price"]))')

BTC_DISP=$(python3 - "$BTC_PRICE" <<'PY'
import sys; print(f"{int(sys.argv[1])/1e14:,.0f}")
PY
)
XLM_DISP=$(python3 - "$XLM_PRICE" <<'PY'
import sys; print(f"{int(sys.argv[1])/1e14:.4f}")
PY
)
ETH_DISP=$(python3 - "$ETH_PRICE" <<'PY'
import sys; print(f"{int(sys.argv[1])/1e14:,.0f}")
PY
)
echo "  Live Reflector: BTC=\$$BTC_DISP  XLM=\$$XLM_DISP  ETH=\$$ETH_DISP"

echo "=== 2. Seed 5 Live Markets ==="
M1=$(stellar contract invoke --id "$RESOLVER_ID" --source-account safebet-admin --network testnet -- \
  create_price_market \
  --creator "$ADMIN_ADDR" \
  --question "Will BTC stay above \$$BTC_DISP in the next 15 min?" \
  --asset_symbol BTC \
  --target_price "$BTC_PRICE" \
  --is_above true \
  --cutoff_ts $((NOW + 720)) \
  --expiry_ts $((NOW + 900)) | tail -n 1 | tr -d '"')

M2=$(stellar contract invoke --id "$RESOLVER_ID" --source-account safebet-admin --network testnet -- \
  create_price_market \
  --creator "$ADMIN_ADDR" \
  --question "Will XLM trade above \$$XLM_DISP in 2 hours?" \
  --asset_symbol XLM \
  --target_price "$XLM_PRICE" \
  --is_above true \
  --cutoff_ts $((NOW + 6000)) \
  --expiry_ts $((NOW + 7200)) | tail -n 1 | tr -d '"')

M3=$(stellar contract invoke --id "$RESOLVER_ID" --source-account safebet-admin --network testnet -- \
  create_price_market \
  --creator "$ADMIN_ADDR" \
  --question "Will ETH finish above \$$ETH_DISP this week?" \
  --asset_symbol ETH \
  --target_price "$ETH_PRICE" \
  --is_above true \
  --cutoff_ts $((NOW + 518400)) \
  --expiry_ts $((NOW + 604800)) | tail -n 1 | tr -d '"')

M4=$(stellar contract invoke --id "$RESOLVER_ID" --source-account safebet-admin --network testnet -- \
  create_event_market \
  --question "Will Arsenal win their next Premier League match?" \
  --category SPORTS \
  --cutoff_ts $((NOW + 259200)) \
  --expiry_ts $((NOW + 345600)) \
  --bond_amount 250000000 \
  --dispute_window 1800 | tail -n 1 | tr -d '"')

M5=$(stellar contract invoke --id "$RESOLVER_ID" --source-account safebet-admin --network testnet -- \
  create_event_market \
  --question "Will GTA VI Trailer 3 drop before April?" \
  --category CULTURE \
  --cutoff_ts $((NOW + 604800)) \
  --expiry_ts $((NOW + 691200)) \
  --bond_amount 250000000 \
  --dispute_window 1800 | tail -n 1 | tr -d '"')

echo "  Seeded markets: $M1, $M2, $M3, $M4, $M5"

echo "=== 3. Place Live Initial Picks & Standing P2P Liquidity ==="
T1=$(stellar contract invoke --id "$VAULT_ID" --source-account safebet-alice --network testnet -- \
  place_pick --user "$ALICE_ADDR" --market_id "$M1" --side true --power_amount 1200000000 | tail -n 1 | tr -d '"')
T2=$(stellar contract invoke --id "$VAULT_ID" --source-account safebet-bob --network testnet -- \
  place_pick --user "$BOB_ADDR" --market_id "$M1" --side false --power_amount 800000000 | tail -n 1 | tr -d '"')
T3=$(stellar contract invoke --id "$VAULT_ID" --source-account safebet-alice --network testnet -- \
  place_pick --user "$ALICE_ADDR" --market_id "$M2" --side true --power_amount 800000000 | tail -n 1 | tr -d '"')
T4=$(stellar contract invoke --id "$VAULT_ID" --source-account safebet-bob --network testnet -- \
  place_pick --user "$BOB_ADDR" --market_id "$M4" --side true --power_amount 1000000000 | tail -n 1 | tr -d '"')

B1=$(stellar contract invoke --id "$P2P_ID" --source-account safebet-bob --network testnet -- \
  place_bid --buyer "$BOB_ADDR" --market_id "$M1" --side true --min_weight 1000000000 --offer_usdc 15000000 | tail -n 1 | tr -d '"')
stellar contract invoke --id "$P2P_ID" --source-account safebet-alice --network testnet -- \
  list_ticket --seller "$ALICE_ADDR" --ticket_id "$T3" --ask_usdc 12000000 >/dev/null

echo "  Tickets: $T1, $T2, $T3, $T4 | Bid: $B1"

cat > "$ROOT/deployed-testnet.json" <<EOF
{
  "network": "testnet",
  "rpcUrl": "https://soroban-testnet.stellar.org",
  "horizonUrl": "https://horizon-testnet.stellar.org",
  "networkPassphrase": "Test SDF Network ; September 2015",
  "contracts": {
    "blendPool": "$BLEND_POOL",
    "usdc": "$BLEND_USDC",
    "xlm": "$BLEND_XLM",
    "reflector": "$REFLECTOR",
    "vault": "$VAULT_ID",
    "resolver": "$RESOLVER_ID",
    "p2p": "$P2P_ID"
  },
  "passkeyWasmHash": "$PASSKEY_WASM_HASH",
  "accounts": {
    "admin": "$ADMIN_ADDR",
    "alice": "$ALICE_ADDR",
    "bob": "$BOB_ADDR"
  },
  "seededMarkets": [$M1, $M2, $M3, $M4, $M5]
}
EOF

echo "=== 4. Live Hunch Vault Stats (Inside Blend V2!) ==="
stellar contract invoke --id "$VAULT_ID" --source-account safebet-admin --network testnet --send=no -- get_stats
