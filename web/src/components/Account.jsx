import { useState } from "react";
import { Fingerprint, Pencil, Plus, ArrowUpRight, Profile, VaultIcon, Wallet } from "./Icons";
import { motion } from "motion/react";
import {
  connectFreighterSession,
  createGuestSession,
  openPasskeyWallet,
  registerPasskeyAccount,
} from "../lib/api";
import { isWebAuthnSupported } from "../lib/webauthn";
import { bestBid, cash, decimal, friendly, round, txLink, valid } from "../lib/market";
import { useApp, Stat, Back, External, Amount } from "./Common";
import { StatefulButton } from "./Aceternity";

export function Join() {
  const { login, busy, run, notify } = useApp();
  const [name, setName] = useState("");
  const loopback = ["127.0.0.1", "[::1]"].includes(location.hostname);
  function connect(id, create) {
    run(id, async () => {
      const account = await create(name.trim() || undefined);
      login(account);
      notify({
        message: account.faucetUsdc
          ? "Wallet funded with " + cash(account.faucetUsdc)
          : "Wallet connected",
      });
    });
  }
  return (
    <div className="center narrow">
      <Back>Back</Back>
      <h1 className="joinTitle">
        Play as{" "}
        <label className="key mint">
          <input
            aria-label="Display name"
            placeholder="Guest"
            value={name}
            maxLength={24}
            onChange={(e) => setName(e.target.value)}
            style={{ width: Math.min(10, Math.max(name.length, 5)) + "ch" }}
          />
          <Pencil />
        </label>
      </h1>
      <p>New passkey and guest wallets start with 250 test USDC.</p>
      <div className="controls">
        {loopback ? (
          <a className="cta" href={"http://localhost:" + location.port + "/#connect"}>
            <Fingerprint />
            Passkey on localhost
          </a>
        ) : (
          isWebAuthnSupported() && (
            <StatefulButton
              arrow={false}
              busy={busy === "passkey"}
              disabled={!!busy}
              onClick={() => connect("passkey", registerPasskeyAccount)}
            >
              <Fingerprint />
              Create passkey
            </StatefulButton>
          )
        )}
        <StatefulButton
          arrow={false}
          secondary={isWebAuthnSupported()}
          disabled={!!busy}
          busy={busy === "guest"}
          onClick={() => connect("guest", createGuestSession)}
        >
          <Profile size={21} /> Try as guest
        </StatefulButton>
        <div className="wallet-links">
          {isWebAuthnSupported() && !loopback && (
            <button
              className="text"
              disabled={!!busy}
              onClick={() => connect("returning", openPasskeyWallet)}
            >
              {busy === "returning" ? "Opening…" : "Use existing passkey"}
            </button>
          )}
          <button
            className="text"
            disabled={!!busy}
            onClick={() => connect("freighter", connectFreighterSession)}
          >
            Connect Freighter <ArrowUpRight />
          </button>
        </div>
      </div>
      <p>Winners share the interest earned by the pool.</p>
    </div>
  );
}
export function Guide() {
  const { go, session } = useApp();
  return (
    <div className="narrow article">
      <Back />
      <h1>How picks work</h1>
      <h3>Deposit test USDC</h3>
      <p>
        Hunch supplies deposits to Blend on Stellar Testnet. The interest funds a shared prize. Test
        tokens have no cash value.
      </p>
      <h3>Choose a side</h3>
      <p>
        Assign available USDC before the cutoff. It stays in your vault. Your share depends on the amount
        and how many seconds were left when you picked.
      </p>
      <h3>Collect the result</h3>
      <p>
        The next eligible round receives the accrued interest. Correct picks split that pool. A wrong
        pick earns no prize. Selling a pick transfers its prize rights. Buying one spends wallet funds
        you can lose.
      </p>
      <h3>Withdraw</h3>
      <p>
        Withdrawing your full deposit can sell or close active picks. Vault deposits depend on contract
        and lending pool availability.
      </p>
      <button className="text" onClick={() => go("reserves")}>
        Verify reserves <ArrowUpRight />
      </button>
      <External url="/docs/">Read the Hunch docs</External>
      <StatefulButton onClick={() => go(session ? "home" : "join")}>
        {session ? "Make a pick" : "Connect"}
      </StatefulButton>
    </div>
  );
}
export function Vault() {
  const { pf, go, free, state } = useApp();
  return (
    <div className="wide split">
      <div>
        <h2>
          <VaultIcon size={23} /> Vault balance
        </h2>
        <h1 className={"money" + (cash(pf.principalUsdc).length > 15 ? " long" : "")}>
          {cash(pf.principalUsdc).split(" ")[0]} <small>USDC</small>
        </h1>
        <div className="pair">
          <button className="small light" onClick={() => go("deposit")}>
            <Plus />
            Deposit
          </button>
          <button className="small" disabled={!pf.principalUsdc} onClick={() => go("withdraw")}>
            <ArrowUpRight />
            Withdraw all
          </button>
        </div>
        <p className="wallet-balance">
          <Wallet size={18} />
          Wallet · {cash(pf.walletUsdc)}
        </p>
      </div>
      <div>
        <h2>Vault allocation</h2>
        <div className="meter">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: (pf.principalUsdc ? (free / pf.principalUsdc) * 100 : 0) + "%" }}
          />
        </div>
        <div className="between">
          <span>{cash(free)} available</span>
          <span>{cash(round(pf.principalUsdc - free))} in use</span>
        </div>
        {state.blend && <Stat label="Blend supply APY">{state.blend.supplyApyPct}%</Stat>}
        <Stat label="Yield won">{cash(pf.totalYieldWonUsdc)}</Stat>
        <button className="line" onClick={() => go("reserves")}>
          Verify reserves <ArrowUpRight />
        </button>
        <button className="line" onClick={() => go("guide")}>
          How it works <ArrowUpRight />
        </button>
        <button className="line" onClick={() => go("account")}>
          Account settings <ArrowUpRight />
        </button>
      </div>
    </div>
  );
}
export function Deposit() {
  const { pf, free, transact, busy, go, session } = useApp();
  const [value, set] = useState(pf.walletUsdc ? decimal(pf.walletUsdc) : "");
  return (
    <div className="center narrow">
      <Back to="vault">Vault</Back>
      <h1>Deposit USDC</h1>
      <Amount value={value} onChange={set} max={pf.walletUsdc} choices={[25, 50, 100]} />
      <Stat label="Available after deposit">
        {valid(value) && +value <= pf.walletUsdc ? cash(round(free + Number(value))) : "—"}
      </Stat>
      <p>Your USDC goes into Blend. Pool interest funds prizes.</p>
      {session.authType === "freighter" && (pf.needsTrustline || !pf.faucetClaimed) && (
        <button className="text" onClick={() => go("account")}>
          Trust USDC or get test tokens
        </button>
      )}
      <StatefulButton
        busy={!!busy}
        disabled={!valid(value) || +value > pf.walletUsdc}
        onClick={() =>
          transact("deposit", { amountUsdc: +value }, "Deposited " + cash(value), () =>
            go("vault", true),
          )
        }
      >
        Confirm deposit
      </StatefulButton>
    </div>
  );
}
export function Withdraw() {
  const { pf, go, busy, transact, markets } = useApp();
  const active = pf.tickets.filter(
    (t) =>
      t.active &&
      t.staker === pf.address &&
      markets.some((m) => m.id === t.marketId && m.status === "Open"),
  );
  const [amount] = useState(pf.principalUsdc);
  const offer =
    active.length === 1 &&
    bestBid(
      markets.find((m) => m.id === active[0].marketId),
      active[0],
      pf.address,
    );
  return (
    <div className="center narrow">
      <Back to="vault">Vault</Back>
      <h1>Withdraw all {cash(amount)}?</h1>
      <div className="ledger">
        <Stat label="Destination">My wallet</Stat>
        <Stat label="Active picks using this deposit">{active.length}</Stat>
        {offer && <Stat label="Current bid for your pick">{cash(offer.offerUsdc)}</Stat>}
        <Stat label="Vault after">0 USDC</Stat>
      </div>
      {active.length > 0 && (
        <p>
          Matching bids buy your picks, even below your listing price. Unmatched picks close. You give up
          future prizes on these picks.
        </p>
      )}
      {amount !== pf.principalUsdc && (
        <p className="error">Balance changed. Return to your vault and review again.</p>
      )}
      <StatefulButton
        disabled={!amount || amount !== pf.principalUsdc}
        busy={!!busy}
        onClick={() =>
          transact("withdraw", { amountUsdc: amount }, "Withdrawn to wallet", () => go("vault", true))
        }
      >
        Confirm withdrawal
      </StatefulButton>
      <button disabled={!!busy} onClick={() => go("vault")}>
        Cancel
      </button>
    </div>
  );
}
export function Account() {
  const { session, login, transact, pf, busy, notify } = useApp();
  const address = session.address;
  const AccountIcon =
    session.authType === "freighter" ? Wallet : session.authType === "passkey" ? Fingerprint : Profile;
  return (
    <div className="wide split">
      <div className="center">
        <AccountIcon size={48} />
        <h1>{session.displayName}</h1>
        <p>
          {session.authType === "freighter"
            ? "Freighter"
            : session.authType === "passkey"
              ? "Passkey"
              : "Guest"}{" "}
          · Stellar Testnet
        </p>
        <button
          className="text"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(address);
              notify({ message: "Address copied" });
            } catch {
              notify({ message: address });
            }
          }}
        >
          {address.slice(0, 7)}…{address.slice(-6)} · Copy
        </button>
        <External
          url={
            "https://stellar.expert/explorer/testnet/" +
            (address.startsWith("C") ? "contract/" : "account/") +
            address
          }
        >
          View wallet
        </External>
      </div>
      <div className="stack">
        <Stat label="Wallet">{cash(pf.walletUsdc)}</Stat>
        <Stat label="Vault">{cash(pf.principalUsdc)}</Stat>
        {session.authType === "freighter" && (
          <>
            {pf.needsTrustline !== false && (
              <>
                <p>Trust the test token before requesting funds.</p>
                <StatefulButton
                  disabled={!!busy}
                  busy={busy === "trust_usdc"}
                  secondary
                  onClick={() => transact("trust_usdc", {}, "USDC trustline enabled")}
                >
                  Trust USDC
                </StatefulButton>
              </>
            )}
            {pf.faucetClaimed ? (
              <p>Test USDC already received.</p>
            ) : (
              <StatefulButton
                disabled={!!busy || pf.needsTrustline}
                busy={busy === "faucet"}
                onClick={() => transact("faucet", {}, "Test funds sent")}
              >
                Get test USDC
              </StatefulButton>
            )}
          </>
        )}
        <p>
          Test tokens have no cash value.{" "}
          {session.authType === "guest" && "Guest access lasts 30 days in this browser. Signing out ends it."}
        </p>
        <button className="text" disabled={!!busy} onClick={() => login(null)}>
          Sign out / switch account
        </button>
      </div>
    </div>
  );
}
export function Reserves() {
  const {
    state: { stats, blend, contracts },
    session,
  } = useApp();
  return (
    <div className="wide">
      <Back to={session ? "vault" : "home"} />
      <h1>Reserves</h1>
      <div className="split">
        <div>
          <h3>Vault assets in Blend</h3>
          <h2 className="mint">{cash(stats.blendUnderlyingUsdc)}</h2>
          <Stat label="User deposits">{cash(stats.totalPrincipalUsdc)}</Stat>
          <Stat label="Yield pool">{cash(stats.accruedYieldUsdc)}</Stat>
          <Stat label="Unclaimed prizes">{cash(stats.unclaimedPotsUsdc)}</Stat>
          <Stat label="Rounding buffer">{cash(stats.dustBufferUsdc)}</Stat>
          {blend && (
            <>
              <Stat label="Blend supply APY">{blend.supplyApyPct}%</Stat>
              <Stat label="Utilization">{blend.utilizationPct}%</Stat>
              <Stat label="Total pool">{cash(blend.poolSuppliedUsdc)}</Stat>
            </>
          )}
        </div>
        <div className="stack">
          <h2>Verify on Stellar Expert</h2>
          {Object.entries({
            vault: "Hunch vault",
            blendPool: "Blend pool",
            reflector: "Reflector",
            resolver: "Resolver",
            p2p: "Ticket exchange",
          }).map(([key, name]) => (
            <External
              key={key}
              url={"https://stellar.expert/explorer/testnet/contract/" + contracts[key]}
            >
              <span>
                {name}
                {contracts[key] && (
                  <small>
                    {contracts[key].slice(0, 9)}…{contracts[key].slice(-7)}
                  </small>
                )}
              </span>
            </External>
          ))}
        </div>
      </div>
    </div>
  );
}
export function Leaders() {
  const { state, now } = useApp();
  return (
    <div className="wide">
      <Back to="markets">Markets</Back>
      <div className="split top">
        <div>
          <h1>Leaderboard</h1>
          <p>Ranked by yield won</p>
          {state.leaderboard.map((p, i) => (
            <div key={p.address} className="stat">
              <span>
                #{i + 1} {p.displayName}
                <small>
                  {p.wins} wins · {p.streak} streak · {cash(p.principalUsdc)} in vault
                </small>
              </span>
              <strong className="mint">{cash(p.totalYieldWonUsdc)}</strong>
            </div>
          ))}
          {!state.leaderboard.length && <p>No players yet.</p>}
        </div>
        <div>
          <h2>Recent activity</h2>
          {state.recentTxs.map((t) => (
            <div className="stat" key={t.tx_hash}>
              <External url={txLink(t.tx_hash)}>{friendly(t.summary)}</External>
              <small>{Math.max(0, Math.floor((now - t.created_at) / 60))}m</small>
            </div>
          ))}
          {!state.recentTxs.length && <p>No activity yet.</p>}
        </div>
      </div>
    </div>
  );
}
