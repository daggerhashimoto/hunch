#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{Client as TokenClient, StellarAssetClient},
    Address, Env, Map, String, Symbol, Vec,
};

// Minimal mock Reflector + mock Vault to verify resolver logic cleanly

#[contract]
pub struct MockReflector;

#[contracttype]
enum RefKey {
    Price(Symbol),
}

#[contractimpl]
impl MockReflector {
    pub fn set_asset_price(env: Env, sym: Symbol, price: i128, timestamp: u64) {
        env.storage()
            .persistent()
            .set(&RefKey::Price(sym), &PriceData { price, timestamp });
    }

    pub fn price(env: Env, asset: ReflectorAsset, _timestamp: u64) -> Option<PriceData> {
        match asset {
            ReflectorAsset::Other(s) => env.storage().persistent().get(&RefKey::Price(s)),
            _ => None,
        }
    }

    pub fn lastprice(env: Env, asset: ReflectorAsset) -> Option<PriceData> {
        match asset {
            ReflectorAsset::Other(s) => env.storage().persistent().get(&RefKey::Price(s)),
            _ => None,
        }
    }

    pub fn assets(env: Env) -> Vec<ReflectorAsset> {
        Vec::new(&env)
    }
}

#[contract]
pub struct MockVault;

#[contracttype]
enum VKey {
    NextId,
    Outcome(u64),
}

#[contractimpl]
impl MockVault {
    #[allow(clippy::too_many_arguments)]
    pub fn create_market(
        env: Env,
        _caller: Address,
        _question: String,
        _category: Symbol,
        _asset_symbol: Option<Symbol>,
        _target_price: i128,
        _is_above: bool,
        _cutoff_ts: u64,
        _expiry_ts: u64,
    ) -> u64 {
        let id: u64 = env.storage().instance().get(&VKey::NextId).unwrap_or(1);
        env.storage().instance().set(&VKey::NextId, &(id + 1));
        id
    }

    pub fn settle_market(env: Env, _caller: Address, market_id: u64, outcome: bool) -> i128 {
        let mut map: Map<u64, bool> = env
            .storage()
            .instance()
            .get(&VKey::Outcome(0))
            .unwrap_or_else(|| Map::new(&env));
        map.set(market_id, outcome);
        env.storage().instance().set(&VKey::Outcome(0), &map);
        25_0000000 // mock $25 swept pot
    }

    pub fn get_settled_outcome(env: Env, market_id: u64) -> Option<bool> {
        let map: Map<u64, bool> = env
            .storage()
            .instance()
            .get(&VKey::Outcome(0))
            .unwrap_or_else(|| Map::new(&env));
        map.get(market_id)
    }
}

#[test]
fn test_permissionless_price_market_reflector_resolution() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(2_000_000);

    let admin = Address::generate(&env);
    let arbiter = Address::generate(&env);
    let creator = Address::generate(&env);

    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let usdc_id = sac.address();

    let ref_id = env.register(MockReflector, ());
    let reflector = MockReflectorClient::new(&env, &ref_id);
    reflector.set_asset_price(&Symbol::new(&env, "BTC"), &50_000_00000000000000, &2_000_000);

    let vault_id = env.register(MockVault, ());
    let vault = MockVaultClient::new(&env, &vault_id);

    let res_id = env.register(
        SafeBetResolver,
        (
            admin.clone(),
            arbiter.clone(),
            vault_id.clone(),
            ref_id.clone(),
            usdc_id.clone(),
        ),
    );
    let resolver = SafeBetResolverClient::new(&env, &res_id);

    let m_id = resolver.create_price_market(
        &creator,
        &String::from_str(&env, "Will BTC stay >= $52,000?"),
        &Symbol::new(&env, "BTC"),
        &52_000_00000000000000,
        &true,
        &2_000_300,
        &2_000_600,
    );

    // Price rallies to $53,500 at expiry!
    env.ledger().set_timestamp(2_000_605);
    reflector.set_asset_price(&Symbol::new(&env, "BTC"), &53_500_00000000000000, &2_000_600);

    let outcome = resolver.resolve_price_market(&m_id);
    assert!(outcome);
    assert_eq!(vault.get_settled_outcome(&m_id), Some(true));
}

#[test]
fn test_optimistic_resolver_undisputed_and_dispute_slashing() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(3_000_000);

    let admin = Address::generate(&env);
    let arbiter = Address::generate(&env);
    let proposer = Address::generate(&env);
    let disputer = Address::generate(&env);

    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let usdc_id = sac.address();
    let usdc_sac = StellarAssetClient::new(&env, &usdc_id);
    let usdc_tok = TokenClient::new(&env, &usdc_id);

    let bond = 50_0000000_i128; // $50 bond
    usdc_sac.mint(&proposer, &(bond * 2));
    usdc_sac.mint(&disputer, &bond);

    let ref_id = env.register(MockReflector, ());
    let vault_id = env.register(MockVault, ());
    let vault = MockVaultClient::new(&env, &vault_id);

    let res_id = env.register(
        SafeBetResolver,
        (admin, arbiter, vault_id, ref_id, usdc_id),
    );
    let resolver = SafeBetResolverClient::new(&env, &res_id);

    // Market 1: Undisputed happy path
    let m1 = resolver.create_event_market(
        &String::from_str(&env, "Will Arsenal win?"),
        &Symbol::new(&env, "SPORTS"),
        &3_000_500,
        &3_001_000,
        &bond,
        &600,
    );
    env.ledger().set_timestamp(3_001_010);
    resolver.propose_outcome(&proposer, &m1, &true);
    env.ledger().set_timestamp(3_001_620);
    assert!(resolver.finalize_event_market(&m1));
    assert_eq!(usdc_tok.balance(&proposer), bond * 2); // Bond fully refunded!

    // Market 2: Dishonest proposal disputed & slashed!
    let m2 = resolver.create_event_market(
        &String::from_str(&env, "Will Dune win Best Picture?"),
        &Symbol::new(&env, "CULTURE"),
        &3_002_000,
        &3_002_500,
        &bond,
        &600,
    );
    env.ledger().set_timestamp(3_002_600);
    resolver.propose_outcome(&proposer, &m2, &true); // Liar proposes YES
    resolver.dispute_outcome(&disputer, &m2); // Honest disputer challenges!

    // Arbiter rules NO (disputer was right -> disputer wins BOTH $50 bonds = $100!)
    let final_out = resolver.adjudicate_dispute(&m2, &false);
    assert!(!final_out);
    assert_eq!(vault.get_settled_outcome(&m2), Some(false));
    assert_eq!(usdc_tok.balance(&disputer), bond * 2);
    assert_eq!(usdc_tok.balance(&proposer), bond); // Slashed $50!
}
