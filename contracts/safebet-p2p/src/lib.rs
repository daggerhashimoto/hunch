#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype, token,
    Address, Env, Vec,
};

// ---------- SafeBet Vault Cross-Contract Client ----------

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

#[contractclient(name = "VaultP2pClient")]
pub trait VaultP2pInterface {
    fn get_ticket(env: Env, ticket_id: u64) -> Ticket;
    fn transfer_ticket_from_p2p(
        env: Env,
        ticket_id: u64,
        from_owner: Address,
        new_owner: Address,
    );
}

// ---------- P2P Ticket Market Types ----------

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum P2pError {
    NotAuthorized = 1,
    InvalidPrice = 2,
    NotTicketOwner = 3,
    TicketInactive = 4,
    ListingNotFound = 5,
    BidNotFound = 6,
    BidSideMismatch = 7,
    InsufficientBidEscrow = 8,
    TicketBelowBidMin = 9,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct P2pConfig {
    pub vault: Address,
    pub usdc_token: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Listing {
    pub ticket_id: u64,
    pub market_id: u64,
    pub seller: Address,
    pub side: bool,
    pub power: i128,
    pub weight: i128,
    pub ask_usdc: i128,
    pub active: bool,
}

/// Standing USDC buy bid for any ticket on `(market_id, side)` with `weight >= min_weight`.
/// Enables instant 1-tap Cash Out and automatic fill during `vault.withdraw()`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BuyBid {
    pub bid_id: u64,
    pub market_id: u64,
    pub buyer: Address,
    pub side: bool,
    pub min_weight: i128,
    pub offer_usdc: i128,
    pub active: bool,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Config,
    NextBidId,
    Listing(u64),
    MarketListings(u64),
    Bid(u64),
    MarketSideBids(u64, bool),
}

// ---------- Events ----------

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TicketListed {
    #[topic]
    pub market_id: u64,
    #[topic]
    pub ticket_id: u64,
    pub seller: Address,
    pub side: bool,
    pub ask_usdc: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TicketSold {
    #[topic]
    pub market_id: u64,
    #[topic]
    pub ticket_id: u64,
    pub seller: Address,
    pub buyer: Address,
    pub price_usdc: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BidPlaced {
    #[topic]
    pub market_id: u64,
    pub bid_id: u64,
    pub buyer: Address,
    pub side: bool,
    pub min_weight: i128,
    pub offer_usdc: i128,
}

#[contract]
pub struct SafeBetP2p;

#[contractimpl]
impl SafeBetP2p {
    pub fn __constructor(env: Env, vault: Address, usdc_token: Address) {
        let cfg = P2pConfig { vault, usdc_token };
        env.storage().instance().set(&DataKey::Config, &cfg);
        env.storage().instance().set(&DataKey::NextBidId, &1_u64);
    }

    /// List an active YES/NO yield ticket for sale in USDC.
    pub fn list_ticket(
        env: Env,
        seller: Address,
        ticket_id: u64,
        ask_usdc: i128,
    ) -> Result<Listing, P2pError> {
        seller.require_auth();
        if ask_usdc <= 0 {
            return Err(P2pError::InvalidPrice);
        }
        let cfg = Self::load_config(&env);
        let vault = VaultP2pClient::new(&env, &cfg.vault);
        let ticket = vault.get_ticket(&ticket_id);
        if !ticket.active || ticket.claimed {
            return Err(P2pError::TicketInactive);
        }
        if ticket.owner != seller {
            return Err(P2pError::NotTicketOwner);
        }

        let listing = Listing {
            ticket_id,
            market_id: ticket.market_id,
            seller: seller.clone(),
            side: ticket.side,
            power: ticket.power,
            weight: ticket.weight,
            ask_usdc,
            active: true,
        };
        env.storage()
            .persistent()
            .set(&DataKey::Listing(ticket_id), &listing);
        Self::push_unique(&env, DataKey::MarketListings(ticket.market_id), ticket_id);

        TicketListed {
            market_id: ticket.market_id,
            ticket_id,
            seller,
            side: ticket.side,
            ask_usdc,
        }
        .publish(&env);

        Ok(listing)
    }

    pub fn cancel_listing(env: Env, seller: Address, ticket_id: u64) -> Result<(), P2pError> {
        seller.require_auth();
        let mut listing: Listing = env
            .storage()
            .persistent()
            .get(&DataKey::Listing(ticket_id))
            .ok_or(P2pError::ListingNotFound)?;
        if listing.seller != seller {
            return Err(P2pError::NotTicketOwner);
        }
        listing.active = false;
        env.storage()
            .persistent()
            .set(&DataKey::Listing(ticket_id), &listing);
        Ok(())
    }

    /// Buy a listed ticket: pays `ask_usdc` directly to seller and unlocks seller's principal on vault!
    pub fn buy_ticket(env: Env, buyer: Address, ticket_id: u64) -> Result<(), P2pError> {
        buyer.require_auth();
        let mut listing: Listing = env
            .storage()
            .persistent()
            .get(&DataKey::Listing(ticket_id))
            .ok_or(P2pError::ListingNotFound)?;
        if !listing.active {
            return Err(P2pError::ListingNotFound);
        }

        let cfg = Self::load_config(&env);
        let usdc = token::Client::new(&env, &cfg.usdc_token);
        usdc.transfer(&buyer, &listing.seller, &listing.ask_usdc);

        let vault = VaultP2pClient::new(&env, &cfg.vault);
        vault.transfer_ticket_from_p2p(&ticket_id, &listing.seller, &buyer);

        listing.active = false;
        env.storage()
            .persistent()
            .set(&DataKey::Listing(ticket_id), &listing);

        TicketSold {
            market_id: listing.market_id,
            ticket_id,
            seller: listing.seller,
            buyer,
            price_usdc: listing.ask_usdc,
        }
        .publish(&env);

        Ok(())
    }

    /// Place an escrowed USDC buy bid for any ticket on `(market_id, side)` meeting `min_weight`.
    pub fn place_bid(
        env: Env,
        buyer: Address,
        market_id: u64,
        side: bool,
        min_weight: i128,
        offer_usdc: i128,
    ) -> Result<u64, P2pError> {
        buyer.require_auth();
        if offer_usdc <= 0 || min_weight <= 0 {
            return Err(P2pError::InvalidPrice);
        }

        let cfg = Self::load_config(&env);
        let usdc = token::Client::new(&env, &cfg.usdc_token);
        usdc.transfer(&buyer, &env.current_contract_address(), &offer_usdc);

        let bid_id: u64 = env
            .storage()
            .instance()
            .get(&DataKey::NextBidId)
            .unwrap_or(1);
        env.storage()
            .instance()
            .set(&DataKey::NextBidId, &(bid_id + 1));

        let bid = BuyBid {
            bid_id,
            market_id,
            buyer: buyer.clone(),
            side,
            min_weight,
            offer_usdc,
            active: true,
        };
        env.storage().persistent().set(&DataKey::Bid(bid_id), &bid);
        Self::push_unique(&env, DataKey::MarketSideBids(market_id, side), bid_id);

        BidPlaced {
            market_id,
            bid_id,
            buyer,
            side,
            min_weight,
            offer_usdc,
        }
        .publish(&env);

        Ok(bid_id)
    }

    pub fn cancel_bid(env: Env, buyer: Address, bid_id: u64) -> Result<(), P2pError> {
        buyer.require_auth();
        let mut bid: BuyBid = env
            .storage()
            .persistent()
            .get(&DataKey::Bid(bid_id))
            .ok_or(P2pError::BidNotFound)?;
        if !bid.active {
            return Err(P2pError::BidNotFound);
        }
        if bid.buyer != buyer {
            return Err(P2pError::NotAuthorized);
        }

        bid.active = false;
        env.storage().persistent().set(&DataKey::Bid(bid_id), &bid);

        let cfg = Self::load_config(&env);
        let usdc = token::Client::new(&env, &cfg.usdc_token);
        usdc.transfer(&env.current_contract_address(), &buyer, &bid.offer_usdc);
        Ok(())
    }

    /// Instant 1-Tap Cash Out: seller accepts a standing USDC bid immediately!
    pub fn accept_bid(
        env: Env,
        seller: Address,
        ticket_id: u64,
        bid_id: u64,
    ) -> Result<i128, P2pError> {
        seller.require_auth();
        let mut bid: BuyBid = env
            .storage()
            .persistent()
            .get(&DataKey::Bid(bid_id))
            .ok_or(P2pError::BidNotFound)?;
        if !bid.active {
            return Err(P2pError::BidNotFound);
        }

        let cfg = Self::load_config(&env);
        let vault = VaultP2pClient::new(&env, &cfg.vault);
        let ticket = vault.get_ticket(&ticket_id);
        if !ticket.active || ticket.claimed {
            return Err(P2pError::TicketInactive);
        }
        if ticket.owner != seller {
            return Err(P2pError::NotTicketOwner);
        }
        if ticket.market_id != bid.market_id || ticket.side != bid.side {
            return Err(P2pError::BidSideMismatch);
        }
        if ticket.weight < bid.min_weight {
            return Err(P2pError::TicketBelowBidMin);
        }

        bid.active = false;
        env.storage().persistent().set(&DataKey::Bid(bid_id), &bid);

        // Cancel any open ask listing for this ticket
        if let Some(mut listing) = env
            .storage()
            .persistent()
            .get::<DataKey, Listing>(&DataKey::Listing(ticket_id))
        {
            listing.active = false;
            env.storage()
                .persistent()
                .set(&DataKey::Listing(ticket_id), &listing);
        }

        let usdc = token::Client::new(&env, &cfg.usdc_token);
        usdc.transfer(&env.current_contract_address(), &seller, &bid.offer_usdc);

        vault.transfer_ticket_from_p2p(&ticket_id, &seller, &bid.buyer);

        TicketSold {
            market_id: bid.market_id,
            ticket_id,
            seller,
            buyer: bid.buyer,
            price_usdc: bid.offer_usdc,
        }
        .publish(&env);

        Ok(bid.offer_usdc)
    }

    /// Reentrancy-free auto-fill hook called exclusively by `safebet-vault::withdraw()`.
    /// Finds the highest eligible standing bid, pays USDC directly to `seller`, and returns `Some(buyer)`.
    pub fn try_auto_fill_for_vault(
        env: Env,
        ticket_id: u64,
        market_id: u64,
        seller: Address,
        side: bool,
        weight: i128,
    ) -> Option<Address> {
        let cfg = Self::load_config(&env);
        cfg.vault.require_auth();

        let bids: Vec<u64> = env
            .storage()
            .persistent()
            .get(&DataKey::MarketSideBids(market_id, side))
            .unwrap_or_else(|| Vec::new(&env));

        let mut best_bid: Option<BuyBid> = None;
        for bid_id in bids.iter() {
            if let Some(b) = env
                .storage()
                .persistent()
                .get::<DataKey, BuyBid>(&DataKey::Bid(bid_id))
            {
                if b.active && b.buyer != seller && weight >= b.min_weight {
                    let is_better = match &best_bid {
                        None => true,
                        Some(curr) => b.offer_usdc > curr.offer_usdc,
                    };
                    if is_better {
                        best_bid = Some(b);
                    }
                }
            }
        }

        let mut winning_bid = best_bid?;
        winning_bid.active = false;
        env.storage()
            .persistent()
            .set(&DataKey::Bid(winning_bid.bid_id), &winning_bid);

        if let Some(mut listing) = env
            .storage()
            .persistent()
            .get::<DataKey, Listing>(&DataKey::Listing(ticket_id))
        {
            listing.active = false;
            env.storage()
                .persistent()
                .set(&DataKey::Listing(ticket_id), &listing);
        }

        let usdc = token::Client::new(&env, &cfg.usdc_token);
        usdc.transfer(
            &env.current_contract_address(),
            &seller,
            &winning_bid.offer_usdc,
        );

        TicketSold {
            market_id,
            ticket_id,
            seller,
            buyer: winning_bid.buyer.clone(),
            price_usdc: winning_bid.offer_usdc,
        }
        .publish(&env);

        Some(winning_bid.buyer)
    }

    // ---------- Views ----------

    pub fn get_listing(env: Env, ticket_id: u64) -> Option<Listing> {
        env.storage().persistent().get(&DataKey::Listing(ticket_id))
    }

    pub fn get_market_listings(env: Env, market_id: u64) -> Vec<Listing> {
        let ids: Vec<u64> = env
            .storage()
            .persistent()
            .get(&DataKey::MarketListings(market_id))
            .unwrap_or_else(|| Vec::new(&env));
        let mut out = Vec::new(&env);
        for id in ids.iter() {
            if let Some(l) = env
                .storage()
                .persistent()
                .get::<DataKey, Listing>(&DataKey::Listing(id))
            {
                if l.active {
                    out.push_back(l);
                }
            }
        }
        out
    }

    pub fn get_market_bids(env: Env, market_id: u64, side: bool) -> Vec<BuyBid> {
        let ids: Vec<u64> = env
            .storage()
            .persistent()
            .get(&DataKey::MarketSideBids(market_id, side))
            .unwrap_or_else(|| Vec::new(&env));
        let mut out = Vec::new(&env);
        for id in ids.iter() {
            if let Some(b) = env
                .storage()
                .persistent()
                .get::<DataKey, BuyBid>(&DataKey::Bid(id))
            {
                if b.active {
                    out.push_back(b);
                }
            }
        }
        out
    }

    fn load_config(env: &Env) -> P2pConfig {
        env.storage().instance().get(&DataKey::Config).unwrap()
    }

    fn push_unique(env: &Env, key: DataKey, val: u64) {
        let mut list: Vec<u64> = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| Vec::new(env));
        for item in list.iter() {
            if item == val {
                return;
            }
        }
        list.push_back(val);
        env.storage().persistent().set(&key, &list);
    }
}

#[cfg(test)]
mod test;
