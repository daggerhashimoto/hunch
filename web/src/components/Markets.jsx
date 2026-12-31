import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Check,
  CheckCircle,
  ChevronDown,
  ChevronRight,
  ExchangeIcon,
  Info,
  Minus,
  Pencil,
  Plus,
  Search,
  Trophy,
  X,
} from "./Icons";
import { AnimatedModal, Flip, HoverEffect, Key, StatefulButton, Tabs } from "./Aceternity";
import { Amount, Asset, Back, Choice, Empty, Prediction, Stat, useApp } from "./Common";
import { ClosedMarket, Deadline, Details, PickSummary, PrizePool } from "./MarketInfo";
import {
  cash,
  direction,
  fullPrice,
  isPrice,
  marketGroups,
  marketStage,
  open,
  prediction,
  price,
  quotePrice,
  round,
  shareEstimate,
  sideText,
  txLink,
  valid,
  validPrice,
  when,
} from "../lib/market";

function Quotes() {
  const { state, filter, setFilter } = useApp();
  const strip = useRef(null);
  const [more, setMore] = useState(null);
  function measure() {
    const el = strip.current;
    if (!el) return;
    const overflow = el.scrollWidth - el.clientWidth;
    setMore(overflow <= 1 ? null : el.scrollLeft + 1 >= overflow ? "first" : "next");
  }
  useLayoutEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [state.prices]);
  return (
    <div className="quote-strip" role="group" aria-label="Coin prices · Filter markets by asset">
      <div ref={strip} className="quotes" onScroll={measure}>
        {Object.entries(state.prices).map(([symbol, p]) => {
          const selected = filter.q.trim().toUpperCase() === symbol;
          return (
            <button
              key={symbol}
              aria-pressed={selected}
              title={"Filter by " + symbol + " · " + fullPrice(p.priceUsd)}
              onClick={() => setFilter({ ...filter, category: "All", q: selected ? "" : symbol })}
            >
              <span>
                <Asset asset={symbol} />
                {symbol}
              </span>
              {quotePrice(p.priceUsd)}
            </button>
          );
        })}
      </div>
      {more && (
        <button
          className="more-quotes"
          aria-label={more === "first" ? "First coin prices" : "More coin prices"}
          onClick={() => {
            const el = strip.current;
            el.scrollTo({ left: more === "first" ? 0 : el.scrollLeft + el.clientWidth });
          }}
        >
          <ChevronRight
            size={18}
            style={{ transform: more === "first" ? "rotate(180deg)" : undefined }}
          />
        </button>
      )}
    </div>
  );
}

function MarketRow({ m }) {
  const { now, state, offline } = useApp();
  const finished = m.status !== "Open";
  const hasPicks = m.yesPowerUsdc + m.noPowerUsdc > 0;
  const bid =
    m.bids.length && now < m.expiryTs ? Math.max(...m.bids.map((b) => b.offerUsdc)) : null;
  return (
    <>
      <Asset market={m} />
      <span className="rowname">
        {isPrice(m) ? prediction(m, true) + "?" : m.question}
        <small>
          #{m.id} ·{" "}
          {finished
            ? when(m.expiryTs, now, true)
            : isPrice(m)
              ? (offline ? "Last " : "Now ") + quotePrice(state.prices[m.assetSymbol]?.priceUsd)
              : m.category === "SPORTS"
                ? "Sports"
                : "Culture"}
        </small>
      </span>
      {finished ? (
        <>
          <span className="round-prize">{m.potUsdc ? "Prize " + cash(m.potUsdc) : "No prize"}</span>
          <span className="round-outcome" data-positive={m.outcome}>
            {m.status === "Resolved" ? (
              <>
                <CheckCircle size={17} /> {sideText(m.outcome)}
              </>
            ) : (
              m.status
            )}
          </span>
        </>
      ) : (
        <>
          <Deadline m={m} />
          <span className="round-split">
            {hasPicks ? (
              <span title="Share of assigned USDC on Yes">
                {m.yesPct}% Yes
                <span className="split-line" aria-hidden="true">
                  <span style={{ width: m.yesPct + "%" }} />
                </span>
              </span>
            ) : (
              "No picks"
            )}
            {bid != null && <small>Bid {cash(bid)}</small>}
          </span>
        </>
      )}
      <ChevronRight size={18} />
    </>
  );
}

