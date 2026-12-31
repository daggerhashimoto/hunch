#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.cargo/bin:$PATH"

BLEND_POOL="CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF"
BLEND_USDC="CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU"
BLEND_XLM="CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
RELAYER_KEY_NAME="${RELAYER_KEY_NAME:-safebet-admin}"
ADMIN_ADDR=$(stellar keys address "$RELAYER_KEY_NAME")

COUNT="${1:-3}"
STAMP=$(date +%s)
echo "Topping up Hunch faucet ($ADMIN_ADDR) via $COUNT Blend V2 Friendbot collateral borrowers..."

for i in $(seq 1 "$COUNT"); do
  NAME="hunch-topup-${STAMP}-${i}"
  stellar keys generate "$NAME" --network testnet --fund >/dev/null
  BADDR=$(stellar keys address "$NAME")
  stellar contract invoke --id "$BLEND_POOL" --source-account "$NAME" --network testnet -- submit \
    --from "$BADDR" --spender "$BADDR" --to "$ADMIN_ADDR" \
    --requests "[{\"address\":\"$BLEND_XLM\",\"amount\":\"80000000000\",\"request_type\":2},{\"address\":\"$BLEND_USDC\",\"amount\":\"4000000000\",\"request_type\":4}]" >/dev/null
  echo "  +\$400 real Blend Testnet USDC via $NAME"
done

BAL=$(stellar contract invoke --id "$BLEND_USDC" --source-account "$RELAYER_KEY_NAME" --network testnet --send=no -- balance --id "$ADMIN_ADDR" | tr -d '"')
python3 -c "print(f'Faucet balance now: \${int($BAL)/1e7:,.2f} real Blend Testnet USDC')"
