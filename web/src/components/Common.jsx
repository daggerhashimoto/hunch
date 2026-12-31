import { createContext, useContext, useState } from "react";
import { ArrowUpRight, ChevronLeft, Check, Asset } from "./Icons";
export { Asset };
import { AnimatedModal, Key, StatefulButton } from "./Aceternity";
import { valid, validPrice, decimal, cash, direction, isPrice, price, sideText } from "../lib/market";

export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);
export function Back({ to = "home", children = "Back" }) {
  const { go } = useApp();
  return (
    <button className="back" onClick={() => go(to)}>
      <ChevronLeft size={18} />
      {children}
    </button>
  );
}
export function External({ url, children }) {
  return url ? (
    <a href={url} target="_blank" rel="noopener noreferrer">
      {children}
      <ArrowUpRight size={17} />
    </a>
  ) : null;
}
export function Stat({ label, children }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <strong>{children}</strong>
    </div>
  );
}
export function Empty({ children, action, label = "Browse markets" }) {
  const { go } = useApp();
  return (
    <div className="empty">
      <p>{children}</p>
      <button className="text" onClick={action || (() => go("markets"))}>
        {label}
      </button>
    </div>
  );
}
export function Prediction({ market, side }) {
  return isPrice(market) ? (
    <>
      {market.assetSymbol} <span data-positive={market.isAbove === side}>{direction(market, side)}</span>{" "}
      {price(market.targetPriceUsd)}
    </>
  ) : (
    <>
      <span data-positive={side}>{sideText(side)}</span> · {market.question}
    </>
  );
}
export function Choice({ title, value, options, onChange, children, positive, description }) {
  const [show, set] = useState(false);
  return (
    <>
      <Key
        label={title}
        aria-description={description ?? options.find(([id]) => id === value)?.[1]}
        aria-haspopup="dialog"
        aria-expanded={show}
        data-positive={positive}
        onClick={() => set(true)}
      >
        {children}
      </Key>
      {show && (
        <AnimatedModal title={title} close={() => set(false)}>
          <div className="choices">
            {options.map(([id, label, quote]) => (
              <button
                key={String(id)}
                className={quote ? "asset-choice" : undefined}
                data-positive={positive == null ? undefined : id}
                aria-label={quote ? label + " · " + quote : undefined}
                aria-pressed={value === id}
                onClick={() => {
                  onChange(id);
                  set(false);
                }}
              >
                {quote ? (
                  <>
                    <Asset asset={id} />
                    <strong>{label}</strong>
                    <span className="quote">{quote}</span>
                  </>
                ) : (
                  label
                )}
                {value === id && <Check size={19} />}
              </button>
            ))}
          </div>
        </AnimatedModal>
      )}
    </>
  );
}
export function Amount({
  value,
  onChange,
  max,
  min = 0,
  label = "Amount",
  unit = "USDC",
  choices = [5, 25, 50, 100],
}) {
  return (
    <div className="amount">
      <label>
        <input
          aria-label={label}
          aria-description={unit}
          className={value.length > 8 ? "long" : ""}
          inputMode="decimal"
          placeholder="0"
          autoComplete="off"
          value={value}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const v = e.target.value.replace(",", ".");
            onChange(v);
          }}
        />
        <span className="amount-unit">
          {unit === "USDC" && <Asset asset="USDC" />}
          {unit}
        </span>
      </label>
      <div className="presets">
        {choices
          .filter((n) => max == null || n < max)
          .map((n) => (
            <button
              key={n}
              className="small"
              aria-pressed={Number(value) === n}
              onClick={() => onChange(String(n))}
            >
              {n}
            </button>
          ))}
        {max != null && (
          <button className="small" disabled={max <= 0} onClick={() => onChange(decimal(max))}>
            Max
          </button>
        )}
      </div>
      {max != null && <p>Available · {cash(max)}</p>}
      {value &&
        (unit === "USD"
          ? !validPrice(value)
          : !valid(value) || Number(value) < min || Number(value) > max) && (
          <p className="error" role="alert">
            {unit === "USD"
              ? "Enter a positive price with up to 14 decimal places."
              : !valid(value)
                ? "Enter a positive amount with up to 7 decimal places."
                : Number(value) < min
                  ? "Minimum is " + cash(min) + "."
                  : "Maximum is " + cash(max) + "."}
          </p>
        )}
    </div>
  );
}
export function Confirm({ title, children, label, onConfirm, close, disabled }) {
  const { busy, error, clearError } = useApp();
  return (
    <AnimatedModal
      title={title}
      locked={!!busy}
      close={() => {
        clearError();
        close();
      }}
    >
      {children}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <StatefulButton busy={!!busy} disabled={disabled} onClick={onConfirm}>
        {label}
      </StatefulButton>
    </AnimatedModal>
  );
}