export function Markets() {
  const { markets, now, go, setDraft, filter, setFilter, state } = useApp();
  const search = useRef(null);
  const results = useRef(null);
  const [resultId, setResultId] = useState(null);
  const result = markets.find((m) => m.id === resultId);
  const { category, q, stage = "Open" } = filter;
  useEffect(() => {
    if (filter.focus) {
      search.current?.focus();
      setFilter((f) => ({ ...f, focus: false }));
    }
  }, [filter.focus, setFilter]);

  const query = q.trim().toLowerCase();
  const symbol = query.toUpperCase();
  const bySymbol = Object.hasOwn(state.prices, symbol);
  const matching = markets.filter((m) => {
    if (category !== "All" && m.category !== category.toUpperCase()) return false;
    if (!query) return true;
    if (bySymbol) return m.assetSymbol === symbol;
    if (/^#\d+$/.test(query)) return "#" + m.id === query;
    return [m.assetSymbol, m.question, prediction(m, true), m.category]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });
  const groups = marketGroups(matching, now);
  const stages = Object.keys(groups);
  const active = groups[stage] ? stage : "Open";
  const list = groups[active];
  const alternate = stages.find((key) => groups[key].length);
  const changeStage = (stage) => setFilter({ ...filter, stage });
  useLayoutEffect(() => {
    // Keep the controls pinned, but reset a deeply scrolled list on filter changes.
    if (results.current.getBoundingClientRect().top < 0) results.current.scrollIntoView();
  }, [active, category, query]);

  return (
    <div className="wide market-board">
      <div className="between board-heading">
        <h1>Markets</h1>
        <div className="market-actions">
          <button
            aria-label="Ticket exchange"
            title="Ticket exchange"
            onClick={() => go("exchange")}
          >
            <ExchangeIcon size={20} /> <span className="desktop">Ticket exchange</span>
          </button>
          <button aria-label="Leaderboard" title="Leaderboard" onClick={() => go("leaders")}>
            <Trophy size={20} /> <span className="desktop">Leaderboard</span>
          </button>
          <button className="small" onClick={() => go("create")}>
            <Plus size={18} /> Create
          </button>
        </div>
      </div>
      <PrizePool panoramic />
      <Quotes />
      <div ref={results} className="board-results">
        <div className="board-tools">
          <Tabs
            items={stages}
            value={active}
            counts={Object.fromEntries(stages.map((key) => [key, groups[key].length]))}
            onChange={changeStage}
          />
          <div className="search">
            <Search size={18} />
            <input
              ref={search}
              type="search"
              value={q}
              placeholder="Find a market"
              aria-label="Find a market"
              onChange={(e) => {
                const q = e.target.value;
                const byId = markets.find((m) => "#" + m.id === q.trim());
                setFilter(
                  byId ? { q, category: "All", stage: marketStage(byId, now) } : { ...filter, q },
                );
              }}
            />
            {q && (
              <button
                aria-label="Clear"
                onClick={() => {
                  setFilter({ ...filter, q: "" });
                  search.current?.focus();
                }}
              >
                <X size={18} />
              </button>
            )}
            <label className="category">
              <select
                aria-label="Category"
                value={category}
                onChange={(e) => setFilter({ ...filter, category: e.target.value })}
              >
                <option value="All">All categories</option>
                <option>Price</option>
                <option>Sports</option>
                <option>Culture</option>
              </select>
              <ChevronDown size={15} />
            </label>
          </div>
        </div>
        <div className="market-list" data-stage={active}>
          <HoverEffect
            items={list}
            onSelect={(m) => {
              if (m.status !== "Open") {
                setResultId(m.id);
                return;
              }
              setDraft((d) => ({ ...d, id: m.id, side: true }));
              go("home");
            }}
            render={(m) => <MarketRow m={m} />}
          />
        </div>
        {!markets.length ? (
          <Empty label="Create market" action={() => go("create")}>
            No markets yet.
          </Empty>
        ) : (
          !list.length && (
            <Empty
              action={
                alternate
                  ? () => changeStage(alternate)
                  : () => setFilter({ category: "All", q: "" })
              }
              label={alternate ? "View " + alternate.toLowerCase() + " markets" : "Clear filters"}
            >
              {!matching.length && (q || category !== "All")
                ? "No matching markets."
                : active === "Settling"
                  ? "No markets are settling right now."
                  : "No " + active.toLowerCase() + " markets right now."}
            </Empty>
          )
        )}
      </div>
      {result && (
        <AnimatedModal title={"Market #" + result.id} close={() => setResultId(null)}>
          <Details m={result} />
        </AnimatedModal>
      )}
    </div>
  );
}

export function Compose() {
  const {
    intro,
    markets,
    now,
    session,
    pf,
    go,
    draft,
    setDraft,
    free,
    offline,
    accountError,
    reload,
  } = useApp();
  const [modal, show] = useState("");
  const [input, edit] = useState("");
  const { Open: available, Settling: pending } = marketGroups(markets, now);
  const first = available[0] || pending[0];
  const m = markets.find((x) => x.id === draft.id) || (!draft.id ? first : null);
  useEffect(() => {
    // Follow the first open round until the visitor can actually make a pick.
    if (!intro && !draft.id && first) setDraft((d) => ({ ...d, id: first.id }));
  }, [intro, draft.id, first?.id, setDraft]);
  if (!m) return <Empty>{draft.id ? "No market selected." : "No open markets right now."}</Empty>;
  if (!open(m, now)) return <ClosedMarket m={m} />;
  const { side, amount } = draft;
  const max = pf ? round(free + pf.walletUsdc) : undefined;
  const change = (updates) => setDraft({ ...draft, id: m.id, ...updates });
  const step = (n) => change({ amount: round(Math.max(0, amount + n)) });
  const dates = available.filter((x) => x.assetSymbol === m.assetSymbol);
  return (
    <div className="center compose">
      <PickSummary m={m} details={() => show("Market details")} />
      {isPrice(m) ? (
        <div className="sentence">
          <div>
            <span className="desktop">I pick</span>
            <Key label="Choose market" onClick={() => go("markets")}>
              <Asset market={m} />
              {m.assetSymbol}
            </Key>
          </div>
          <div>
            <Choice
              title="Choose side"
              value={side}
              description={sideText(side) + " · " + direction(m, side) + " " + price(m.targetPriceUsd)}
              options={[true, false].map((s) => [
                s,
                <span>
                  {sideText(s)} ·{" "}
                  <span data-positive={m.isAbove === s}>
                    {direction(m, s)} {price(m.targetPriceUsd)}
                  </span>
                </span>,
              ])}
              onChange={(side) => change({ side })}
              positive={m.isAbove === side}
            >
              <Flip text={direction(m, side)} />
            </Choice>
            <Key
              chevron={false}
              label="View target and market details"
              aria-description={fullPrice(m.targetPriceUsd)}
              onClick={() => show("Market details")}
            >
              {price(m.targetPriceUsd)}
            </Key>
          </div>
          <div>
            <span className="desktop">at</span>
            <Key
              label="Settlement time"
              aria-description={when(m.expiryTs, now, true)}
              chevron={dates.length > 1}
              onClick={() => show(dates.length > 1 ? "Choose round" : "Market details")}
            >
              <span className="mobile">at </span>
              {when(m.expiryTs, now, m.expiryTs - now < 3600)}
            </Key>
          </div>
        </div>
      ) : (
        <div className="event">
          <button onClick={() => show("Market details")}>{m.question}</button>
          <Choice
            title="Choose side"
            value={side}
            options={[
              [true, "Yes"],
              [false, "No"],
            ]}
            onChange={(side) => change({ side })}
            positive={side}
          >
            <Flip text={sideText(side)} />
          </Choice>
          <p>Settles {when(m.expiryTs, now)}</p>
        </div>
      )}
      <div className="controls">
        <div className="step">
          <button
            aria-label="Decrease amount"
            disabled={amount <= 5}
            onClick={() => step(-Math.min(5, amount - 5))}
          >
            <Minus />
          </button>
          <button
            aria-label={"Edit USDC amount · " + cash(amount)}
            className={cash(amount).length > 14 ? "long" : ""}
            onClick={() => {
              edit(String(amount));
              show("Pick amount");
            }}
          >
            <Flip text={cash(amount)} />
          </button>
          <button
            aria-label="Increase amount"
            disabled={max != null && amount >= max}
            onClick={() => step(max == null ? 5 : Math.min(5, max - amount))}
          >
            <Plus />
          </button>
        </div>
        <StatefulButton
          busy={!!session && !pf && !accountError}
          busyLabel="Checking balance…"
          disabled={offline}
          onClick={() => (session && accountError ? reload() : go("review"))}
        >
          {accountError && session ? "Refresh balance" : "Review pick"}
        </StatefulButton>
        <button className="subtle" onClick={() => go("guide")}>
          Your deposit stays in the vault. <Info size={14} />
        </button>
      </div>
      {modal && (
        <AnimatedModal title={modal} close={() => show("")}>
          {modal === "Market details" ? (
            <Details m={m} />
          ) : modal === "Choose round" ? (
            <div className="choices">
              {dates.map((x) => (
                <button
                  key={x.id}
                  onClick={() => {
                    change({ id: x.id, side: true });
                    show("");
                  }}
                >
                  {prediction(x, true)} · {when(x.expiryTs, now, true)}
                  {m.id === x.id && <Check />}
                </button>
              ))}
            </div>
          ) : (
            <>
              <Amount
                value={input}
                onChange={edit}
                max={max}
                min={5}
                choices={[25, 50, 100, 200]}
              />
              {(max ?? 250) >= 10 && (
                <input
                  type="range"
                  className="slider"
                  aria-label="Adjust USDC amount"
                  min={5}
                  max={Math.floor((max ?? 250) / 5) * 5}
                  step={5}
                  value={valid(input) ? Number(input) : 5}
                  onChange={(e) => edit(e.target.value)}
                />
              )}
              {pf && (
                <>
                  <Stat label="Available in vault">{cash(free)}</Stat>
                  <Stat label="In wallet">{cash(pf.walletUsdc)}</Stat>
                </>
              )}
              <StatefulButton
                disabled={!valid(input) || +input < 5 || +input > max}
                onClick={() => {
                  change({ amount: +input });
                  show("");
                }}
              >
                Set amount
              </StatefulButton>
            </>
          )}
        </AnimatedModal>
      )}
    </div>
  );
}
export function Review() {
  const { draft, markets, free, pf, now, busy, run, send, go, setShare, offline, state, session } =
    useApp();
  const [deposited, setDeposited] = useState(false);
  const m = markets.find((x) => x.id === draft.id);
  if (!m) return <Empty>Market unavailable.</Empty>;
  const { amount, side } = draft;
  const deposit = Math.max(0, round(amount - free));
  const enough = deposit <= pf.walletUsdc;
  const share = shareEstimate(m, side, amount, now);
  async function confirm() {
    const picked = { ...m, side, amount };
    if (!open(m, Date.now() / 1000)) throw Error("Picks have closed.");
    if (deposit) {
      if (deposited)
        throw Error("Deposit already confirmed. Refresh your vault balance before trying again.");
      await send("deposit", { amountUsdc: deposit });
      setDeposited(true);
    }
    try {
      if (!open(m, Date.now() / 1000)) throw Error("Picks have closed.");
      const result = await send("place_pick", { marketId: m.id, side, powerUsdc: amount });
      setShare({
        ...picked,
        url: result.explorerUrl || (result.txHash && txLink(result.txHash)),
        confirmed: true,
      });
      go("share", true);
    } catch (e) {
      throw Error(
        (deposit ? "Deposit confirmed. Check My picks before trying again. " : "") + e.message,
      );
    }
  }
  return (
    <div className="center narrow">
      <Back>Edit pick</Back>
      <h1>
        <Prediction market={m} side={side} />
        {isPrice(m) && " at " + when(m.expiryTs, now, true)}
      </h1>
      <strong className="tag">{cash(amount)}</strong>
      <div className="ledger">
        {isPrice(m) && price(m.targetPriceUsd) !== fullPrice(m.targetPriceUsd) && (
          <Stat label="Full target">{fullPrice(m.targetPriceUsd)}</Stat>
        )}
        {deposit > 0 && <Stat label="Deposit needed">{cash(deposit)}</Stat>}
        <Stat label="Available after pick">{cash(round(free + deposit - amount))}</Stat>
        <Stat label="Vault after pick">{cash(round(pf.principalUsdc + deposit))}</Stat>
        <Stat label="Est. share if right">{(share * 100).toFixed(2)}%</Stat>
        <Stat label="Est. at current pool">
          {cash(round(state.stats.accruedYieldUsdc * share))}
        </Stat>
      </div>
      <p>Earlier picks count more. Estimates can change. A wrong pick earns no prize.</p>
      {!open(m, now) ? (
        <Empty>Picks are closed.</Empty>
      ) : !enough ? (
        <>
          <p className="error">
            You have {cash(round(free + pf.walletUsdc))} available. Choose a smaller amount or add
            funds.
          </p>
          {session.authType === "freighter" && !pf.faucetClaimed ? (
            <StatefulButton onClick={() => go("account")}>Get test USDC</StatefulButton>
          ) : (
            <StatefulButton onClick={() => go("vault")}>Open vault</StatefulButton>
          )}
        </>
      ) : (
        <>
          {deposit > 0 && (
            <p>Two transactions · Deposit {cash(deposit)} from your wallet, then place the pick.</p>
          )}
          <StatefulButton
            busy={!!busy}
            busyLabel={deposit && !deposited ? "Depositing USDC…" : "Confirming pick…"}
            disabled={offline || amount < 5 || (deposited && deposit > 0)}
            onClick={() => run("pick", confirm)}
          >
            {deposit ? "Deposit & confirm pick" : "Confirm pick"}
          </StatefulButton>
        </>
      )}
    </div>
  );
}
const durations = [
  [5, "5 minutes"],
  [15, "15 minutes"],
  [60, "1 hour"],
  [1440, "24 hours"],
  [10080, "7 days"],
];
export function CreateMarket() {
  const { state, transact, busy, go, setFilter } = useApp();
  const [asset, setAsset] = useState("BTC");
  const current = (s) =>
    String(Number(state.prices[s]?.priceUsd?.toFixed(state.prices[s]?.priceUsd < 5 ? 4 : 2) || 0));
  const [target, setTarget] = useState(() => current(asset));
  const [isAbove, above] = useState(true);
  const [minutes, duration] = useState(15);
  const [input, edit] = useState(null);
  const time = durations.find(([n]) => n === minutes)[1];
  const dir = isAbove ? "at least" : "below";
  const question = "Will " + asset + " be " + dir + " " + fullPrice(target) + " in " + time + "?";
  return (
    <div className="center compose">
      <Back to="markets">Create market</Back>
      <div className="sentence">
        <div>
          <span className="desktop">Will</span>
          <Choice
            title="Asset"
            value={asset}
            options={["BTC", "ETH", "XLM", "SOL", "EURC", "XRP", "LINK", "AVAX"].map((s) => [
              s,
              s,
              price(state.prices[s]?.priceUsd),
            ])}
            onChange={(s) => {
              setAsset(s);
              setTarget(current(s));
            }}
          >
            <Asset asset={asset} />
            {asset}
          </Choice>
          <span className="desktop">be</span>
        </div>
        <div>
          <Choice
            title="Direction"
            options={[
              [true, "At least (≥)"],
              [false, "Below (<)"],
            ]}
            value={isAbove}
            onChange={above}
            positive={isAbove}
          >
            <Flip text={dir} />
          </Choice>
          <Key label="Target price" chevron={false} onClick={() => edit(target)}>
            {fullPrice(target)}
            <Pencil />
          </Key>
        </div>
        <div>
          in{" "}
          <Choice title="Duration" options={durations} value={minutes} onChange={duration}>
            {time}
          </Choice>
          ?
        </div>
      </div>
      <div className="controls">
        <p>
          {asset} now {price(state.prices[asset]?.priceUsd)} · Settled by Reflector
        </p>
        <StatefulButton
          busy={!!busy}
          disabled={!validPrice(target)}
          onClick={() =>
            transact(
              "create_price_market",
              {
                assetSymbol: asset,
                targetPriceUsd: +target,
                isAbove,
                durationMinutes: minutes,
                question,
              },
              "Market created",
              () => {
                setFilter({ q: "", category: "All" });
                go("markets", true);
              },
            )
          }
        >
          Create market
        </StatefulButton>
      </div>
      {input != null && (
        <AnimatedModal title="Target price" close={() => edit(null)}>
          <Amount value={input} onChange={edit} unit="USD" choices={[]} />
          <StatefulButton
            disabled={!validPrice(input)}
            onClick={() => {
              setTarget(input);
              edit(null);
            }}
          >
            Set price
          </StatefulButton>
        </AnimatedModal>
      )}
    </div>
  );
}
