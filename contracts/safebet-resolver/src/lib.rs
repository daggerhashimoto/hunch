#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    symbol_short, token, Address, Env, String, Symbol, Vec,
};

// ---------- Reflector SEP-40 External ABI ----------

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ReflectorAsset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contractclient(name = "ReflectorClient")]
pub trait ReflectorInterface {
    fn price(env: Env, asset: ReflectorAsset, timestamp: u64) -> Option<PriceData>;
    fn lastprice(env: Env, asset: ReflectorAsset) -> Option<PriceData>;
    fn assets(env: Env) -> Vec<ReflectorAsset>;
}

// ---------- SafeBet Vault Cross-Contract Client ----------

#[contractclient(name = "VaultClient")]
pub trait VaultInterface {
    #[allow(clippy::too_many_arguments)]
    fn create_market(
        env: Env,
        caller: Address,
        question: String,
        category: Symbol,
        asset_symbol: Option<Symbol>,
        target_price: i128,
        is_above: bool,
        cutoff_ts: u64,
        expiry_ts: u64,
    ) -> u64;
    fn settle_market(env: Env, caller: Address, market_id: u64, outcome: bool) -> i128;
}

// ---------- Resolver Domain Types ----------

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum ResolverError {
    NotAuthorized = 1,
    UnsupportedAsset = 2,
    MarketNotFound = 3,
    NotPriceMarket = 4,
    NotEventMarket = 5,
    NotExpiredYet = 6,
    PriceUnavailable = 7,
    AlreadyProposed = 8,
    NoActiveProposal = 9,
    DisputeWindowClosed = 10,
    DisputeWindowOpen = 11,
    AlreadyDisputed = 12,
    NotDisputed = 13,
    AlreadyFinalized = 14,
    InvalidConfig = 15,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ResolverConfig {
    pub admin: Address,
    pub arbiter: Address,
    pub vault: Address,
    pub reflector: Address,
    pub usdc_token: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceSpec {
    pub market_id: u64,
    pub asset_symbol: Symbol,
    pub target_price: i128,
    pub is_above: bool,
    pub expiry_ts: u64,
    pub settled: bool,
    pub settled_price: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ProposalState {
    AwaitingProposal,
    Proposed,
    Disputed,
    Finalized,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EventSpec {
    pub market_id: u64,
    pub expiry_ts: u64,
    pub bond_amount: i128,
    pub dispute_window: u64,
    pub state: ProposalState,
    pub proposer: Option<Address>,
    pub proposed_outcome: Option<bool>,
    pub proposed_ts: u64,
    pub disputer: Option<Address>,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Config,
    PriceSpec(u64),
    EventSpec(u64),
}

// ---------- Typed Events ----------

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceMarketResolved {
    #[topic]
    pub market_id: u64,
    pub asset_symbol: Symbol,
    pub observed_price: i128,
    pub target_price: i128,
    pub outcome: bool,
    pub pot_usdc: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct OutcomeProposed {
    #[topic]
    pub market_id: u64,
    pub proposer: Address,
    pub outcome: bool,
    pub bond: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct OutcomeDisputed {
    #[topic]
    pub market_id: u64,
    pub disputer: Address,
    pub bond: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EventMarketFinalized {
    #[topic]
    pub market_id: u64,
    pub outcome: bool,
    pub pot_usdc: i128,
    pub slashed: bool,
}

#[contract]
pub struct SafeBetResolver;

#[contractimpl]
impl SafeBetResolver {
    pub fn __constructor(
        env: Env,
        admin: Address,
        arbiter: Address,
        vault: Address,
        reflector: Address,
        usdc_token: Address,
    ) {
        let cfg = ResolverConfig {
            admin,
            arbiter,
            vault,
            reflector,
            usdc_token,
        };
        env.storage().instance().set(&DataKey::Config, &cfg);
    }

    /// Permissionless Price Market creation: anyone can create a market backed by any live Reflector asset.
    #[allow(clippy::too_many_arguments)]
    pub fn create_price_market(
        env: Env,
        creator: Address,
        question: String,
        asset_symbol: Symbol,
        target_price: i128,
        is_above: bool,
        cutoff_ts: u64,
        expiry_ts: u64,
    ) -> Result<u64, ResolverError> {
        creator.require_auth();
        if target_price <= 0 {
            return Err(ResolverError::InvalidConfig);
        }
        let cfg = Self::load_config(&env);

        // Verify Reflector actually feeds this asset symbol!
        let reflector = ReflectorClient::new(&env, &cfg.reflector);
        if reflector
            .lastprice(&ReflectorAsset::Other(asset_symbol.clone()))
            .is_none()
        {
            return Err(ResolverError::UnsupportedAsset);
        }

        let vault = VaultClient::new(&env, &cfg.vault);
        let market_id = vault.create_market(
            &env.current_contract_address(),
            &question,
            &symbol_short!("PRICE"),
            &Some(asset_symbol.clone()),
            &target_price,
            &is_above,
            &cutoff_ts,
            &expiry_ts,
        );

        let spec = PriceSpec {
            market_id,
            asset_symbol,
            target_price,
            is_above,
            expiry_ts,
            settled: false,
            settled_price: 0,
        };
        env.storage()
            .persistent()
            .set(&DataKey::PriceSpec(market_id), &spec);

        Ok(market_id)
    }

    /// Permissionless Reflector auto-settlement once `now >= expiry_ts`.
    pub fn resolve_price_market(env: Env, market_id: u64) -> Result<bool, ResolverError> {
        let mut spec: PriceSpec = env
            .storage()
            .persistent()
            .get(&DataKey::PriceSpec(market_id))
            .ok_or(ResolverError::NotPriceMarket)?;
        if spec.settled {
            return Err(ResolverError::AlreadyFinalized);
        }

        let now = env.ledger().timestamp();
        if now < spec.expiry_ts {
            return Err(ResolverError::NotExpiredYet);
        }

        let cfg = Self::load_config(&env);
        let reflector = ReflectorClient::new(&env, &cfg.reflector);
        let asset = ReflectorAsset::Other(spec.asset_symbol.clone());

        // Prefer historical price at expiry_ts; fall back to recent lastprice (within 15m of expiry).
        let pdata = match reflector.price(&asset, &spec.expiry_ts) {
            Some(p) => p,
            None => {
                let latest = reflector
                    .lastprice(&asset)
                    .ok_or(ResolverError::PriceUnavailable)?;
                if latest.timestamp + 900 < spec.expiry_ts {
                    return Err(ResolverError::PriceUnavailable);
                }
                latest
            }
        };

        let outcome = if spec.is_above {
            pdata.price >= spec.target_price
        } else {
            pdata.price < spec.target_price
        };

        let vault = VaultClient::new(&env, &cfg.vault);
        let pot_usdc = vault.settle_market(&env.current_contract_address(), &market_id, &outcome);

        spec.settled = true;
        spec.settled_price = pdata.price;
        env.storage()
            .persistent()
            .set(&DataKey::PriceSpec(market_id), &spec);

        PriceMarketResolved {
            market_id,
            asset_symbol: spec.asset_symbol,
            observed_price: pdata.price,
            target_price: spec.target_price,
            outcome,
            pot_usdc,
        }
        .publish(&env);

        Ok(outcome)
    }

    /// Curated Sports / Pop Culture market creation (settled via Bonded Optimistic Resolver).
    #[allow(clippy::too_many_arguments)]
    pub fn create_event_market(
        env: Env,
        question: String,
        category: Symbol,
        cutoff_ts: u64,
        expiry_ts: u64,
        bond_amount: i128,
        dispute_window: u64,
    ) -> Result<u64, ResolverError> {
        let cfg = Self::load_config(&env);
        cfg.admin.require_auth();
        if bond_amount <= 0 || dispute_window == 0 {
            return Err(ResolverError::InvalidConfig);
        }

        let vault = VaultClient::new(&env, &cfg.vault);
        let market_id = vault.create_market(
            &env.current_contract_address(),
            &question,
            &category,
            &None,
            &0_i128,
            &true,
            &cutoff_ts,
            &expiry_ts,
        );

        let spec = EventSpec {
            market_id,
            expiry_ts,
            bond_amount,
            dispute_window,
            state: ProposalState::AwaitingProposal,
            proposer: None,
            proposed_outcome: None,
            proposed_ts: 0,
            disputer: None,
        };
        env.storage()
            .persistent()
            .set(&DataKey::EventSpec(market_id), &spec);

        Ok(market_id)
    }

    /// Anyone posts an outcome for an expired Sports/Culture market with a refundable USDC bond.
    pub fn propose_outcome(
        env: Env,
        proposer: Address,
        market_id: u64,
        outcome: bool,
    ) -> Result<(), ResolverError> {
        proposer.require_auth();
        let mut spec: EventSpec = env
            .storage()
            .persistent()
            .get(&DataKey::EventSpec(market_id))
            .ok_or(ResolverError::NotEventMarket)?;
        if spec.state != ProposalState::AwaitingProposal {
            return Err(ResolverError::AlreadyProposed);
        }
        let now = env.ledger().timestamp();
        if now < spec.expiry_ts {
            return Err(ResolverError::NotExpiredYet);
        }

        let cfg = Self::load_config(&env);
        let usdc = token::Client::new(&env, &cfg.usdc_token);
        usdc.transfer(&proposer, &env.current_contract_address(), &spec.bond_amount);

        spec.state = ProposalState::Proposed;
        spec.proposer = Some(proposer.clone());
        spec.proposed_outcome = Some(outcome);
        spec.proposed_ts = now;
        env.storage()
            .persistent()
            .set(&DataKey::EventSpec(market_id), &spec);

        OutcomeProposed {
            market_id,
            proposer,
            outcome,
            bond: spec.bond_amount,
        }
        .publish(&env);

        Ok(())
    }

    /// Challenge a false proposal during the dispute window by posting a matching bond.
    pub fn dispute_outcome(
        env: Env,
        disputer: Address,
        market_id: u64,
    ) -> Result<(), ResolverError> {
        disputer.require_auth();
        let mut spec: EventSpec = env
            .storage()
            .persistent()
            .get(&DataKey::EventSpec(market_id))
            .ok_or(ResolverError::NotEventMarket)?;
        if spec.state != ProposalState::Proposed {
            return Err(ResolverError::NoActiveProposal);
        }
        let now = env.ledger().timestamp();
        if now >= spec.proposed_ts + spec.dispute_window {
            return Err(ResolverError::DisputeWindowClosed);
        }

        let cfg = Self::load_config(&env);
        let usdc = token::Client::new(&env, &cfg.usdc_token);
        usdc.transfer(&disputer, &env.current_contract_address(), &spec.bond_amount);

        spec.state = ProposalState::Disputed;
        spec.disputer = Some(disputer.clone());
        env.storage()
            .persistent()
            .set(&DataKey::EventSpec(market_id), &spec);

        OutcomeDisputed {
            market_id,
            disputer,
            bond: spec.bond_amount,
        }
        .publish(&env);

        Ok(())
    }

    /// Finalize an undisputed Sports/Culture market after the dispute window passes.
    pub fn finalize_event_market(env: Env, market_id: u64) -> Result<bool, ResolverError> {
        let mut spec: EventSpec = env
            .storage()
            .persistent()
            .get(&DataKey::EventSpec(market_id))
            .ok_or(ResolverError::NotEventMarket)?;
        if spec.state != ProposalState::Proposed {
            return Err(ResolverError::NoActiveProposal);
        }
        let now = env.ledger().timestamp();
        if now < spec.proposed_ts + spec.dispute_window {
            return Err(ResolverError::DisputeWindowOpen);
        }

        let cfg = Self::load_config(&env);
        let outcome = spec.proposed_outcome.unwrap();
        let proposer = spec.proposer.clone().unwrap();

        // Refund proposer's bond
        let usdc = token::Client::new(&env, &cfg.usdc_token);
        usdc.transfer(&env.current_contract_address(), &proposer, &spec.bond_amount);

        let vault = VaultClient::new(&env, &cfg.vault);
        let pot_usdc = vault.settle_market(&env.current_contract_address(), &market_id, &outcome);

        spec.state = ProposalState::Finalized;
        env.storage()
            .persistent()
            .set(&DataKey::EventSpec(market_id), &spec);

        EventMarketFinalized {
            market_id,
            outcome,
            pot_usdc,
            slashed: false,
        }
        .publish(&env);

        Ok(outcome)
    }

    /// Arbiter rules on a disputed proposal: slashes the liar's bond and pays both bonds to the honest side!
    pub fn adjudicate_dispute(
        env: Env,
        market_id: u64,
        final_outcome: bool,
    ) -> Result<bool, ResolverError> {
        let cfg = Self::load_config(&env);
        cfg.arbiter.require_auth();

        let mut spec: EventSpec = env
            .storage()
            .persistent()
            .get(&DataKey::EventSpec(market_id))
            .ok_or(ResolverError::NotEventMarket)?;
        if spec.state != ProposalState::Disputed {
            return Err(ResolverError::NotDisputed);
        }

        let proposer = spec.proposer.clone().unwrap();
        let disputer = spec.disputer.clone().unwrap();
        let proposed = spec.proposed_outcome.unwrap();

        let winner_of_bonds = if final_outcome == proposed {
            proposer
        } else {
            disputer
        };
        let total_bonds = spec.bond_amount * 2;
        let usdc = token::Client::new(&env, &cfg.usdc_token);
        usdc.transfer(
            &env.current_contract_address(),
            &winner_of_bonds,
            &total_bonds,
        );

        let vault = VaultClient::new(&env, &cfg.vault);
        let pot_usdc =
            vault.settle_market(&env.current_contract_address(), &market_id, &final_outcome);

        spec.state = ProposalState::Finalized;
        env.storage()
            .persistent()
            .set(&DataKey::EventSpec(market_id), &spec);

        EventMarketFinalized {
            market_id,
            outcome: final_outcome,
            pot_usdc,
            slashed: true,
        }
        .publish(&env);

        Ok(final_outcome)
    }

    // ---------- Views ----------

    pub fn get_price_spec(env: Env, market_id: u64) -> Result<PriceSpec, ResolverError> {
        env.storage()
            .persistent()
            .get(&DataKey::PriceSpec(market_id))
            .ok_or(ResolverError::MarketNotFound)
    }

    pub fn get_event_spec(env: Env, market_id: u64) -> Result<EventSpec, ResolverError> {
        env.storage()
            .persistent()
            .get(&DataKey::EventSpec(market_id))
            .ok_or(ResolverError::MarketNotFound)
    }

    fn load_config(env: &Env) -> ResolverConfig {
        env.storage().instance().get(&DataKey::Config).unwrap()
    }
}

#[cfg(test)]
mod test;
