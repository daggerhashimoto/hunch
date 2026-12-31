#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{Client as TokenClient, StellarAssetClient},
    Address, Env, Map, String, Symbol, Vec,
};

// ---------- Faithful Blend V2 Mock Pool for Testing ----------

#[contract]
pub struct MockBlendPool;

#[contracttype]
enum MockKey {
    Asset,
    BRate,
    Supply(Address),
}

#[contractimpl]
impl MockBlendPool {
    pub fn __constructor(env: Env, asset: Address) {
        env.storage().instance().set(&MockKey::Asset, &asset);
        env.storage().instance().set(&MockKey::BRate, &SCALAR_12);
    }

    pub fn set_b_rate(env: Env, new_rate: i128) {
        env.storage().instance().set(&MockKey::BRate, &new_rate);
    }

    pub fn submit(
        env: Env,
        from: Address,
        spender: Address,
        to: Address,
        requests: Vec<Request>,
    ) -> Positions {
        let asset: Address = env.storage().instance().get(&MockKey::Asset).unwrap();
        let b_rate: i128 = env.storage().instance().get(&MockKey::BRate).unwrap();
        let tok = TokenClient::new(&env, &asset);
        let pool_addr = env.current_contract_address();

        let mut cur_b: i128 = env
            .storage()
            .persistent()
            .get(&MockKey::Supply(from.clone()))
            .unwrap_or(0);

        for req in requests.iter() {
            if req.request_type == BLEND_SUPPLY {
                tok.transfer(&spender, &pool_addr, &req.amount);
                let b_minted = req.amount * SCALAR_12 / b_rate;
                cur_b += b_minted;
            } else if req.request_type == BLEND_WITHDRAW {
                let b_burned = (req.amount * SCALAR_12 + b_rate - 1) / b_rate;
                cur_b = (cur_b - b_burned).max(0);
                tok.transfer(&pool_addr, &to, &req.amount);
            }
        }
        env.storage()
            .persistent()
            .set(&MockKey::Supply(from), &cur_b);

        let mut supply = Map::new(&env);
        supply.set(0_u32, cur_b);
        Positions {
            collateral: Map::new(&env),
            liabilities: Map::new(&env),
            supply,
        }
    }

    pub fn get_reserve(env: Env, asset: Address) -> Reserve {
        let b_rate: i128 = env.storage().instance().get(&MockKey::BRate).unwrap();
        Reserve {
            asset,
            config: ReserveConfig {
                c_factor: 9_500_000,
                decimals: 7,
                enabled: true,
                index: 0,
                l_factor: 9_500_000,
                max_util: 9_500_000,
                r_base: 5_000,
                r_one: 300_000,
                r_three: 10_000_000,
                r_two: 1_000_000,
                reactivity: 20,
                supply_cap: i128::MAX,
                util: 7_000_000,
            },
            data: ReserveData {
                b_rate,
                b_supply: 0,
                backstop_credit: 0,
                d_rate: SCALAR_12,
                d_supply: 0,
                ir_mod: 10_000_000,
                last_time: env.ledger().timestamp(),
            },
            scalar: 10_000_000,
        }
    }

    pub fn get_positions(env: Env, address: Address) -> Positions {
        let cur_b: i128 = env
            .storage()
            .persistent()
            .get(&MockKey::Supply(address))
            .unwrap_or(0);
        let mut supply = Map::new(&env);
        supply.set(0_u32, cur_b);
        Positions {
            collateral: Map::new(&env),
            liabilities: Map::new(&env),
            supply,
        }
    }
}

fn setup<'a>(
    env: &'a Env,
) -> (
    Address,
    Address,
    StellarAssetClient<'a>,
    TokenClient<'a>,
    MockBlendPoolClient<'a>,
    SafeBetVaultClient<'a>,
) {
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000_000);

    let admin = Address::generate(env);
    let token_admin = Address::generate(env);
    let sac = env.register_stellar_asset_contract_v2(token_admin.clone());
    let usdc_id = sac.address();
    let usdc_sac = StellarAssetClient::new(env, &usdc_id);
    let usdc_tok = TokenClient::new(env, &usdc_id);

    let blend_id = env.register(MockBlendPool, (usdc_id.clone(),));
    let blend = MockBlendPoolClient::new(env, &blend_id);

    let vault_id = env.register(SafeBetVault, (admin.clone(), usdc_id.clone(), blend_id.clone()));
    let vault = SafeBetVaultClient::new(env, &vault_id);

    // Seed $1 dust buffer + extra Blend pool liquidity for simulated interest
    usdc_sac.mint(&admin, &10_0000000);
    vault.seed_dust_buffer(&admin, &1_0000000);
    usdc_sac.mint(&blend_id, &50_000_0000000);

    (admin, usdc_id, usdc_sac, usdc_tok, blend, vault)
}

