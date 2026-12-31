// Adapted for Hunch from https://ui.aceternity.com/registry/{floating-dock,tabs,
// animated-modal,stateful-button,container-text-flip,card-hover-effect}.json
import { Fragment, useLayoutEffect, useId, useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";
import { ArrowRight, MarketsIcon, PicksIcon, VaultIcon, Loader, X, Check, ChevronDown } from "./Icons";

function DockItem({ mouseX, icon: Icon, label, active, onClick }) {
  const ref = useRef(null);
  const reduce = useReducedMotion();
  const distance = useTransform(mouseX, (x) => {
    const box = ref.current?.getBoundingClientRect();
    return box ? x - box.left - box.width / 2 : Infinity;
  });
  const scale = useSpring(useTransform(distance, [-140, 0, 140], [1, 1.32, 1]), {
    mass: 0.1,
    stiffness: 150,
    damping: 12,
  });
  return (
    <motion.button
      ref={ref}
      whileTap={{ scale: 0.94 }}
      aria-current={active ? "page" : undefined}
      onClick={onClick}
    >
      <motion.span style={{ scale: reduce ? 1 : scale }}>
        <Icon size={25} />
      </motion.span>
      {label}
    </motion.button>
  );
}
export function FloatingDock({ page, go }) {
  const x = useMotionValue(Infinity);
  const section =
    {
      exchange: "markets",
      bid: "markets",
      leaders: "markets",
      create: "markets",
      account: "vault",
      reserves: "vault",
      deposit: "vault",
      withdraw: "vault",
      share: "picks",
    }[page] || page;
  return (
    <motion.nav
      aria-label="Main"
      onMouseMove={(e) => x.set(e.clientX)}
      onMouseLeave={() => x.set(Infinity)}
    >
      {[
        ["markets", "Markets", MarketsIcon],
        ["picks", "My picks", PicksIcon],
        ["vault", "Vault", VaultIcon],
      ].map(([id, label, icon]) => (
        <DockItem
          key={id}
          icon={icon}
          label={label}
          active={section === id}
          mouseX={x}
          onClick={() => go(id)}
        />
      ))}
    </motion.nav>
  );
}
export function Tabs({ items, value, onChange, counts }) {
  const id = useId();
  return (
    <div className="tabs">
      {items.map((tab) => (
        <button key={tab} aria-pressed={tab === value} onClick={() => onChange(tab)}>
          {tab}
          {counts && <small>{counts[tab]}</small>}
          {tab === value && (
            <motion.span layoutId={id} transition={{ type: "spring", bounce: 0.2, duration: 0.4 }} />
          )}
        </button>
      ))}
    </div>
  );
}
export function HoverEffect({ items, selected, onSelect, render, children }) {
  const id = useId();
  const [hover, setHover] = useState(null);
  return (
    <div className="rows" onMouseLeave={() => setHover(null)}>
      {items.map((item) => (
        <Fragment key={item.id}>
          <button
            className="row"
            aria-pressed={selected == null ? undefined : selected === item.id}
            onPointerEnter={(e) => e.pointerType === "mouse" && setHover(item.id)}
            onClick={() => onSelect(item)}
          >
            <AnimatePresence>
              {hover === item.id && (
                <motion.span
                  className="hover"
                  layoutId={id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                />
              )}
            </AnimatePresence>
            {render(item)}
          </button>
          {selected === item.id && children}
        </Fragment>
      ))}
    </div>
  );
}
export function AnimatedModal({ title, close, children, locked = false }) {
  const ref = useRef(null);
  const id = useId();
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  function dismiss() {
    if (!locked) close();
  }
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onClick={(e) => {
        if (e.target === ref.current) dismiss();
      }}
    >
      <motion.div
        className="sheet"
        initial={{ opacity: 0, y: 30, scale: 0.96, rotateX: 6 }}
        animate={{ opacity: 1, y: 0, scale: 1, rotateX: 0 }}
        transition={{ type: "spring", stiffness: 330, damping: 29 }}
      >
        <div className="between">
          <h2 id={id}>{title}</h2>
          <button className="icon" aria-label="Close" disabled={locked} onClick={dismiss}>
            <X />
          </button>
        </div>
        {children}
      </motion.div>
    </dialog>
  );
}
export function StatefulButton({
  children,
  busy = false,
  busyLabel = "Working…",
  success = false,
  secondary = false,
  arrow = true,
  disabled,
  ...props
}) {
  return (
    <motion.button
      {...props}
      className={"cta " + (secondary ? "secondary" : "")}
      whileTap={{ scale: 0.975 }}
      disabled={busy || disabled}
      aria-busy={busy}
    >
      <AnimatePresence initial={false} mode="wait">
        <motion.span
          key={busy ? "busy" : success ? "done" : "idle"}
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
        >
          {busy ? (
            <>
              <Loader className="spin" />
              {busyLabel}
            </>
          ) : success ? (
            <>
              <Check />
              Done
            </>
          ) : (
            children
          )}
        </motion.span>
      </AnimatePresence>
      {arrow && !busy && !success && <ArrowRight className="arrow" />}
    </motion.button>
  );
}
export function Flip({ text }) {
  const reduce = useReducedMotion();
  return (
    <motion.span key={text} initial={reduce ? false : "start"} animate="end" className="flip">
      <span className="sr-only">{text}</span>
      {Array.from(text).map((letter, i) => (
        <motion.span
          aria-hidden
          key={i}
          variants={{
            start: { opacity: 0.25, filter: "blur(5px)" },
            end: { opacity: 1, filter: "blur(0px)" },
          }}
          transition={{ delay: i * 0.014, duration: 0.18 }}
        >
          {letter}
        </motion.span>
      ))}
    </motion.span>
  );
}
export function Key({ children, label, accent = false, chevron = true, ...props }) {
  return (
    <motion.button
      className={"key" + (accent ? " mint" : "")}
      whileTap={{ scale: 0.96, y: 2 }}
      {...props}
    >
      <span className="sr-only">{label} · </span>
      {children}
      {chevron && <ChevronDown />}
    </motion.button>
  );
}
