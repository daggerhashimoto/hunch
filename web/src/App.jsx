import { useCallback, useEffect, useRef, useState } from "react";
import { motion, MotionConfig } from "motion/react";
import { Search, Profile, X, Loader, Check, ArrowUpRight } from "./components/Icons";
import { executeAction, claimFaucet, endGuestSession } from "./lib/api";
import { useLive } from "./lib/useLive";
import { cash, friendly, txLink } from "./lib/market";
import { hunch } from "./lib/brand";
import { FloatingDock } from "./components/Aceternity";
import { AppContext, Empty, External } from "./components/Common";
import { Compose, Review, Markets, CreateMarket } from "./components/Markets";
import { Join, Account, Vault, Deposit, Withdraw, Reserves, Leaders, Guide } from "./components/Account";
import { Picks, Exchange, Bid } from "./components/Tickets";
import Share from "./components/Share";
import Intro, { shouldShowIntro } from "./components/Intro";

// Keep the original key so existing guest wallets survive the rename.
const key = "safebet_session_v1";
const pages = {
  home: Compose,
  review: Review,
  markets: Markets,
  create: CreateMarket,
  join: Join,
  account: Account,
  vault: Vault,
  deposit: Deposit,
  withdraw: Withdraw,
  reserves: Reserves,
  leaders: Leaders,
  guide: Guide,
  picks: Picks,
  exchange: Exchange,
  bid: Bid,
  share: Share,
};
const personal = ["review", "picks", "vault", "deposit", "withdraw", "account", "bid"];
const signed = [...personal, "share", "create"];

function Wordmark({ logoRef }) {
  return (
    <svg ref={logoRef} viewBox={`0 0 ${hunch.width} ${hunch.height}`} aria-hidden="true">
      <path d={hunch.arch} fill="var(--mint)" />
      <path className="eye" d={hunch.eye} fill="var(--mint)" />
      <path d={hunch.letters} fill="currentColor" />
    </svg>
  );
}

