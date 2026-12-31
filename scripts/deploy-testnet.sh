#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.cargo/bin:$PATH"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ART="$ROOT/artifacts"
mkdir -p "$ART" "$ROOT/scripts"

BLEND_POOL="CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF"
BLEND_USDC="CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU"
BLEND_XLM="CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
REFLECTOR="CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63"

echo "=== 1. Generate & Fund Testnet Identities ==="
for name in safebet-admin safebet-alice safebet-bob safebet-borrower1 safebet-borrower2 safebet-borrower3; do
  if ! stellar keys address "$name" >/dev/null 2>&1; then
    stellar keys generate "$name" --network testnet --fund
  else
    ADDR=$(stellar keys address "$name")
    curl -fsSL "https://friendbot.stellar.org/?addr=$ADDR" >/dev/null 2>&1 || true
  fi
  echo "  $name: $(stellar keys address "$name")"
done

ADMIN_ADDR=$(stellar keys address safebet-admin)
ALICE_ADDR=$(stellar keys address safebet-alice)
BOB_ADDR=$(stellar keys address safebet-bob)
# Preserve the separate public relay when regenerating the local manifest.
HOSTED_RELAY="${HUNCH_RELAYER_ADDRESS:-}"
if [[ -z "$HOSTED_RELAY" && -f "$ROOT/deployed-testnet.json" ]]; then
  HOSTED_RELAY=$(node -p "require(process.argv[1]).accounts.relayer || ''" "$ROOT/deployed-testnet.json")
fi
if [[ -n "$HOSTED_RELAY" && ! "$HOSTED_RELAY" =~ ^G[A-Z2-7]{55}$ ]]; then
  echo "Invalid HUNCH_RELAYER_ADDRESS" >&2
  exit 1
fi

echo "=== 2. Establish USDC Trustlines & Bootstrap Real Blend Testnet USDC ==="
for tname in safebet-admin safebet-alice safebet-bob; do
  TADDR=$(stellar keys address "$tname")
  stellar contract invoke --id "$BLEND_USDC" --source-account "$tname" --network testnet -- trust --addr "$TADDR" >/dev/null 2>&1 || true
done

for bname in safebet-borrower1 safebet-borrower2 safebet-borrower3; do
  BADDR=$(stellar keys address "$bname")
  # Supply 8000 XLM collateral (8000_0000000) and borrow 400 USDC (400_0000000) directly into admin/faucet
  POS=$(stellar contract invoke --id "$BLEND_POOL" --source-account "$bname" --network testnet --send=no -- get_positions --address "$BADDR" 2>/dev/null || echo "{}")
  if echo "$POS" | grep -q '"liabilities":{}'; then
    stellar contract invoke --id "$BLEND_POOL" --source-account "$bname" --network testnet -- submit \
      --from "$BADDR" --spender "$BADDR" --to "$ADMIN_ADDR" \
      --requests "[{\"address\":\"$BLEND_XLM\",\"amount\":\"80000000000\",\"request_type\":2},{\"address\":\"$BLEND_USDC\",\"amount\":\"4000000000\",\"request_type\":4}]" >/dev/null
    echo "  -> $bname borrowed 400 real Blend Testnet USDC into admin/faucet!"
  else
    echo "  -> $bname already borrowed"
  fi
done

ADMIN_USDC=$(stellar contract invoke --id "$BLEND_USDC" --source-account safebet-admin --network testnet --send=no -- balance --id "$ADMIN_ADDR" | tr -d '"')
echo "  Admin/Faucet real Blend USDC balance: $ADMIN_USDC stroops"

echo "=== 3. Deploy All 4 Contracts to Stellar Testnet ==="
VAULT_ID=$(stellar contract deploy --wasm "$ART/safebet_vault.wasm" --source-account safebet-admin --network testnet -- \
  --admin "$ADMIN_ADDR" --usdc_token "$BLEND_USDC" --blend_pool "$BLEND_POOL" | tail -n 1)
echo "  HUNCH_VAULT:    $VAULT_ID"

RESOLVER_ID=$(stellar contract deploy --wasm "$ART/safebet_resolver.wasm" --source-account safebet-admin --network testnet -- \
  --admin "$ADMIN_ADDR" --arbiter "$ADMIN_ADDR" --vault "$VAULT_ID" --reflector "$REFLECTOR" --usdc_token "$BLEND_USDC" | tail -n 1)
echo "  HUNCH_RESOLVER: $RESOLVER_ID"

