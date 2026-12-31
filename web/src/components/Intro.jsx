import { useLayoutEffect, useRef } from "react";
import { daybreak } from "../lib/daybreak";
import "./intro.css";

const seenKey = "hunch_intro_seen";
const exitAt = 5000;
const duration = 6000;

export function shouldShowIntro() {
  if (location.hash === "#connect") return false;
  if (location.hash === "#intro") return true;
  try {
    return !sessionStorage.getItem(seenKey);
  } catch {
    return true;
  }
}

function ease(from, to, value) {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

export default function Intro({ homeLogo, onFinish, children }) {
  const dialog = useRef(null);
  const canvas = useRef(null);
  const wordmark = useRef(null);
  const copy = useRef(null);
  const controls = useRef(null);
  const ring = useRef(null);
  const skip = useRef(false);

  useLayoutEffect(() => {
    const root = dialog.current;
    const art = canvas.current;
    const mark = wordmark.current;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    root.showModal();
    root.focus({ preventScroll: true });
    let frame, previous, draw, destination;
    let elapsed = 0, lastPaint = -Infinity;

    function finish() {
      try {
        sessionStorage.setItem(seenKey, "1");
      } catch {
        // Private browsing can block storage. This launch can still finish.
      }
      if (location.hash === "#intro") {
        history.replaceState(history.state, "", location.pathname + location.search);
      }
      onFinish();
    }

    function paint(time) {
      if (art.hidden || time - lastPaint < 1000 / 32) return;
      try {
        draw ??= daybreak(art);
        draw(time / 1000);
        lastPaint = time;
      } catch {
        // The text and controls work over a CSS sunrise without canvas access.
        art.hidden = true;
      }
    }

    function tick(now) {
      if (document.hidden) return;
      elapsed += now - (previous ?? now);
      previous = now;
      if (elapsed >= duration || skip.current) {
        finish();
        return;
      }

      const still = reduce.matches;
      const time = still ? 2400 : elapsed;
      const exit = time - exitAt;
      if (exit < 570) paint(time);
      art.parentElement.style.opacity = ease(0, 690, time) * (1 - ease(30, 570, exit));
      const appear = ease(0, 430, time);
      const showCopy = ease(120, 600, time) * (1 - ease(0, 320, exit));
      copy.current.style.opacity = showCopy;
      copy.current.style.transform = `translateY(${(1 - showCopy) * (exit > 0 ? -7 : 10)}px)`;
      controls.current.style.opacity = appear * (1 - ease(0, 235, exit));
      ring.current.style.strokeDashoffset = still ? 0 : 1 - time / duration;

      // Measure the untransformed slot, so rotation and safe areas don't
      // change the landing point relative to the real header.
      const dock = ease(100, 675, exit);
      if (dock && !destination) {
        const start = mark.parentElement.getBoundingClientRect();
        const end = homeLogo.current.getBoundingClientRect();
        destination = { x: end.left - start.left, y: end.top - start.top, scale: end.width / start.width };
      }
      const x = dock ? destination.x * dock : 0;
      const y = dock ? destination.y * dock : 18 * (1 - appear);
      const scale = dock ? 1 + (destination.scale - 1) * dock : 1;
      mark.style.opacity = appear;
      mark.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
      root.style.opacity = 1 - ease(675, 1000, exit);
      frame = requestAnimationFrame(tick);
    }

    function resume() {
      cancelAnimationFrame(frame);
      previous = undefined;
      if (!document.hidden) frame = requestAnimationFrame(tick);
    }
    function resize() {
      draw = destination = null;
      lastPaint = -Infinity;
    }
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", resume);
    reduce.addEventListener("change", resize);
    resume();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      reduce.removeEventListener("change", resize);
      document.removeEventListener("visibilitychange", resume);
      root.close();
    };
  }, [homeLogo, onFinish]);

  return (
    <dialog
      className="intro"
      ref={dialog}
      aria-label="Hunch predictions on Stellar Testnet"
      aria-describedby="intro-copy"
      onCancel={(event) => {
        event.preventDefault();
        skip.current = true;
      }}
    >
      <div className="intro-scene" aria-hidden="true">
        <canvas ref={canvas} />
      </div>
      <div className="intro-message">
        <div className="intro-slot">
          <div ref={wordmark}>{children}</div>
        </div>
        <div id="intro-copy" ref={copy}>
          <div className="intro-tagline">A lossless prediction market</div>
          <div>Wrong prediction? Keep your deposit.</div>
          <div>Right prediction? <strong>Win interest too.</strong></div>
        </div>
      </div>
      <div className="intro-controls" ref={controls}>
        <span>Stellar Testnet</span>
        <button aria-label="Skip intro" onClick={() => (skip.current = true)}>
          Skip
          <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <circle cx="16" cy="16" r="14.5" opacity=".3" />
            <circle ref={ring} cx="16" cy="16" r="14.5" pathLength="1" strokeDasharray="1"
              strokeLinecap="round" transform="rotate(-90 16 16)" />
            <path d="M10 16h12m-5.3-5.3L22 16l-5.3 5.3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
    </dialog>
  );
}
