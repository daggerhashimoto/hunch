import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { ChevronRight, Plus, ShareIcon } from "./Icons";
import { Amount, Asset, Back, Choice, Confirm, Empty, Prediction, Stat, useApp } from "./Common";
import { Flip, HoverEffect, StatefulButton, Tabs } from "./Aceternity";
import { bestBid, cash, isPrice, payout, prediction, sideText, valid, when } from "../lib/market";

function TradeList({ children, ...props }) {
  const [mobile, setMobile] = useState(() => matchMedia("(max-width:759px)").matches);
  useEffect(() => {
    const query = matchMedia("(max-width:759px)");
    const update = () => setMobile(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return (
    <>
      <HoverEffect {...props}>{mobile ? children : null}</HoverEffect>
      {!mobile && children}
    </>
  );
}
function ticketStatus(t, m, now) {
  if (!t.active) return "Closed";
  if (!m) return "Unavailable";
  if (m.status === "Resolved")
    return m.outcome === t.side
      ? t.claimed
        ? "Won · Claimed"
        : "Won"
      : t.claimed
        ? "Missed · Acknowledged"
        : "Missed";
  if (m.expiryTs <= now) return "Awaiting settlement";
  return t.listedAskUsdc ? "Listed · " + cash(t.listedAskUsdc) : "Active";
}
export function Picks() {
  const { pf, markets, free, now } = useApp();
  const [tab, setTab] = useState("All");
  const [id, select] = useState();
  const tickets = [...pf.tickets]
    .reverse()
    .map((t) => ({ ...t, m: markets.find((x) => x.id === t.marketId) }))
    .filter((t) => {
      const active = t.active && t.m?.status === "Open";
      return tab === "All" || (tab === "Active" ? active : !active);
    });
  const t = tickets.find((t) => t.id === id) || tickets[0];
  return (
    <div className="wide">
      <h1>My picks</h1>
      <p>{cash(free)} available</p>
      <Tabs items={["All", "Active", "Settled"]} value={tab} onChange={setTab} />
      {!tickets.length ? (
        <Empty>No {tab === "All" ? "" : tab.toLowerCase()} picks yet.</Empty>
      ) : (
        <div className="split top trading">
          <TradeList
            items={tickets}
            selected={t.id}
            onSelect={(item) => select(item.id)}
            render={(item) => (
              <>
                <Asset market={item.m} />
                <span className="rowname">
                  {item.m ? <Prediction market={item.m} side={item.side} /> : "Pick #" + item.id}
                  <small>
                    {cash(item.powerUsdc)} · {ticketStatus(item, item.m, now)}
                  </small>
                </span>
                <ChevronRight size={17} />
              </>
            )}
          >
            <Ticket key={t.id} t={t} />
          </TradeList>
        </div>
      )}
    </div>
  );
}
function Ticket({ t }) {
  const { session, go, setShare, transact, busy, now, clearError } = useApp();
  const [mode, setMode] = useState("");
  const [compound, setCompound] = useState(true);
  const [value, setValue] = useState(String(t.listedAskUsdc || ""));
  const { m } = t;
  if (!m) return <p>Market details unavailable.</p>;
  const bid = bestBid(m, t, session.address);
  const won = t.active && m.outcome === t.side;
  const ticketId = t.id;
  const close = () => {
    clearError();
    setMode("");
  };
  const sell = mode === "list";
  const canTrade = t.active && m.status === "Open" && m.expiryTs > now;
  const offerCurrent = m.bids.some(
    (b) => b.bidId === mode?.bidId && b.offerUsdc === mode?.offerUsdc && b.buyer !== session.address,
  );
  return (
    <motion.div className="stack" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
      <h2 className="desktop"><Prediction market={m} side={t.side} /></h2>
      <p>
        #{t.id} · {cash(t.powerUsdc)} · {when(m.expiryTs, now)}
      </p>
      {m.status === "Resolved" ? (
        <>
          <h2 className={won ? "mint" : ""}>{won ? "+" + cash(payout(m, t)) : "No prize"}</h2>
          <Stat label="Outcome">
            <span data-positive={m.outcome}>{sideText(m.outcome)}</span>
          </Stat>
          {!t.claimed && t.active && (
            <>
              {won && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={compound}
                    onChange={(e) => setCompound(e.target.checked)}
                  />
                  Add winnings to vault
                </label>
              )}
              <StatefulButton
                busy={!!busy}
                onClick={() =>
                  transact(
                    "claim_ticket",
                    { ticketId, autoCompound: compound },
                    won ? "Winnings claimed" : "Result acknowledged",
                  )
                }
              >
                {won ? (compound ? "Claim to vault" : "Claim to wallet") : "Acknowledge"}
              </StatefulButton>
            </>
          )}
          {t.claimed && <p>{won ? "Winnings claimed" : "Result acknowledged"}</p>}
        </>
      ) : canTrade ? (
        <>
          {bid && (
            <>
              <Stat label="Best offer">{cash(bid.offerUsdc)}</Stat>
              <StatefulButton onClick={() => setMode(bid)}>Cash out</StatefulButton>
            </>
          )}
          <StatefulButton secondary={!!bid} onClick={() => setMode("list")}>
            {t.listedAskUsdc ? "Edit price" : "List for sale"}
          </StatefulButton>
          {t.listedAskUsdc > 0 && (
            <button className="text" onClick={() => setMode("cancel")}>
              Cancel listing
            </button>
          )}
          <p>
            Selling transfers your prize rights.
            {t.staker ? " The assigned USDC becomes available again." : ""}
          </p>
        </>
      ) : (
        <p>
          {t.active && m.status === "Open"
            ? "Trading ended. Waiting for the result."
            : "This pick is closed."}
        </p>
      )}
      {t.active && (
        <button
          className="text"
          onClick={() => {
            setShare({ ...m, side: t.side, amount: t.powerUsdc });
            go("share");
          }}
        >
          <ShareIcon size={17} />
          Share pick
        </button>
      )}
      {mode && (
        <Confirm
          title={sell ? "Set sale price" : mode === "cancel" ? "Remove listing?" : "Cash out?"}
          close={close}
          label={
            sell
              ? "Post listing"
              : mode === "cancel"
                ? "Remove listing"
                : "Accept " + cash(mode.offerUsdc)
          }
          disabled={
            !canTrade ||
            (sell ? !valid(value) || +value < 0.1 : mode === "cancel" ? !t.listedAskUsdc : !offerCurrent)
          }
          onConfirm={() => {
            if (sell)
              transact("list_ticket", { ticketId, askUsdc: +value }, "Listed for " + cash(value), close);
            else if (mode === "cancel")
              transact("cancel_listing", { ticketId }, "Listing removed", close);
            else
              transact(
                "accept_bid",
                { ticketId, bidId: mode.bidId },
                "Sold for " + cash(mode.offerUsdc),
                close,
              );
          }}
        >
          <h3><Prediction market={m} side={t.side} /></h3>
          {!canTrade ? (
            <p className="error">This pick closed.</p>
          ) : (
            typeof mode === "object" &&
            !offerCurrent && <p className="error">That offer is no longer available.</p>
          )}
          {sell && <Amount value={value} onChange={setValue} min={0.1} choices={[0.25, 0.5, 1, 2]} />}
          <p>
            {mode === "cancel"
              ? "You keep this pick."
              : "Once sold, you give up the prize for this pick."}
          </p>
        </Confirm>
      )}
    </motion.div>
  );
}
export function Exchange() {
  const { markets, session, go, transact, now, pf, accountError } = useApp();
  const [tab, setTab] = useState("For sale");
  const [id, setId] = useState(null);
  const [buy, setBuy] = useState(null);
  const [cancel, setCancel] = useState(null);
  const selling = tab === "For sale";
  // An unfilled bid still belongs to its bidder after settlement. Keep its
  // refund action reachable even when the market no longer permits trades.
  const list = markets.flatMap((m) => {
    const tradable = m.status === "Open" && m.expiryTs > now;
    const orders = selling ? m.listings : m.bids;
    return orders
      .filter((l) => tradable || (!selling && l.buyer === session?.address))
      .map((l) => ({ ...l, m, id: l.ticketId ?? l.bidId }));
  });
  const selected = list.find((l) => l.id === id) || list[0];
  const canCancel =
    cancel &&
    list.some(
      (l) =>
        l.bidId === cancel.bidId && l.buyer === session?.address && l.offerUsdc === cancel.offerUsdc,
    );
  const unchanged =
    buy &&
    list.some(
      (l) => l.ticketId === buy.ticketId && l.askUsdc === buy.askUsdc && l.seller === buy.seller,
    );
  return (
    <div className="wide">
      <Back to="markets">Markets</Back>
      <div className="between">
        <h1>Ticket exchange</h1>
        <button className="small" onClick={() => go("bid")}>
          <Plus size={16} /> Bid
        </button>
      </div>
      <p>You buy prize rights only. You can lose the purchase price.</p>
      <Tabs
        items={["For sale", "Standing bids"]}
        value={tab}
        onChange={(v) => {
          setId(null);
          setTab(v);
        }}
      />
      {!selected ? (
        <Empty label="Place a bid" action={() => go("bid")}>
          No {selling ? "listings" : "bids"} on open markets.
        </Empty>
      ) : (
        <div className="split top trading">
          <TradeList
            items={list}
            selected={selected.id}
            onSelect={(l) => setId(l.id)}
            render={(l) => (
              <>
                <Asset market={l.m} />
                <span className="rowname">
                  <Prediction market={l.m} side={l.side} />
                  <small>
                    #{l.id} · {when(l.m.expiryTs, now)}
                    {!selling && l.buyer === session?.address && " · Yours"}
                  </small>
                </span>
                <strong>{cash(l.askUsdc ?? l.offerUsdc)}</strong>
              </>
            )}
          >
            <motion.div
              className="stack"
              key={selected.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
            >
              <h2 className="desktop">
                {isPrice(selected.m) ? prediction(selected.m, true) + "?" : selected.m.question}
              </h2>
              <Stat label="Side">
                <span data-positive={selected.side}>{sideText(selected.side)}</span>
              </Stat>
              {selling ? (
                <>
                  <Stat label="Original pick">{cash(selected.powerUsdc)}</Stat>
                  <Stat label="Price">{cash(selected.askUsdc)}</Stat>
                  {selected.seller === session?.address ? (
                    <button className="text" onClick={() => go("picks")}>
                      Manage my pick
                    </button>
                  ) : (
                    <StatefulButton onClick={() => (session ? setBuy(selected) : go("join"))}>
                      Review purchase
                    </StatefulButton>
                  )}
                </>
              ) : (
                <>
                  <Stat label="Offer">{cash(selected.offerUsdc)}</Stat>
                  {selected.buyer === session?.address ? (
                    <>
                      <p>
                        {selected.m.status === "Open" && selected.m.expiryTs > now
                          ? "Your standing bid"
                          : "This round ended"}
                        . Cancel to return the held USDC to your wallet.
                      </p>
                      <StatefulButton onClick={() => setCancel(selected)}>Cancel bid</StatefulButton>
                    </>
                  ) : (
                    <>
                      <p>Eligible picks can accept this offer in My picks.</p>
                      <StatefulButton onClick={() => go("picks")}>My picks</StatefulButton>
                    </>
                  )}
                </>
              )}
              <button className="text" onClick={() => go("bid")}>
                Place a bid
              </button>
            </motion.div>
          </TradeList>
        </div>
      )}
      {buy && (
        <Confirm
          title="Buy this pick?"
          close={() => setBuy(null)}
          label={"Buy for " + cash(buy.askUsdc)}
          disabled={!unchanged || !pf || accountError || pf.walletUsdc < buy.askUsdc}
          onConfirm={() =>
            transact("buy_ticket", { ticketId: buy.ticketId }, "Pick purchased", () => {
              setBuy(null);
              go("picks", true);
            })
          }
        >
          <h3><Prediction market={buy.m} side={buy.side} /></h3>
          <Stat label="Wallet">{cash(pf?.walletUsdc)}</Stat>
          <p>
            {accountError
              ? "Couldn’t load your wallet. Check Account and try again."
              : !unchanged
                ? "Listing changed. Refresh your selection."
                : pf?.walletUsdc < buy.askUsdc
                  ? "Not enough USDC in your wallet."
                  : "The purchase price comes from your wallet. A wrong pick pays nothing."}
          </p>
        </Confirm>
      )}
      {cancel && (
        <Confirm
          title="Cancel this bid?"
          close={() => setCancel(null)}
          label={"Return " + cash(cancel.offerUsdc)}
          disabled={!canCancel}
          onConfirm={() =>
            transact(
              "cancel_bid",
              { bidId: cancel.bidId, marketId: cancel.m.id },
              "Bid canceled · " + cash(cancel.offerUsdc) + " returned",
              () => setCancel(null),
            )
          }
        >
          <h3><Prediction market={cancel.m} side={cancel.side} /></h3>
          <p>
            {canCancel
              ? "Your offer will be removed and the full amount returned to your wallet."
              : "This bid is no longer available."}
          </p>
        </Confirm>
      )}
    </div>
  );
}
export function Bid() {
  const { markets, transact, go, pf, now } = useApp();
  const list = markets.filter((m) => m.status === "Open" && m.expiryTs > now);
  const [id, select] = useState(list[0]?.id);
  const [side, choose] = useState(true);
  const [offer, set] = useState("1.75");
  const [review, show] = useState(false);
  const m = list.find((m) => m.id === id);
  return (
    <div className="center narrow">
      <Back to="exchange">Ticket exchange</Back>
      <h1>Offer</h1>
      <Amount value={offer} onChange={set} min={0.25} choices={[0.25, 0.5, 1, 2]} />
      <Choice
        title="Choose side"
        positive={side}
        value={side}
        onChange={choose}
        options={[
          [true, "Yes"],
          [false, "No"],
        ]}
      >
        <Flip text={sideText(side)} />
      </Choice>
      <Choice
        title="Select market"
        value={id}
        onChange={select}
        options={list.map((m) => [
          m.id,
          "#" + m.id + " · " + (isPrice(m) ? prediction(m, true) + "?" : m.question),
        ])}
      >
        {m ? (isPrice(m) ? prediction(m, true) + "?" : m.question) : "Select market"}
      </Choice>
      <p>
        Funds are held in escrow. A matching sale fills your bid automatically. You can lose the full
        bid.
      </p>
      <StatefulButton disabled={!m || !valid(offer) || +offer < 0.25} onClick={() => show(true)}>
        Review bid
      </StatefulButton>
      {review && (
        <Confirm
          title="Place standing bid?"
          label={"Lock " + cash(offer)}
          close={() => show(false)}
          disabled={!m || !pf || pf.walletUsdc < +offer}
          onConfirm={() =>
            transact(
              "place_bid",
              { marketId: id, side, offerUsdc: +offer, minWeight: "100000000" },
              "Bid placed",
              () => go("exchange", true),
            )
          }
        >
          <h3>{m ? <Prediction market={m} side={side} /> : "Market closed"}</h3>
          <Stat label="Wallet">{cash(pf?.walletUsdc)}</Stat>
          {pf?.walletUsdc < +offer && <p>Not enough USDC in your wallet.</p>}
        </Confirm>
      )}
    </div>
  );
}