P2P_ID=$(stellar contract deploy --wasm "$ART/safebet_p2p.wasm" --source-account safebet-admin --network testnet -- \
  --vault "$VAULT_ID" --usdc_token "$BLEND_USDC" | tail -n 1)
echo "  HUNCH_P2P:      $P2P_ID"

PASSKEY_WASM_HASH=$(stellar contract upload --wasm "$ART/safebet_passkey.wasm" --source-account safebet-admin --network testnet | tail -n 1)
echo "  PASSKEY_WASM_HASH: $PASSKEY_WASM_HASH"

echo "=== 4. Wire Modules & Seed Real Blend V2 TVL ==="
stellar contract invoke --id "$VAULT_ID" --source-account safebet-admin --network testnet -- \
  set_modules --resolver "$RESOLVER_ID" --p2p "$P2P_ID" >/dev/null

# Seed $2 dust buffer
stellar contract invoke --id "$VAULT_ID" --source-account safebet-admin --network testnet -- \
  seed_dust_buffer --from "$ADMIN_ADDR" --amount 20000000 >/dev/null

# Fund Alice ($250) and Bob ($250) with real Blend Testnet USDC
stellar contract invoke --id "$BLEND_USDC" --source-account safebet-admin --network testnet -- \
  transfer --from "$ADMIN_ADDR" --to "$ALICE_ADDR" --amount 2500000000 >/dev/null
stellar contract invoke --id "$BLEND_USDC" --source-account safebet-admin --network testnet -- \
  transfer --from "$ADMIN_ADDR" --to "$BOB_ADDR" --amount 2500000000 >/dev/null

# Deposit into Hunch Vault -> routed live into Blend V2!
stellar contract invoke --id "$VAULT_ID" --source-account safebet-alice --network testnet -- \
  deposit --user "$ALICE_ADDR" --amount 2000000000 >/dev/null
stellar contract invoke --id "$VAULT_ID" --source-account safebet-bob --network testnet -- \
  deposit --user "$BOB_ADDR" --amount 2000000000 >/dev/null
echo "  -> Seeded $402 real Blend Testnet USDC into Hunch Vault (live inside Blend V2!)"

echo "=== 5. Read Live Reflector Prices & Seed Initial Markets ==="
BTC_RAW=$(stellar contract invoke --id "$REFLECTOR" --source-account safebet-admin --network testnet --send=no -- lastprice --asset '{"Other":"BTC"}')
XLM_RAW=$(stellar contract invoke --id "$REFLECTOR" --source-account safebet-admin --network testnet --send=no -- lastprice --asset '{"Other":"XLM"}')
ETH_RAW=$(stellar contract invoke --id "$REFLECTOR" --source-account safebet-admin --network testnet --send=no -- lastprice --asset '{"Other":"ETH"}')
SOL_RAW=$(stellar contract invoke --id "$REFLECTOR" --source-account safebet-admin --network testnet --send=no -- lastprice --asset '{"Other":"SOL"}')

NOW=$(python3 -c 'import time; print(int(time.time()))')
BTC_PRICE=$(echo "$BTC_RAW" | python3 -c 'import sys,json; print(int(json.load(sys.stdin)["price"]))')
XLM_PRICE=$(echo "$XLM_RAW" | python3 -c 'import sys,json; print(int(json.load(sys.stdin)["price"]))')
ETH_PRICE=$(echo "$ETH_RAW" | python3 -c 'import sys,json; print(int(json.load(sys.stdin)["price"]))')
SOL_PRICE=$(echo "$SOL_RAW" | python3 -c 'import sys,json; print(int(json.load(sys.stdin)["price"]))')

BTC_DISP=$(python3 -c "print(f'{$BTC_PRICE/1e14:,.0f}')")
XLM_DISP=$(python3 -c "print(f'{$XLM_PRICE/1e14:.4f}')")
ETH_DISP=$(python3 -c "print(f'{$ETH_PRICE/1e14:,.0f}')")
SOL_DISP=$(python3 -c "print(f'{$SOL_PRICE/1e14:,.2f}')")

# Market 1: 15-min Flash BTC market
M1=$(stellar contract invoke --id "$RESOLVER_ID" --source-account safebet-admin --network testnet -- \
  create_price_market \
  --creator "$ADMIN_ADDR" \
  --question "Will BTC stay above \$$BTC_DISP in the next 15 min?" \
  --asset_symbol BTC \
  --target_price "$BTC_PRICE" \
  --is_above true \
  --cutoff_ts $((NOW + 720)) \
  --expiry_ts $((NOW + 900)) | tail -n 1)