#[test]
fn test_winner_take_all_yield_and_zero_principal_loss() {
    let env = Env::default();
    let (admin, _usdc_id, usdc_sac, usdc_tok, blend, vault) = setup(&env);

    let alice = Address::generate(&env);
    let bob = Address::generate(&env);
    let hundred = 100_0000000_i128; // $100 USDC (7 decimals)
    usdc_sac.mint(&alice, &hundred);
    usdc_sac.mint(&bob, &hundred);

    vault.deposit(&alice, &hundred);
    vault.deposit(&bob, &hundred);

    let market_id = vault.create_market(
        &admin,
        &String::from_str(&env, "Will BTC break $100k?"),
        &Symbol::new(&env, "PRICE"),
        &Some(Symbol::new(&env, "BTC")),
        &100_000_00000000000000_i128,
        &true,
        &1_001_000,
        &1_002_000,
    );

    // Alice bets YES, Bob bets NO at same timestamp
    let t_alice = vault.place_pick(&alice, &market_id, &true, &hundred);
    let t_bob = vault.place_pick(&bob, &market_id, &false, &hundred);

    // Simulate 10% Blend yield accrual (b_rate 1.0 -> 1.10) on $201 Blend TVL -> ~$20.10 yield
    blend.set_b_rate(&1_100_000_000_000);
    let stats_before = vault.get_stats();
    assert_eq!(stats_before.total_principal, 200_0000000);
    assert!(stats_before.accrued_yield >= 20_0000000);

    // Settle market: YES wins!
    let pot = vault.settle_market(&admin, &market_id, &true);
    assert_eq!(pot, stats_before.accrued_yield);

    // Alice claims with auto-compound -> principal grows by entire pot!
    let alice_payout = vault.claim_ticket(&alice, &t_alice, &true);
    assert_eq!(alice_payout, pot);
    let uv_alice = vault.get_user_vault(&alice);
    assert_eq!(uv_alice.principal, hundred + pot);
    assert_eq!(uv_alice.wins, 1);
    assert_eq!(uv_alice.streak, 1);

    // Bob lost, claims $0 yield, and STILL withdraws 100.0000000% of his $100 principal!
    let bob_payout = vault.claim_ticket(&bob, &t_bob, &false);
    assert_eq!(bob_payout, 0);
    vault.withdraw(&bob, &hundred);
    assert_eq!(usdc_tok.balance(&bob), hundred);
    assert_eq!(vault.get_user_vault(&bob).principal, 0);

    // Alice also withdraws her full principal + yield!
    vault.withdraw(&alice, &(hundred + pot));
    assert_eq!(usdc_tok.balance(&alice), hundred + pot);
}

#[test]
fn test_time_weighted_anti_sniping() {
    let env = Env::default();
    let (admin, _usdc_id, usdc_sac, _usdc_tok, blend, vault) = setup(&env);

    let early = Address::generate(&env);
    let sniper = Address::generate(&env);
    let hundred = 100_0000000_i128;
    usdc_sac.mint(&early, &hundred);
    usdc_sac.mint(&sniper, &hundred);

    vault.deposit(&early, &hundred);
    vault.deposit(&sniper, &hundred);

    let m = vault.create_market(
        &admin,
        &String::from_str(&env, "Will XLM hit $0.20?"),
        &Symbol::new(&env, "PRICE"),
        &Some(Symbol::new(&env, "XLM")),
        &20000000000000_i128,
        &true,
        &1_001_000, // cutoff 1000s away
        &1_002_000,
    );

    // Early bets at t=1_000_000 (remaining=1000s -> weight = 1000 * $100)
    let t_early = vault.place_pick(&early, &m, &true, &hundred);

    // Sniper waits until 100s before cutoff (remaining=100s -> weight = 100 * $100)
    env.ledger().set_timestamp(1_000_900);
    let t_sniper = vault.place_pick(&sniper, &m, &true, &hundred);

    blend.set_b_rate(&1_110_000_000_000); // ~$22.11 yield
    let pot = vault.settle_market(&admin, &m, &true);

    let p_early = vault.claim_ticket(&early, &t_early, &false);
    let p_sniper = vault.claim_ticket(&sniper, &t_sniper, &false);

    // Early gets 10/11 of the pot, sniper gets 1/11!
    assert_eq!(p_early, pot * 10 / 11);
    assert_eq!(p_sniper, pot / 11);
    assert!(p_early > p_sniper * 9);
}

#[test]
fn test_auto_unwind_anytime_withdrawal_and_auto_release_power() {
    let env = Env::default();
    let (admin, _usdc_id, usdc_sac, usdc_tok, blend, vault) = setup(&env);

    let alice = Address::generate(&env);
    let hundred = 100_0000000_i128;
    usdc_sac.mint(&alice, &hundred);
    vault.deposit(&alice, &hundred);

    let m1 = vault.create_market(
        &admin,
        &String::from_str(&env, "M1"),
        &Symbol::new(&env, "SPORTS"),
        &None,
        &0,
        &true,
        &1_001_000,
        &1_002_000,
    );
    let m2 = vault.create_market(
        &admin,
        &String::from_str(&env, "M2"),
        &Symbol::new(&env, "SPORTS"),
        &None,
        &0,
        &true,
        &1_003_000,
        &1_004_000,
    );

    // Allocate $60 on M1 and $40 on M2 (100% allocated, $0 idle!)
    let t1 = vault.place_pick(&alice, &m1, &true, &60_0000000);
    let _t2 = vault.place_pick(&alice, &m2, &false, &40_0000000);
    assert_eq!(vault.get_user_vault(&alice).allocated_power, hundred);

    // Settle M1 first, then withdraw ALL $100 without claiming M1:
    // M1 claim must stay intact while open M2 unwinds cleanly!
    blend.set_b_rate(&1_050_000_000_000);
    let pot1 = vault.settle_market(&admin, &m1, &true);

    vault.withdraw(&alice, &hundred);
    assert_eq!(usdc_tok.balance(&alice), hundred);
    assert_eq!(vault.get_user_vault(&alice).principal, 0);
    assert_eq!(vault.get_user_vault(&alice).allocated_power, 0);

    // M2's NO power was cleanly unwound to 0
    assert_eq!(vault.get_market(&m2).no_power, 0);
    assert_eq!(vault.get_market(&m2).no_weight, 0);

    // Alice STILL gets her M1 yield winnings even after withdrawing all principal!
    let payout = vault.claim_ticket(&alice, &t1, &false);
    assert_eq!(payout, pot1);
    assert_eq!(usdc_tok.balance(&alice), hundred + pot1);
}