export default function App() {
  const [intro, setIntro] = useState(shouldShowIntro);
  const homeLogo = useRef(null);
  const [session, setSession] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  });
  const live = useLive(session?.address);
  const { state, pf, offline, accountError, refresh, reload } = live;
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const finishIntro = useCallback(() => {
    setNow(Math.floor(Date.now() / 1000));
    setIntro(false);
  }, []);
  const [page, setPage] = useState(() => (!session && location.hash === "#connect" ? "join" : "home"));
  const [draft, setDraft] = useState({ id: null, side: true, amount: 50 });
  const [share, setShare] = useState(null);
  const [filter, setFilter] = useState({ category: "All", q: "" });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, notify] = useState(null);
  const pending = useRef(false);
  const afterLogin = useRef("home");
  const main = useRef(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => notify(null), 6500);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  function go(to, replace = false) {
    if (to === "join" && page !== "guide") afterLogin.current = page;
    if (signed.includes(to) && !session) {
      afterLogin.current = to;
      to = "join";
    }
    if (to === page) return;
    if (!pending.current) notify(null);
    setError("");
    if (location.hash === "#connect") history.replaceState({}, "", location.pathname + location.search);
    if (!replace) history.pushState({ screen: to }, "", "");
    else history.replaceState({ screen: to }, "", "");
    setPage(to);
  }
  useEffect(() => {
    const pop = (e) => {
      if (pending.current) {
        history.pushState({ screen: page }, "", "");
        return;
      }
      if (location.hash === "#intro") setIntro(true);
      let next = e.state?.screen || "home";
      if (
        !Object.hasOwn(pages, next) ||
        (!session && signed.includes(next)) ||
        (session && next === "join") ||
        next === "review" ||
        next === "share"
      )
        next = "home";
      setPage(next);
      setError("");
    };
    function escape(e) {
      if (e.key !== "Escape" || document.querySelector("dialog[open]") || pending.current) return;
      if (error || notice) {
        setError("");
        notify(null);
        return;
      }
      const parent = {
        deposit: "vault",
        withdraw: "vault",
        account: "vault",
        reserves: "vault",
        bid: "exchange",
        exchange: "markets",
        leaders: "markets",
        create: "markets",
        share: "picks",
      };
      go(parent[page] && session ? parent[page] : "home", true);
    }
    window.addEventListener("keydown", escape);
    window.addEventListener("popstate", pop);
    return () => {
      window.removeEventListener("popstate", pop);
      window.removeEventListener("keydown", escape);
    };
  }, [session, page, error, notice]);
  useEffect(() => {
    const prefix = page === "home" ? "" : page[0].toUpperCase() + page.slice(1) + " · ";
    document.title = prefix + "Hunch · Stellar Testnet";
    window.scrollTo(0, 0);
    if (!intro) main.current?.focus({ preventScroll: true });
  }, [page, intro]);
  function login(next) {
    if (!next && session?.authType === "guest") {
      void endGuestSession().catch(() => notify({ message: "Signed out locally. Clear site data to remove the guest cookie." }));
    }
    setSession(next);
    try {
      if (next) localStorage.setItem(key, JSON.stringify(next));
      else localStorage.removeItem(key);
    } catch {
      notify({ message: "Session storage unavailable." });
    }
    if (!next) {
      setDraft({ id: null, side: true, amount: 50 });
      setShare(null);
      afterLogin.current = "home";
    }
    const target = next ? afterLogin.current : "home";
    setError("");
    setPage(target);
    history.replaceState({ screen: target }, "", location.pathname + location.search);
    afterLogin.current = "home";
  }
  // Hold a synchronous lock through signing and refresh. A read failure must never
  // turn a confirmed write into a prompt to submit the transaction again.
  async function run(id, task) {
    if (pending.current) return;
    pending.current = true;
    setBusy(id);
    setError("");
    notify(null);
    try {
      await task();
    } catch (e) {
      setError(
        e.name === "NotAllowedError"
          ? "Passkey request canceled or unavailable on this device."
          : friendly(e.message || "Could not complete this action."),
      );
    } finally {
      pending.current = false;
      setBusy("");
    }
  }
  async function send(action, params) {
    if (offline) throw Error("Refresh market data before submitting.");
    const result =
      action === "faucet"
        ? await claimFaucet(session.address)
        : await executeAction(session, action, params);
    await Promise.all([refresh(), reload()]);
    return result;
  }
  function transact(action, params, message, done) {
    return run(action, async () => {
      const result = await send(action, params);
      notify({
        message: result.alreadyClaimed ? "This wallet already received test USDC." : message,
        url: result.explorerUrl || (result.txHash && txLink(result.txHash)),
      });
      done?.(result);
    });
  }
  const Screen = pages[page];
  const vaultBalance = pf?.principalUsdc;
  const shortBalance =
    vaultBalance > 0 && vaultBalance < 0.01
      ? "<0.01"
      : vaultBalance?.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const needsPortfolio = personal.includes(page) && (!pf || accountError);
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
      <AppContext.Provider
        value={{
          ...live,
          intro,
          now,
          page,
          session,
          go,
          login,
          run,
          send,
          transact,
          busy,
          error,
          clearError: () => setError(""),
          notify,
          draft,
          setDraft,
          share,
          setShare,
          filter,
          setFilter,
        }}
      >
        {intro && (
          <Intro homeLogo={homeLogo} onFinish={finishIntro}>
            <Wordmark />
          </Intro>
        )}
        <div className="app" inert={intro} aria-hidden={intro || undefined}>
          <header inert={!!busy}>
            <button className="logo" aria-label="Hunch Testnet home" onClick={() => go("home")}>
              <Wordmark logoRef={homeLogo} />
              <small>Testnet</small>
            </button>
            <div className="actions">
              <a className="docs-link" href="/docs/" target="_blank" rel="noopener noreferrer">
                Docs <ArrowUpRight size={15} />
              </a>
              <button
                aria-label="Search markets"
                className="icon"
                onClick={() => {
                  setFilter({ category: "All", q: "", focus: true });
                  go("markets");
                }}
              >
                <Search size={21} />
              </button>
              {session ? (
                <>
                  <button
                    className="balance"
                    title="Vault balance"
                    aria-description={pf ? "Vault balance · " + cash(vaultBalance) : "Vault balance"}
                    onClick={() => go("vault")}
                  >
                    <span>Vault</span>
                    <b>{pf ? shortBalance + " USDC" : accountError ? "Retry" : "…"}</b>
                  </button>
                  <button className="icon profile" aria-label="Account" onClick={() => go("account")}>
                    <Profile size={18} />
                  </button>
                </>
              ) : page === "join" ? (
                <button onClick={() => go("guide")}>
                  How it works <ArrowUpRight size={15} />
                </button>
              ) : (
                <button
                  className="connect"
                  onClick={() => {
                    go("join");
                  }}
                >
                  Connect
                </button>
              )}
            </div>
          </header>
          {offline && state && (
            <button className="warning" onClick={refresh}>
              Reconnecting · Refresh markets
            </button>
          )}
          <main ref={main} tabIndex={-1} aria-busy={!!busy} inert={!!busy}>
            <motion.section
              className={"screen " + page}
              key={page}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
            >
              {!state && !["join", "guide"].includes(page) ? (
                offline ? (
                  <Empty action={refresh} label="Retry">
                    Markets are unavailable.
                  </Empty>
                ) : (
                  <Loading />
                )
              ) : needsPortfolio ? (
                accountError ? (
                  <Empty action={reload} label="Retry">
                    Couldn’t refresh your balance.{" "}
                    <button className="text" onClick={() => login(null)}>
                      Sign out
                    </button>
                  </Empty>
                ) : (
                  <Loading />
                )
              ) : (
                <Screen />
              )}
            </motion.section>
          </main>
          <footer inert={!!busy}>
            <FloatingDock page={page} go={go} />
          </footer>
          {(notice || error) && (
            <motion.div
              key={error || notice.message}
              className={"toast " + (error ? "error" : "")}
              role={error ? "alert" : "status"}
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
            >
              {!error && <Check size={19} />}
              <span>
                {error || notice.message}{" "}
                {!error && notice.url && <External url={notice.url}>View transaction</External>}
              </span>
              <button
                aria-label="Dismiss"
                className="icon"
                onClick={() => {
                  notify(null);
                  setError("");
                }}
              >
                <X size={18} />
              </button>
            </motion.div>
          )}
        </div>
      </AppContext.Provider>
    </MotionConfig>
  );
}
function Loading() {
  return (
    <div className="empty" role="status">
      <Loader className="spin" /> Loading…
    </div>
  );
}
