#![no_std]

use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    symbol_short, token, vec, Address, Env, IntoVal, Map, String, Symbol, Vec,
};

pub const SCALAR_12: i128 = 1_000_000_000_000;
pub const BLEND_SUPPLY: u32 = 0;
pub const BLEND_WITHDRAW: u32 = 1;

// ---------- External Blend V2 ABI (exact TestnetV2 match) ----------

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Request {
    pub address: Address,
    pub amount: i128,
    pub request_type: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Positions {
    pub collateral: Map<u32, i128>,
    pub liabilities: Map<u32, i128>,
    pub supply: Map<u32, i128>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReserveConfig {
    pub c_factor: u32,
    pub decimals: u32,
    pub enabled: bool,
    pub index: u32,
    pub l_factor: u32,
    pub max_util: u32,
    pub r_base: u32,
    pub r_one: u32,
    pub r_three: u32,
    pub r_two: u32,
    pub reactivity: u32,
    pub supply_cap: i128,
    pub util: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReserveData {
    pub b_rate: i128,
    pub b_supply: i128,
    pub backstop_credit: i128,
    pub d_rate: i128,
    pub d_supply: i128,
    pub ir_mod: i128,
    pub last_time: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Reserve {
    pub asset: Address,
    pub config: ReserveConfig,
    pub data: ReserveData,
    pub scalar: i128,
}

#[contractclient(name = "BlendPoolClient")]
pub trait BlendPoolInterface {
    fn submit(
        env: Env,
        from: Address,
        spender: Address,
        to: Address,
        requests: Vec<Request>,
    ) -> Positions;
    fn get_reserve(env: Env, asset: Address) -> Reserve;
    fn get_positions(env: Env, address: Address) -> Positions;
}

// ---------- External P2P Auto-Fill Hook (reentrancy-free) ----------

#[contractclient(name = "P2pAutoFillClient")]
pub trait P2pAutoFillInterface {
    /// Checks standing buy bids for `(market_id, side)`. If a bid can fill this
    /// ticket, transfers USDC from P2P escrow straight to `seller` and returns
    /// `Some(buyer_address)`. Never calls back into the vault.
    fn try_auto_fill_for_vault(
        env: Env,
        ticket_id: u64,
        market_id: u64,
        seller: Address,
        side: bool,
        weight: i128,
    ) -> Option<Address>;
}

// ---------- SafeBet Vault Domain Types ----------

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum VaultError {
    NotAuthorized = 1,
    InvalidAmount = 2,
    InsufficientPrincipal = 3,
    InsufficientPower = 4,
    MarketNotFound = 5,
    MarketNotOpen = 6,
    PastCutoff = 7,
    InvalidSchedule = 8,
    TicketNotFound = 9,
    NotTicketOwner = 10,
    MarketNotResolved = 11,
    AlreadyClaimed = 12,
    TicketInactive = 13,
    Overflow = 14,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum MarketStatus {
    Open,
    Resolved,
    Cancelled,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VaultConfig {
    pub admin: Address,
    pub usdc_token: Address,
    pub blend_pool: Address,
    pub resolver: Option<Address>,
    pub p2p: Option<Address>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct UserVault {
    pub principal: i128,
    pub allocated_power: i128,
    pub total_yield_won: i128,
    pub wins: u32,
    pub streak: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Market {
    pub id: u64,
    pub question: String,
    pub category: Symbol,
    pub asset_symbol: Option<Symbol>,
    pub target_price: i128,
    pub is_above: bool,
    pub cutoff_ts: u64,
    pub expiry_ts: u64,
    pub status: MarketStatus,
    pub outcome: Option<bool>,
    pub yes_power: i128,
    pub no_power: i128,
    pub yes_weight: i128,
    pub no_weight: i128,
    pub pot_usdc: i128,
    pub total_tickets: u32,
    pub created_ts: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Ticket {
    pub id: u64,
    pub market_id: u64,
    pub owner: Address,
    pub staker: Option<Address>,
    pub side: bool,
    pub power: i128,
    pub weight: i128,
    pub active: bool,
    pub claimed: bool,
    pub created_ts: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VaultStats {
    pub total_principal: i128,
    pub dust_buffer: i128,
    pub blend_underlying: i128,
    pub accrued_yield: i128,
    pub unclaimed_pots: i128,
    pub market_count: u64,
    pub ticket_count: u64,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Config,
    TotalPrincipal,
    DustBuffer,
    UnclaimedPots,
    NextMarketId,
    NextTicketId,
    UserVault(Address),
    UserActiveTickets(Address),
    UserOwnedTickets(Address),
    Market(u64),
    Ticket(u64),
}

// ---------- Typed Contract Events ----------

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Deposited {
    #[topic]
    pub user: Address,
    pub amount: i128,
    pub new_principal: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Withdrawn {
    #[topic]
    pub user: Address,
    pub amount: i128,
    pub new_principal: i128,
    pub auto_unwound: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MarketCreated {
    #[topic]
    pub market_id: u64,
    pub category: Symbol,
    pub cutoff_ts: u64,
    pub expiry_ts: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PickPlaced {
    #[topic]
    pub market_id: u64,
    #[topic]
    pub user: Address,
    pub ticket_id: u64,
    pub side: bool,
    pub power: i128,
    pub weight: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TicketTransferred {
    #[topic]
    pub market_id: u64,
    #[topic]
    pub ticket_id: u64,
    pub from_owner: Address,
    pub new_owner: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TicketUnwound {
    #[topic]
    pub market_id: u64,
    #[topic]
    pub ticket_id: u64,
    pub staker: Address,
    pub sold_to: Option<Address>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MarketSettled {
    #[topic]
    pub market_id: u64,
    pub outcome: bool,
    pub pot_usdc: i128,
    pub yes_weight: i128,
    pub no_weight: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TicketClaimed {
    #[topic]
    pub market_id: u64,
    #[topic]
    pub user: Address,
    pub ticket_id: u64,
    pub payout: i128,
    pub won: bool,
}

#[contract]
pub struct SafeBetVault;

#[contractimpl]
impl SafeBetVault {
    pub fn __constructor(env: Env, admin: Address, usdc_token: Address, blend_pool: Address) {
        let cfg = VaultConfig {
            admin,
            usdc_token,
            blend_pool,
            resolver: None,
            p2p: None,
        };
        env.storage().instance().set(&DataKey::Config, &cfg);
        env.storage().instance().set(&DataKey::TotalPrincipal, &0_i128);
        env.storage().instance().set(&DataKey::DustBuffer, &0_i128);
        env.storage().instance().set(&DataKey::UnclaimedPots, &0_i128);
        env.storage().instance().set(&DataKey::NextMarketId, &1_u64);
        env.storage().instance().set(&DataKey::NextTicketId, &1_u64);
    }

    pub fn set_modules(
        env: Env,
        resolver: Address,
        p2p: Address,
    ) -> Result<(), VaultError> {
        let mut cfg = Self::load_config(&env);
        cfg.admin.require_auth();
        cfg.resolver = Some(resolver);
        cfg.p2p = Some(p2p);
        env.storage().instance().set(&DataKey::Config, &cfg);
        Ok(())
    }

    /// Seeds a small protocol buffer in Blend V2 to absorb 1-stroop b_rate
    /// rounding so every user can always withdraw 100.0000000% of principal.
    pub fn seed_dust_buffer(env: Env, from: Address, amount: i128) -> Result<(), VaultError> {
        from.require_auth();
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }
        let cfg = Self::load_config(&env);
        Self::supply_to_blend(&env, &cfg, &from, amount);
        let buf: i128 = env
            .storage()
            .instance()
            .get(&DataKey::DustBuffer)
            .unwrap_or(0);
        let next_buf = buf.checked_add(amount).ok_or(VaultError::Overflow)?;
        env.storage().instance().set(&DataKey::DustBuffer, &next_buf);
        Ok(())
    }

    /// Deposit USDC once into the Global No-Loss Savings Vault (100% routed into Blend V2).
    pub fn deposit(env: Env, user: Address, amount: i128) -> Result<UserVault, VaultError> {
        user.require_auth();
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }
        let cfg = Self::load_config(&env);
        Self::supply_to_blend(&env, &cfg, &user, amount);

        let mut uv = Self::load_user_vault(&env, &user);
        uv.principal = uv.principal.checked_add(amount).ok_or(VaultError::Overflow)?;
        Self::save_user_vault(&env, &user, &uv);

        let total: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalPrincipal)
            .unwrap_or(0);
        let next_total = total.checked_add(amount).ok_or(VaultError::Overflow)?;
        env.storage()
            .instance()
            .set(&DataKey::TotalPrincipal, &next_total);

        Deposited {
            user,
            amount,
            new_principal: uv.principal,
        }
        .publish(&env);

        Ok(uv)
    }

    /// Create a market (called by safebet-resolver or admin).
    #[allow(clippy::too_many_arguments)]
    pub fn create_market(
        env: Env,
        caller: Address,
        question: String,
        category: Symbol,
        asset_symbol: Option<Symbol>,
        target_price: i128,
        is_above: bool,
        cutoff_ts: u64,
        expiry_ts: u64,
    ) -> Result<u64, VaultError> {
        caller.require_auth();
        let cfg = Self::load_config(&env);
        let is_admin = caller == cfg.admin;
        let is_resolver = cfg.resolver.as_ref() == Some(&caller);
        if !is_admin && !is_resolver {
            return Err(VaultError::NotAuthorized);
        }
        let now = env.ledger().timestamp();
        if cutoff_ts <= now || expiry_ts < cutoff_ts {
            return Err(VaultError::InvalidSchedule);
        }

        let id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextMarketId)
            .unwrap_or(1);
        env.storage()
            .instance()
            .set(&DataKey::NextMarketId, &(id + 1));

        let market = Market {
            id,
            question,
            category: category.clone(),
            asset_symbol,
            target_price,
            is_above,
            cutoff_ts,
            expiry_ts,
            status: MarketStatus::Open,
            outcome: None,
            yes_power: 0,
            no_power: 0,
            yes_weight: 0,
            no_weight: 0,
            pot_usdc: 0,
            total_tickets: 0,
            created_ts: now,
        };
        env.storage().persistent().set(&DataKey::Market(id), &market);

        MarketCreated {
            market_id: id,
            category,
            cutoff_ts,
            expiry_ts,
        }
        .publish(&env);

        Ok(id)
    }

    /// Allocate Betting Power onto YES (`true`) or NO (`false`) with time-weighted anti-sniping.
    /// Automatically frees any betting power from already-resolved markets first.
    pub fn place_pick(
        env: Env,
        user: Address,
        market_id: u64,
        side: bool,
        power_amount: i128,
    ) -> Result<u64, VaultError> {
        user.require_auth();
        if power_amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }

        // Auto-release power from any already-settled markets so user never needs an extra tx.
        Self::release_resolved_power_internal(&env, &user)?;

        let mut market = Self::load_market(&env, market_id)?;
        if market.status != MarketStatus::Open {
            return Err(VaultError::MarketNotOpen);
        }
        let now = env.ledger().timestamp();
        if now >= market.cutoff_ts {
            return Err(VaultError::PastCutoff);
        }

        let mut uv = Self::load_user_vault(&env, &user);
        let available = uv
            .principal
            .checked_sub(uv.allocated_power)
            .ok_or(VaultError::Overflow)?;
        if available < power_amount {
            return Err(VaultError::InsufficientPower);
        }

        let remaining_secs = (market.cutoff_ts - now).max(1) as i128;
        let weight = power_amount
            .checked_mul(remaining_secs)
            .ok_or(VaultError::Overflow)?;

        uv.allocated_power = uv
            .allocated_power
            .checked_add(power_amount)
            .ok_or(VaultError::Overflow)?;
        Self::save_user_vault(&env, &user, &uv);

        if side {
            market.yes_power = market
                .yes_power
                .checked_add(power_amount)
                .ok_or(VaultError::Overflow)?;
            market.yes_weight = market
                .yes_weight
                .checked_add(weight)
                .ok_or(VaultError::Overflow)?;
        } else {
            market.no_power = market
                .no_power
                .checked_add(power_amount)
                .ok_or(VaultError::Overflow)?;
            market.no_weight = market
                .no_weight
                .checked_add(weight)
                .ok_or(VaultError::Overflow)?;
        }
        market.total_tickets = market
            .total_tickets
            .checked_add(1)
            .ok_or(VaultError::Overflow)?;
        env.storage()
            .persistent()
            .set(&DataKey::Market(market_id), &market);

        let ticket_id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextTicketId)
            .unwrap_or(1);
        env.storage()
            .instance()
            .set(&DataKey::NextTicketId, &(ticket_id + 1));

        let ticket = Ticket {
            id: ticket_id,
            market_id,
            owner: user.clone(),
            staker: Some(user.clone()),
            side,
            power: power_amount,
            weight,
            active: true,
            claimed: false,
            created_ts: now,
        };
        env.storage()
            .persistent()
            .set(&DataKey::Ticket(ticket_id), &ticket);

        Self::push_vec_u64(&env, DataKey::UserActiveTickets(user.clone()), ticket_id);
        Self::push_vec_u64(&env, DataKey::UserOwnedTickets(user.clone()), ticket_id);

        PickPlaced {
            market_id,
            user,
            ticket_id,
            side,
            power: power_amount,
            weight,
        }
        .publish(&env);

        Ok(ticket_id)
    }

    /// 1-Click Auto-Unwind Anytime Withdrawal: returns 100% of requested principal
    /// immediately from Blend V2, auto-unwinding open tickets (preferring P2P cash-out
    /// if a standing buyer bid exists, otherwise releasing the unpaid yield ticket).
    pub fn withdraw(env: Env, user: Address, amount: i128) -> Result<UserVault, VaultError> {
        user.require_auth();
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }

        // First release any power tied to already-resolved markets (keeping winnings intact!).
        Self::release_resolved_power_internal(&env, &user)?;

        let cfg = Self::load_config(&env);
        let mut uv = Self::load_user_vault(&env, &user);
        if amount > uv.principal {
            return Err(VaultError::InsufficientPrincipal);
        }

        let mut unwound_count: u32 = 0;

        // If withdrawal exceeds idle principal, auto-unwind active tickets until covered.
        if uv.principal - uv.allocated_power < amount {
            let active_list: Vec<u64> = env
                .storage()
                .persistent()
                .get(&DataKey::UserActiveTickets(user.clone()))
                .unwrap_or_else(|| Vec::new(&env));
            let mut remaining_active = Vec::new(&env);

            for tid in active_list.iter() {
                if uv.principal - uv.allocated_power >= amount {
                    remaining_active.push_back(tid);
                    continue;
                }
                let mut ticket = Self::load_ticket(&env, tid)?;
                if ticket.staker.as_ref() != Some(&user) {
                    continue;
                }

                let mut market = Self::load_market(&env, ticket.market_id)?;
                if market.status != MarketStatus::Open {
                    // Already resolved/cancelled: release power, preserve claim!
                    uv.allocated_power = (uv.allocated_power - ticket.power).max(0);
                    ticket.staker = None;
                    env.storage().persistent().set(&DataKey::Ticket(tid), &ticket);
                    continue;
                }

                // Still open: try instant P2P auto-fill first if P2P module is attached & user still owns ticket.
                let mut sold_to: Option<Address> = None;
                if ticket.active && ticket.owner == user {
                    if let Some(p2p_addr) = &cfg.p2p {
                        let p2p_client = P2pAutoFillClient::new(&env, p2p_addr);
                        sold_to = p2p_client.try_auto_fill_for_vault(
                            &tid,
                            &ticket.market_id,
                            &user,
                            &ticket.side,
                            &ticket.weight,
                        );
                    }
                }

                if let Some(buyer) = sold_to {
                    // Ticket sold to standing P2P buyer! Transfer ownership and free staker's power.
                    let old_owner = ticket.owner.clone();
                    ticket.owner = buyer.clone();
                    ticket.staker = None;
                    env.storage().persistent().set(&DataKey::Ticket(tid), &ticket);
                    Self::remove_vec_u64(&env, DataKey::UserOwnedTickets(old_owner.clone()), tid);
                    Self::push_vec_u64(&env, DataKey::UserOwnedTickets(buyer.clone()), tid);

                    uv.allocated_power = (uv.allocated_power - ticket.power).max(0);
                    unwound_count += 1;

                    TicketTransferred {
                        market_id: ticket.market_id,
                        ticket_id: tid,
                        from_owner: old_owner,
                        new_owner: buyer.clone(),
                    }
                    .publish(&env);
                    TicketUnwound {
                        market_id: ticket.market_id,
                        ticket_id: tid,
                        staker: user.clone(),
                        sold_to: Some(buyer),
                    }
                    .publish(&env);
                } else {
                    // No standing P2P bid: cleanly forfeit unpaid yield ticket & remove its weight from market.
                    if ticket.active {
                        if ticket.side {
                            market.yes_power = (market.yes_power - ticket.power).max(0);
                            market.yes_weight = (market.yes_weight - ticket.weight).max(0);
                        } else {
                            market.no_power = (market.no_power - ticket.power).max(0);
                            market.no_weight = (market.no_weight - ticket.weight).max(0);
                        }
                        env.storage()
                            .persistent()
                            .set(&DataKey::Market(ticket.market_id), &market);
                        ticket.active = false;
                    }
                    ticket.staker = None;
                    env.storage().persistent().set(&DataKey::Ticket(tid), &ticket);
                    uv.allocated_power = (uv.allocated_power - ticket.power).max(0);
                    unwound_count += 1;

                    TicketUnwound {
                        market_id: ticket.market_id,
                        ticket_id: tid,
                        staker: user.clone(),
                        sold_to: None,
                    }
                    .publish(&env);
                }
            }

            env.storage()
                .persistent()
                .set(&DataKey::UserActiveTickets(user.clone()), &remaining_active);
        }

        uv.principal = uv
            .principal
            .checked_sub(amount)
            .ok_or(VaultError::InsufficientPrincipal)?;
        if uv.allocated_power > uv.principal {
            uv.allocated_power = uv.principal;
        }
        Self::save_user_vault(&env, &user, &uv);

        let total: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalPrincipal)
            .unwrap_or(0);
        let next_total = (total - amount).max(0);
        env.storage()
            .instance()
            .set(&DataKey::TotalPrincipal, &next_total);

        Self::withdraw_from_blend(&env, &cfg, &user, amount);

        Withdrawn {
            user,
            amount,
            new_principal: uv.principal,
            auto_unwound: unwound_count,
        }
        .publish(&env);

        Ok(uv)
    }

    /// Called exclusively by safebet-p2p when a ticket is sold mid-game for USDC.
    /// Transfers yield ownership to `new_owner` and immediately frees the original staker's principal!
    pub fn transfer_ticket_from_p2p(
        env: Env,
        ticket_id: u64,
        from_owner: Address,
        new_owner: Address,
    ) -> Result<(), VaultError> {
        let cfg = Self::load_config(&env);
        let p2p_addr = cfg.p2p.ok_or(VaultError::NotAuthorized)?;
        p2p_addr.require_auth();

        let mut ticket = Self::load_ticket(&env, ticket_id)?;
        if !ticket.active || ticket.claimed {
            return Err(VaultError::TicketInactive);
        }
        if ticket.owner != from_owner {
            return Err(VaultError::NotTicketOwner);
        }
        let market = Self::load_market(&env, ticket.market_id)?;
        if market.status != MarketStatus::Open {
            return Err(VaultError::MarketNotOpen);
        }

        // Immediately unlock the original staker's Betting Power / Principal!
        if let Some(staker_addr) = ticket.staker.clone() {
            let mut staker_uv = Self::load_user_vault(&env, &staker_addr);
            staker_uv.allocated_power = (staker_uv.allocated_power - ticket.power).max(0);
            Self::save_user_vault(&env, &staker_addr, &staker_uv);
            Self::remove_vec_u64(&env, DataKey::UserActiveTickets(staker_addr), ticket_id);
            ticket.staker = None;
        }

        ticket.owner = new_owner.clone();
        env.storage()
            .persistent()
            .set(&DataKey::Ticket(ticket_id), &ticket);

        Self::remove_vec_u64(&env, DataKey::UserOwnedTickets(from_owner.clone()), ticket_id);
        Self::push_vec_u64(&env, DataKey::UserOwnedTickets(new_owner.clone()), ticket_id);

        TicketTransferred {
            market_id: ticket.market_id,
            ticket_id,
            from_owner,
            new_owner,
        }
        .publish(&env);

        Ok(())
    }

    /// Winner-Take-All Settlement (called by safebet-resolver or admin).
    /// Sweeps 100% of globally accrued Blend yield into this market's winning pot!
    pub fn settle_market(
        env: Env,
        caller: Address,
        market_id: u64,
        outcome: bool,
    ) -> Result<i128, VaultError> {
        caller.require_auth();
        let cfg = Self::load_config(&env);
        let is_admin = caller == cfg.admin;
        let is_resolver = cfg.resolver.as_ref() == Some(&caller);
        if !is_admin && !is_resolver {
            return Err(VaultError::NotAuthorized);
        }

        let mut market = Self::load_market(&env, market_id)?;
        if market.status != MarketStatus::Open {
            return Err(VaultError::MarketNotOpen);
        }

        let winning_weight = if outcome {
            market.yes_weight
        } else {
            market.no_weight
        };

        let surplus = Self::compute_accrued_yield(&env, &cfg);
        let mut pot_usdc: i128 = 0;

        // Only sweep yield if there are winners; otherwise 100% rolls over in Blend to the next round!
        if surplus > 0 && winning_weight > 0 {
            let vault_addr = env.current_contract_address();
            Self::withdraw_from_blend(&env, &cfg, &vault_addr, surplus);
            pot_usdc = surplus;

            let unclaimed: i128 = env
                .storage()
                .instance()
                .get(&DataKey::UnclaimedPots)
                .unwrap_or(0);
            env.storage()
                .instance()
                .set(&DataKey::UnclaimedPots, &(unclaimed + surplus));
        }

        market.status = MarketStatus::Resolved;
        market.outcome = Some(outcome);
        market.pot_usdc = pot_usdc;
        env.storage()
            .persistent()
            .set(&DataKey::Market(market_id), &market);

        MarketSettled {
            market_id,
            outcome,
            pot_usdc,
            yes_weight: market.yes_weight,
            no_weight: market.no_weight,
        }
        .publish(&env);

        Ok(pot_usdc)
    }

    /// Claim yield winnings on a resolved ticket (optionally auto-compounding straight into Blend!).
    pub fn claim_ticket(
        env: Env,
        user: Address,
        ticket_id: u64,
        auto_compound: bool,
    ) -> Result<i128, VaultError> {
        user.require_auth();
        let cfg = Self::load_config(&env);
        let mut ticket = Self::load_ticket(&env, ticket_id)?;
        if ticket.owner != user {
            return Err(VaultError::NotTicketOwner);
        }
        if ticket.claimed {
            return Err(VaultError::AlreadyClaimed);
        }

        let market = Self::load_market(&env, ticket.market_id)?;
        if market.status != MarketStatus::Resolved {
            return Err(VaultError::MarketNotResolved);
        }

        // Release staker power if still attached
        if let Some(staker_addr) = ticket.staker.clone() {
            let mut staker_uv = Self::load_user_vault(&env, &staker_addr);
            staker_uv.allocated_power = (staker_uv.allocated_power - ticket.power).max(0);
            Self::save_user_vault(&env, &staker_addr, &staker_uv);
            Self::remove_vec_u64(&env, DataKey::UserActiveTickets(staker_addr), ticket_id);
            ticket.staker = None;
        }

        ticket.claimed = true;
        env.storage()
            .persistent()
            .set(&DataKey::Ticket(ticket_id), &ticket);

        let won = ticket.active && market.outcome == Some(ticket.side);
        let winning_weight = if market.outcome == Some(true) {
            market.yes_weight
        } else {
            market.no_weight
        };

        let mut uv = Self::load_user_vault(&env, &user);
        let mut payout: i128 = 0;

        if won && winning_weight > 0 && market.pot_usdc > 0 {
            payout = market
                .pot_usdc
                .checked_mul(ticket.weight)
                .ok_or(VaultError::Overflow)?
                / winning_weight;

            if payout > 0 {
                let unclaimed: i128 = env
                    .storage()
                    .instance()
                    .get(&DataKey::UnclaimedPots)
                    .unwrap_or(0);
                env.storage()
                    .instance()
                    .set(&DataKey::UnclaimedPots, &(unclaimed - payout).max(0));

                uv.total_yield_won = uv
                    .total_yield_won
                    .checked_add(payout)
                    .ok_or(VaultError::Overflow)?;
                uv.wins += 1;
                uv.streak += 1;

                if auto_compound {
                    let vault_addr = env.current_contract_address();
                    Self::supply_vault_balance_to_blend(&env, &cfg, &vault_addr, payout);
                    uv.principal = uv.principal.checked_add(payout).ok_or(VaultError::Overflow)?;
                    let total: i128 = env
                        .storage()
                        .instance()
                        .get(&DataKey::TotalPrincipal)
                        .unwrap_or(0);
                    env.storage()
                        .instance()
                        .set(&DataKey::TotalPrincipal, &(total + payout));
                } else {
                    let usdc = token::Client::new(&env, &cfg.usdc_token);
                    usdc.transfer(&env.current_contract_address(), &user, &payout);
                }
            }
        } else {
            uv.streak = 0;
        }

        Self::save_user_vault(&env, &user, &uv);

        TicketClaimed {
            market_id: ticket.market_id,
            user,
            ticket_id,
            payout,
            won,
        }
        .publish(&env);

        Ok(payout)
    }

    // ---------- Read-Only Views ----------

    pub fn get_config(env: Env) -> VaultConfig {
        Self::load_config(&env)
    }

    pub fn get_user_vault(env: Env, user: Address) -> UserVault {
        Self::load_user_vault(&env, &user)
    }

    pub fn get_market(env: Env, market_id: u64) -> Result<Market, VaultError> {
        Self::load_market(&env, market_id)
    }

    pub fn get_ticket(env: Env, ticket_id: u64) -> Result<Ticket, VaultError> {
        Self::load_ticket(&env, ticket_id)
    }

    pub fn get_user_tickets(env: Env, user: Address) -> Vec<u64> {
        env.storage()
            .persistent()
            .get(&DataKey::UserOwnedTickets(user))
            .unwrap_or_else(|| Vec::new(&env))
    }

    pub fn get_stats(env: Env) -> VaultStats {
        let cfg = Self::load_config(&env);
        let total_principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalPrincipal)
            .unwrap_or(0);
        let dust_buffer: i128 = env
            .storage()
            .instance()
            .get(&DataKey::DustBuffer)
            .unwrap_or(0);
        let unclaimed_pots: i128 = env
            .storage()
            .instance()
            .get(&DataKey::UnclaimedPots)
            .unwrap_or(0);
        let next_market: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextMarketId)
            .unwrap_or(1);
        let next_ticket: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextTicketId)
            .unwrap_or(1);
        let blend_underlying = Self::blend_underlying(&env, &cfg);
        let accrued_yield = (blend_underlying - total_principal - dust_buffer).max(0);

        VaultStats {
            total_principal,
            dust_buffer,
            blend_underlying,
            accrued_yield,
            unclaimed_pots,
            market_count: next_market.saturating_sub(1),
            ticket_count: next_ticket.saturating_sub(1),
        }
    }

    // ---------- Internal Helpers ----------

    fn load_config(env: &Env) -> VaultConfig {
        env.storage().instance().get(&DataKey::Config).unwrap()
    }

    fn load_user_vault(env: &Env, user: &Address) -> UserVault {
        env.storage()
            .persistent()
            .get(&DataKey::UserVault(user.clone()))
            .unwrap_or(UserVault {
                principal: 0,
                allocated_power: 0,
                total_yield_won: 0,
                wins: 0,
                streak: 0,
            })
    }

    fn save_user_vault(env: &Env, user: &Address, uv: &UserVault) {
        env.storage()
            .persistent()
            .set(&DataKey::UserVault(user.clone()), uv);
    }

    fn load_market(env: &Env, id: u64) -> Result<Market, VaultError> {
        env.storage()
            .persistent()
            .get(&DataKey::Market(id))
            .ok_or(VaultError::MarketNotFound)
    }

    fn load_ticket(env: &Env, id: u64) -> Result<Ticket, VaultError> {
        env.storage()
            .persistent()
            .get(&DataKey::Ticket(id))
            .ok_or(VaultError::TicketNotFound)
    }

    fn blend_underlying(env: &Env, cfg: &VaultConfig) -> i128 {
        let blend = BlendPoolClient::new(env, &cfg.blend_pool);
        let reserve = blend.get_reserve(&cfg.usdc_token);
        let positions = blend.get_positions(&env.current_contract_address());
        let b_tokens = positions.supply.get(reserve.config.index).unwrap_or(0);
        if b_tokens <= 0 {
            return 0;
        }
        b_tokens.saturating_mul(reserve.data.b_rate) / SCALAR_12
    }

    fn compute_accrued_yield(env: &Env, cfg: &VaultConfig) -> i128 {
        let total_principal: i128 = env
            .storage()
            .instance()
            .get(&DataKey::TotalPrincipal)
            .unwrap_or(0);
        let dust_buffer: i128 = env
            .storage()
            .instance()
            .get(&DataKey::DustBuffer)
            .unwrap_or(0);
        let underlying = Self::blend_underlying(env, cfg);
        (underlying - total_principal - dust_buffer).max(0)
    }

    fn supply_to_blend(env: &Env, cfg: &VaultConfig, from: &Address, amount: i128) {
        let vault_addr = env.current_contract_address();
        let usdc = token::Client::new(env, &cfg.usdc_token);
        usdc.transfer(from, &vault_addr, &amount);
        Self::supply_vault_balance_to_blend(env, cfg, &vault_addr, amount);
    }

    fn supply_vault_balance_to_blend(
        env: &Env,
        cfg: &VaultConfig,
        vault_addr: &Address,
        amount: i128,
    ) {
        env.authorize_as_current_contract(vec![
            env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: cfg.usdc_token.clone(),
                    fn_name: symbol_short!("transfer"),
                    args: (vault_addr.clone(), cfg.blend_pool.clone(), amount).into_val(env),
                },
                sub_invocations: vec![env],
            }),
        ]);
        let blend = BlendPoolClient::new(env, &cfg.blend_pool);
        let reqs = vec![
            env,
            Request {
                address: cfg.usdc_token.clone(),
                amount,
                request_type: BLEND_SUPPLY,
            },
        ];
        blend.submit(vault_addr, vault_addr, vault_addr, &reqs);
    }

    fn withdraw_from_blend(env: &Env, cfg: &VaultConfig, to: &Address, amount: i128) {
        let vault_addr = env.current_contract_address();
        let blend = BlendPoolClient::new(env, &cfg.blend_pool);
        let reqs = vec![
            env,
            Request {
                address: cfg.usdc_token.clone(),
                amount,
                request_type: BLEND_WITHDRAW,
            },
        ];
        blend.submit(&vault_addr, &vault_addr, to, &reqs);
    }

    fn release_resolved_power_internal(env: &Env, user: &Address) -> Result<(), VaultError> {
        let active_list: Vec<u64> = env
            .storage()
            .persistent()
            .get(&DataKey::UserActiveTickets(user.clone()))
            .unwrap_or_else(|| Vec::new(env));
        if active_list.is_empty() {
            return Ok(());
        }

        let mut uv = Self::load_user_vault(env, user);
        let mut still_active = Vec::new(env);
        let mut changed = false;

        for tid in active_list.iter() {
            let mut ticket = Self::load_ticket(env, tid)?;
            if ticket.staker.as_ref() != Some(user) {
                changed = true;
                continue;
            }
            let market = Self::load_market(env, ticket.market_id)?;
            if market.status != MarketStatus::Open {
                uv.allocated_power = (uv.allocated_power - ticket.power).max(0);
                ticket.staker = None;
                env.storage().persistent().set(&DataKey::Ticket(tid), &ticket);
                changed = true;
            } else {
                still_active.push_back(tid);
            }
        }

        if changed {
            Self::save_user_vault(env, user, &uv);
            env.storage()
                .persistent()
                .set(&DataKey::UserActiveTickets(user.clone()), &still_active);
        }
        Ok(())
    }

    fn push_vec_u64(env: &Env, key: DataKey, val: u64) {
        let mut list: Vec<u64> = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| Vec::new(env));
        list.push_back(val);
        env.storage().persistent().set(&key, &list);
    }

    fn remove_vec_u64(env: &Env, key: DataKey, val: u64) {
        let list: Vec<u64> = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| Vec::new(env));
        let mut next = Vec::new(env);
        for item in list.iter() {
            if item != val {
                next.push_back(item);
            }
        }
        env.storage().persistent().set(&key, &next);
    }
}

#[cfg(test)]
mod test;