# Market 2: 2-hour XLM Flash market
M2=$(stellar contract invoke --id "$RESOLVER_ID" --source-account safebet-admin --network testnet -- \
  create_price_market \
  --creator "$ADMIN_ADDR" \
  --question "Will XLM trade above \$$XLM_DISP in 2 hours?" \
  --asset_symbol XLM \
  --target_price "$XLM_PRICE" \
  --is_above true \
  --cutoff_ts $((NOW + 6000)) \
  --expiry_ts $((NOW + 7200)) | tail -n 1)

# Market 3: 7-day ETH market
M3=$(stellar contract invoke --id "$RESOLVER_ID" --source-account safebet-admin --network testnet -- \
  create_price_market \
  --creator "$ADMIN_ADDR" \
  --question "Will ETH finish above \$$ETH_DISP this week?" \
  --asset_symbol ETH \
  --target_price "$ETH_PRICE" \
  --is_above true \
  --cutoff_ts $((NOW + 518400)) \
  --expiry_ts $((NOW + 604800)) | tail -n 1)

# Market 4: Curated Sports (Bonded Optimistic Resolver)
M4=$(stellar contract invoke --id "$RESOLVER_ID" --source-account safebet-admin --network testnet -- \
  create_event_market \
  --question "Will Arsenal win their next Premier League match?" \
  --category SPORTS \
  --cutoff_ts $((NOW + 259200)) \
  --expiry_ts $((NOW + 345600)) \
  --bond_amount 250000000 \
  --dispute_window 1800 | tail -n 1)

# Market 5: Curated Pop Culture (Bonded Optimistic Resolver)
M5=$(stellar contract invoke --id "$RESOLVER_ID" --source-account safebet-admin --network testnet -- \
  create_event_market \
  --question "Will GTA VI Trailer 3 drop before April?" \
  --category CULTURE \
  --cutoff_ts $((NOW + 604800)) \
  --expiry_ts $((NOW + 691200)) \
  --bond_amount 250000000 \
  --dispute_window 1800 | tail -n 1)

echo "  Seeded markets: $M1, $M2, $M3, $M4, $M5"

echo "=== 6. Place Live Initial Picks & Standing P2P Buy Bid ==="
T1=$(stellar contract invoke --id "$VAULT_ID" --source-account safebet-alice --network testnet -- \
  place_pick --user "$ALICE_ADDR" --market_id "$M1" --side true --power_amount 1200000000 | tail -n 1)
T2=$(stellar contract invoke --id "$VAULT_ID" --source-account safebet-bob --network testnet -- \
  place_pick --user "$BOB_ADDR" --market_id "$M1" --side false --power_amount 800000000 | tail -n 1)
T3=$(stellar contract invoke --id "$VAULT_ID" --source-account safebet-alice --network testnet -- \
  place_pick --user "$ALICE_ADDR" --market_id "$M2" --side true --power_amount 800000000 | tail -n 1)
T4=$(stellar contract invoke --id "$VAULT_ID" --source-account safebet-bob --network testnet -- \
  place_pick --user "$BOB_ADDR" --market_id "$M4" --side true --power_amount 1000000000 | tail -n 1)

# Bob posts a standing $1.50 USDC buy bid on Market 1 YES tickets (so Cash Out works immediately!)
B1=$(stellar contract invoke --id "$P2P_ID" --source-account safebet-bob --network testnet -- \
  place_bid --buyer "$BOB_ADDR" --market_id "$M1" --side true --min_weight 1000000000 --offer_usdc 15000000 | tail -n 1)
# Alice lists Ticket 3 on Market 2 for $1.20 USDC so the P2P Ticket Market has live asks too!
stellar contract invoke --id "$P2P_ID" --source-account safebet-alice --network testnet -- \
  list_ticket --seller "$ALICE_ADDR" --ticket_id "$T3" --ask_usdc 12000000 >/dev/null

echo "  Tickets placed: $T1, $T2, $T3, $T4 | Standing Bid: $B1"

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
    "relayer": "$HOSTED_RELAY",
    "admin": "$ADMIN_ADDR",
    "alice": "$ALICE_ADDR",
    "bob": "$BOB_ADDR"
  },
  "seededMarkets": [$M1, $M2, $M3, $M4, $M5]
}
EOF

echo "=== 7. Verify Live Vault Stats on Testnet ==="
stellar contract invoke --id "$VAULT_ID" --source-account safebet-admin --network testnet --send=no -- get_stats
echo "DONE! Config saved to $ROOT/deployed-testnet.json"
