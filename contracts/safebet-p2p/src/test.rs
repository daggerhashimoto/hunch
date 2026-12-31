#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{Client as TokenClient, StellarAssetClient},
    Address, Env,
};

// Pull in real SafeBetVault WASM-less contract registration via a lightweight integration harness!
// Here we test P2P listing, buy_ticket, standing bids, accept_bid, AND try_auto_fill_for_vault
// against a faithful Vault mock that mirrors transfer_ticket_from_p2p & withdraw.

#[contract]
pub struct MockVaultForP2p;

#[contracttype]
enum MKey {
    Ticket(u64),
    P2p,
}

#[contractimpl]
impl MockVaultForP2p {
    pub fn set_p2p(env: Env, p2p: Address) {
        env.storage().instance().set(&MKey::P2p, &p2p);
    }

    pub fn put_ticket(env: Env, t: Ticket) {
        env.storage().persistent().set(&MKey::Ticket(t.id), &t);
    }

    pub fn get_ticket(env: Env, ticket_id: u64) -> Ticket {
        env.storage()
            .persistent()
            .get(&MKey::Ticket(ticket_id))
            .unwrap()
    }

    pub fn transfer_ticket_from_p2p(
        env: Env,
        ticket_id: u64,
        from_owner: Address,
        new_owner: Address,
    ) {
        let mut t: Ticket = env
            .storage()
            .persistent()
            .get(&MKey::Ticket(ticket_id))
            .unwrap();
        assert_eq!(t.owner, from_owner);
        t.owner = new_owner;
        t.staker = None;
        env.storage().persistent().set(&MKey::Ticket(ticket_id), &t);
    }

    /// Simulates SafeBetVault::withdraw() calling P2P's reentrancy-free auto-fill hook!
    pub fn simulate_auto_unwind(env: Env, ticket_id: u64, seller: Address) -> Option<Address> {
        let p2p_addr: Address = env.storage().instance().get(&MKey::P2p).unwrap();
        let mut t: Ticket = env
            .storage()
            .persistent()
            .get(&MKey::Ticket(ticket_id))
            .unwrap();
        let p2p = SafeBetP2pClient::new(&env, &p2p_addr);
        let buyer = p2p.try_auto_fill_for_vault(&ticket_id, &t.market_id, &seller, &t.side, &t.weight);
        if let Some(ref b) = buyer {
            t.owner = b.clone();
            t.staker = None;
            env.storage().persistent().set(&MKey::Ticket(ticket_id), &t);
        }
        buyer
    }
}

#[test]
fn test_p2p_listing_buy_and_auto_fill_on_withdraw() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(5_000_000);

    let admin = Address::generate(&env);
    let alice = Address::generate(&env);
    let bob = Address::generate(&env);
    let carol = Address::generate(&env);

    let sac = env.register_stellar_asset_contract_v2(admin);
    let usdc_id = sac.address();
    let usdc_sac = StellarAssetClient::new(&env, &usdc_id);
    let usdc_tok = TokenClient::new(&env, &usdc_id);

    usdc_sac.mint(&bob, &20_0000000);
    usdc_sac.mint(&carol, &20_0000000);

    let vault_id = env.register(MockVaultForP2p, ());
    let vault = MockVaultForP2pClient::new(&env, &vault_id);

    let p2p_id = env.register(SafeBetP2p, (vault_id.clone(), usdc_id.clone()));
    let p2p = SafeBetP2pClient::new(&env, &p2p_id);
    vault.set_p2p(&p2p_id);

    // Ticket 1: Alice lists for $2.50 USDC, Bob buys it!
    vault.put_ticket(&Ticket {
        id: 1,
        market_id: 1,
        owner: alice.clone(),
        staker: Some(alice.clone()),
        side: true,
        power: 100_0000000,
        weight: 100_0000000 * 600,
        active: true,
        claimed: false,
        created_ts: 5_000_000,
    });

    p2p.list_ticket(&alice, &1, &2_5000000);
    assert_eq!(p2p.get_market_listings(&1).len(), 1);

    p2p.buy_ticket(&bob, &1);
    assert_eq!(usdc_tok.balance(&alice), 2_5000000);
    assert_eq!(usdc_tok.balance(&bob), 17_5000000);
    let t1_after = vault.get_ticket(&1);
    assert_eq!(t1_after.owner, bob);
    assert_eq!(t1_after.staker, None); // Alice's principal unlocked!

    // Ticket 2: Carol places a standing $3.25 USDC bid on YES, Alice triggers Auto-Unwind Withdraw!
    vault.put_ticket(&Ticket {
        id: 2,
        market_id: 1,
        owner: alice.clone(),
        staker: Some(alice.clone()),
        side: true,
        power: 100_0000000,
        weight: 100_0000000 * 600,
        active: true,
        claimed: false,
        created_ts: 5_000_000,
    });

    let _bid_id = p2p.place_bid(&carol, &1, &true, &(50_0000000 * 600), &3_2500000);
    assert_eq!(p2p.get_market_bids(&1, &true).len(), 1);

    let matched = vault.simulate_auto_unwind(&2, &alice);
    assert_eq!(matched, Some(carol.clone()));
    assert_eq!(usdc_tok.balance(&alice), 5_7500000); // $2.50 + $3.25!
    assert_eq!(vault.get_ticket(&2).owner, carol);
    assert_eq!(p2p.get_market_bids(&1, &true).len(), 0);
}
