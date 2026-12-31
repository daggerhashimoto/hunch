import { useLayoutEffect, useState } from "react";
import { useReducedMotion } from "motion/react";
import { AnimatedModal, StatefulButton } from "./Aceternity";
import { Stat, useApp } from "./Common";
import { ArrowRight, CheckCircle, Clock, Info } from "./Icons";
import { daybreak } from "../lib/daybreak";
import {
  cash,
  countdown,
  fullPrice,
  isPrice,
  marketStage,
  open,
  prediction,
  quotePrice,
  roundDate,
  sideText,
  utc,
  when,
} from "../lib/market";

// One still from the opening scene. No animation loop while browsing markets.
function paintHorizon(canvas) {
  if (!canvas) return;
  try {
    daybreak(canvas)(2.4);
  } catch {
    canvas.hidden = true;
  }
}

const MAX_ESTIMATE_AGE_SECONDS = 45;

function poolText(value) {
  if (value > 0 && value < 0.0001) return "<0.0001";
  if (value < 10000) return value.toFixed(value >= 1000 ? 3 : 4);
  return value.toLocaleString("en-US", {
    notation: "compact",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function PrizeCounter({ pool, rate, updatedAt }) {
  const reduce = useReducedMotion();
  const [frame, setFrame] = useState({ value: pool, pool });
  useLayoutEffect(() => {
    if (!rate) {
      setFrame({ value: pool, pool });
      return;
    }
    function tick() {
      if (document.hidden) return;
      const time = Date.now();
      const age = (time - updatedAt) / 1000;
      if (age < 0 || age >= MAX_ESTIMATE_AGE_SECONDS) return;
      const estimate = pool + age * rate;
      setFrame((last) => {
        // Ease through small differences in ledger timing. A payout resets immediately.
        const elapsed = (time - (last.time ?? 0)) / 1000;
        const continuing =
          pool >= last.pool && elapsed >= 0 && elapsed < 2 && last.value - estimate < rate * 8;
        const value = continuing ? Math.max(estimate, last.value + (elapsed * rate) / 2) : estimate;
        return { pool, time, value, previous: continuing ? last.value : null };
      });
    }
    tick();
    const timer = setInterval(tick, reduce ? 1000 : 160);
    return () => clearInterval(timer);
  }, [pool, rate, updatedAt, reduce]);

  const amount = poolText(frame.value);
  const previous = frame.previous == null ? "" : poolText(frame.previous);
  return (
    <b className="pool-digits" aria-hidden="true">
      {Array.from(amount, (digit, index) => {
        const place = amount.length - index;
        const before = previous.at(-place);
        const roll = before && before !== digit && /\d/.test(before) && /\d/.test(digit);
        return (
          <span className="pool-wheel" key={place + digit}>
            <span data-before={roll ? before : undefined}>{digit}</span>
          </span>
        );
      })}
    </b>
  );
}

export function PrizePool({ panoramic = false }) {
  const { state, offline, now } = useApp();
  const [show, setShow] = useState(false);
  const { accruedYieldUsdc: pool, totalPrincipalUsdc, yieldPerSecondUsdc: rate } = state.stats;
  const age = now - Math.floor(state.updatedAt / 1000);
  const live =
    !offline && age >= 0 && age < MAX_ESTIMATE_AGE_SECONDS && Number.isFinite(rate) && rate > 0;
  return (
    <>
      <button
        className={panoramic ? "prize panorama" : "prize"}
        onClick={() => setShow(true)}
        aria-haspopup="dialog"
        aria-label={"Prize pool · " + cash(pool) + " last reported. View details"}
        aria-description={live ? "The counter estimates interest between updates." : undefined}
      >
        {panoramic && <canvas ref={paintHorizon} aria-hidden="true" />}
        <span className="market-label">
          {live && !panoramic ? "Est. prize pool" : "Prize pool"} <Info size={15} />
          {live && panoramic && (
            <span className="pool-rise">
              <svg
                viewBox="0 0 16 18"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m3 8 5-5 5 5" />
                <path d="m3 14 5-5 5 5" />
              </svg>
              Live estimate
            </span>
          )}
        </span>
        <span className="pool-value">
          <PrizeCounter pool={pool} rate={live ? rate : 0} updatedAt={state.updatedAt} />{" "}
          <span>USDC</span>
        </span>
      </button>
      {show && (
        <AnimatedModal title="Prize pool" close={() => setShow(false)}>
          <div>
            <span className="market-label">Last reported balance</span>
            <h3 className="pool-total">{cash(pool)}</h3>
          </div>
          <p>
            Interest on deposits funds the prize pool.{" "}
            {live && "The counter estimates growth between updates using the current rate. "}
            The next round with winners pays out the pool. If nobody is right, it rolls over.
          </p>
          <div>
            <Stat label="Total deposits">{cash(totalPrincipalUsdc)}</Stat>
            <Stat label={offline ? "Last known balance at" : "Updated"}>
              {when(Math.floor(state.updatedAt / 1000), now, true)}
            </Stat>
          </div>
          <p>Stellar Testnet · Test USDC has no cash value.</p>
        </AnimatedModal>
      )}
    </>
  );
}

export function Deadline({ m }) {
  const { now } = useApp();
  const picking = open(m, now);
  const end = picking ? m.cutoffTs : m.expiryTs;
  const start = picking ? m.createdTs : m.cutoffTs;
  const remaining = end - now;
  if (remaining <= 0)
    return (
      <span className="deadline waiting">
        <Clock size={17} /> Awaiting settlement
      </span>
    );
  const fraction = Math.min(1, remaining / Math.max(1, end - start));
  return (
    <span
      className={"deadline" + (!picking ? " waiting" : remaining <= 120 ? " urgent" : "")}
      title={(picking ? "Picks close " : "Settlement ") + when(end, now, true)}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9.5" opacity=".22" />
        <circle
          cx="12"
          cy="12"
          r="9.5"
          pathLength="1"
          strokeDasharray="1"
          strokeDashoffset={1 - fraction}
          strokeLinecap="round"
          transform="rotate(-90 12 12)"
        />
      </svg>
      <span className="market-label">{picking ? "Closes in" : "Settles in"}</span>{" "}
      <time dateTime={new Date(end * 1000).toISOString()}>{countdown(remaining)}</time>
    </span>
  );
}

export function PickSummary({ m, details }) {
  const { state, offline } = useApp();
  return (
    <div className="pick-summary">
      <PrizePool />
      <button onClick={details} aria-haspopup="dialog">
        <span className="sr-only">Market details · </span>
        {isPrice(m) && (
          <span className="current-price">
            <span className="market-label">
              {m.assetSymbol} {offline ? "last" : "now"}
            </span>
            {quotePrice(state.prices[m.assetSymbol]?.priceUsd)}
          </span>
        )}
        <Deadline m={m} />
      </button>
    </div>
  );
}

function RoundTimes({ m }) {
  const { now } = useApp();
  function milestone(label, ts) {
    const date = roundDate(ts, now);
    return (
      <div>
        <small>{label}</small>
        <time dateTime={new Date(ts * 1000).toISOString()}>
          {utc(ts, true)}
          {date && <small>{date}</small>}
        </time>
      </div>
    );
  }
  return (
    <div className="round-times">
      {milestone(open(m, now) ? "Picks close" : "Picks closed", m.cutoffTs)}
      <ArrowRight size={18} />
      {milestone("Settlement time", m.expiryTs)}
    </div>
  );
}

export function Details({ m }) {
  const { state, now } = useApp();
  const history = m.oddsHistory || [];
  const settled = m.status === "Resolved";
  const hasPicks = m.yesPowerUsdc + m.noPowerUsdc > 0;
  const quote = state.prices[m.assetSymbol];
  return (
    <div className="details">
      <h3>{isPrice(m) ? prediction(m, true) + "?" : m.question}</h3>
      <div className="detail-status">
        <span>
          {settled && <CheckCircle size={20} />} {marketStage(m, now)}
        </span>
        {m.status === "Open" && <Deadline m={m} />}
        {settled && <strong>{sideText(m.outcome)}</strong>}
      </div>
      {settled && <Stat label="Round prize">{cash(m.potUsdc)}</Stat>}
      <RoundTimes m={m} />
      {isPrice(m) ? (
        <>
          {m.status === "Open" && (
            <Stat
              label={
                <>
                  {m.assetSymbol} price
                  {quote?.timestamp && <small>{when(quote.timestamp, now, true)}</small>}
                </>
              }
            >
              {fullPrice(quote?.priceUsd)}
            </Stat>
          )}
          <Stat label="Yes if">
            {m.isAbove ? "≥" : "<"} {fullPrice(m.targetPriceUsd)}
          </Stat>
        </>
      ) : (
        m.eventSpec && <Stat label="Resolver">{m.eventSpec.state}</Stat>
      )}
      {hasPicks ? (
        <>
          <Stat label={"Yes · " + m.yesPct + "%"}>{cash(m.yesPowerUsdc)}</Stat>
          <Stat label={"No · " + m.noPct + "%"}>{cash(m.noPowerUsdc)}</Stat>
        </>
      ) : (
        <Stat label="Picks">None</Stat>
      )}
      {history.length > 1 && hasPicks && (
        <div className="trend">
          <span>Yes share over time</span>
          <svg viewBox="0 0 150 32">
            <polyline
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              points={history
                .map((p, i) => [(150 * i) / (history.length - 1), 31 - p.yes_pct * 0.3].join(","))
                .join(" ")}
            />
          </svg>
        </div>
      )}
      {m.status === "Open" && (
        <Stat label="Shared prize pool">{cash(state.stats.accruedYieldUsdc)}</Stat>
      )}
      <p>
        {isPrice(m)
          ? "Reflector supplies the settlement price."
          : "A bonded resolver reports the outcome."}{" "}
        {m.status === "Open" && "The next round with correct picks receives the pool interest. "}
        {hasPicks && "Percentages show how much USDC each side has."}
      </p>
    </div>
  );
}

export function ClosedMarket({ m }) {
  const { session, go, setFilter, busy, offline, transact, now } = useApp();
  const stage = marketStage(m, now);
  return (
    <div className="narrow stack closed-market">
      <Details m={m} />
      {isPrice(m) && stage === "Settling" && now >= m.expiryTs && (
        <StatefulButton
          busy={!!busy}
          disabled={offline}
          onClick={() =>
            session
              ? transact("resolve_price_market", { marketId: m.id }, "Market settled")
              : go("join")
          }
        >
          Settle via Reflector
        </StatefulButton>
      )}
      <button
        className="text"
        onClick={() => {
          setFilter({ category: "All", q: "" });
          go("markets");
        }}
      >
        Browse open markets
      </button>
    </div>
  );
}
