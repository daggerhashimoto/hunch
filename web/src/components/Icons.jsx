import { useId } from "react";

// Token portraits use a slightly larger grid so the negative space stays open
// at both list size and in the pick composer.
const palettes = {
  BTC: ["#ffb536", "#ff900b", "#ec7710"],
  SOL: ["#303136", "#141417", "#070709"],
  XLM: ["#ffffff", "#f1f1f2", "#cfd0d5"],
  XRP: ["#303136", "#141417", "#070709"],
  LINK: ["#538fff", "#2258ef", "#153ecb"],
  EURC: ["#4191e6", "#2166c2", "#1553a2"],
  USDC: ["#459bed", "#2675cb", "#1860ab"],
  AVAX: ["#ff6a60", "#ed3f42", "#c52c31"],
};

function tokenFace(symbol, ink) {
  switch (symbol) {
    case "BTC":
      return (
        <path
          fill="white"
          fillRule="evenodd"
          transform="rotate(13 16 16)"
          d="M9 7.8h3.5V4.6h2.25v3.2h1.95V4.6H19v3.32c3.15.43 4.8 1.91 4.8 4.31 0 1.68-.8 2.85-2.38 3.45 2.07.49 3.13 1.77 3.13 3.94 0 3.11-2.08 4.63-5.55 4.95v3.12h-2.3v-3.05h-1.95v3.05H12.5v-3.05H8.4l.54-2.82h1.33c.7 0 1.03-.34 1.03-.96v-9.3c0-.61-.33-.97-1.03-.97H9zm6.05 2.89v3.98h1.9c1.89 0 2.86-.69 2.86-2.01 0-1.27-1.01-1.97-2.9-1.97zm0 6.49v4.6h2.17c2.1 0 3.17-.8 3.17-2.33 0-1.48-1.09-2.27-3.22-2.27z"
        />
      );
    case "ETH":
      return (
        <>
          <path fill="#fafbff" d="M16 0 6.48 16.1 16 12.2Z" />
          <path fill="#aab7df" d="M16 0v12.2l9.52 3.9Z" />
          <path fill="#ced8fb" d="M16 12.2 6.48 16.1 16 21.53Z" />
          <path fill="#7586b7" d="M16 12.2v9.33l9.52-5.43Z" />
          <path fill="#f1f4ff" d="m6.48 18.16 9.52 5.6V32Z" />
          <path fill="#9facd0" d="M16 23.76v8.24l9.52-13.84Z" />
        </>
      );
    case "SOL":
      return (
        <>
          <defs>
            <linearGradient id={ink} x1=".9" y1="0" x2=".15" y2="1" gradientUnits="objectBoundingBox">
              <stop stopColor="#43fdb6" />
              <stop offset=".42" stopColor="#22c7f4" />
              <stop offset="1" stopColor="#b049ff" />
            </linearGradient>
          </defs>
          <path
            fill={"url(#" + ink + ")"}
            d="M9.44 8.2h16.64l-3.56 4.04H5.88zm-3.56 5.76h16.64L26.08 18H9.44zm3.56 5.76h16.64l-3.56 4.04H5.88z"
          />
        </>
      );
    case "XLM":
      return (
        <g fill="none" stroke="#0c0c0e" strokeWidth="1.98">
          <path d="M7.7 16.7a8.43 8.43 0 0 1 14.86-6.03M24.3 15.3A8.43 8.43 0 0 1 9.44 21.33" />
          <path d="M4.92 18.23 27.08 8.05M4.92 23.95l22.16-10.18" />
        </g>
      );
    case "AVAX":
      return (
        <path
          fill="white"
          d="M6 22.4 14.84 7.1q1.2-2.05 2.36 0l2.2 3.8q.74 1.34-.02 2.68l-5.29 9.11q-.71 1.25-2.08 1.25H6.88Q5.1 23.94 6 22.4Zm11.45 0 3.2-5.51q1-1.68 2 0l3.18 5.51q.89 1.54-.86 1.54h-6.66q-1.74 0-.86-1.54Z"
        />
      );
    case "LINK":
      return (
        <path
          fill="none"
          stroke="white"
          strokeWidth="3.3"
          d="m16 6.45 8.25 4.78v9.54L16 25.55l-8.25-4.78v-9.54Z"
        />
      );
    case "XRP":
      return (
        <path
          fill="white"
          d="M5.5 8h4l4.15 4.06a3.4 3.4 0 0 0 4.7 0L22.5 8h4l-6.12 6.05a6.22 6.22 0 0 1-8.76 0Zm0 16h4l4.15-4.06a3.4 3.4 0 0 1 4.7 0L22.5 24h4l-6.12-6.05a6.22 6.22 0 0 0-8.76 0Z"
        />
      );
    case "EURC":
      return (
        <g stroke="white" strokeWidth="1.88" strokeLinecap="round" fill="none">
          <path d="M12 5.8a11 11 0 0 0 0 20.4M20 5.8a11 11 0 0 1 0 20.4M20 11c-4.6-4-8 0-8 5s3.4 9 8 5M9.8 14.4h8.34m-8.34 3.2H17" />
        </g>
      );
    case "USDC":
      return (
        <g stroke="white" strokeWidth="1.92" strokeLinecap="round" fill="none">
          <path d="M12 5.8a11 11 0 0 0 0 20.4M20 5.8a11 11 0 0 1 0 20.4" />
          <path
            d="M19.65 12.48c-.23-1.73-1.61-2.69-3.78-2.69-2.32 0-3.8 1.22-3.8 3.02 0 4.07 7.95 1.7 7.95 6.14 0 1.97-1.62 3.3-4 3.3-2.36 0-3.98-1.07-4.22-3.16M16 7.73v2.04M16 22.28v2.04"
            strokeWidth="2.12"
          />
        </g>
      );
    case "SPORTS":
      return (
        <>
          <circle cx="16" cy="16" r="14.5" fill="#f8f8fa" />
          <g transform="rotate(14 16 16)" fill="#0a0a0a">
            <path d="m16 9.65 5.8 4.22-2.2 6.84h-7.2l-2.2-6.84ZM11.2 2.2h9.6l-1.88 3.26h-5.84zM1.5 14.2l2.8-5.51 2.1 4.02-1.75 5.39-3.2.84zm29 0-2.8-5.51-2.1 4.02 1.75 5.39 3.2.84zM5.7 26.24l2.72-3.06 4.96 2.23.55 4.77zm20.6 0-2.72-3.06-4.96 2.23-.55 4.77z" />
            <path
              d="M16 10V5m-5 9-5-1.4M21 14l5-1.4M12.7 20l-3.35 4.25M19.3 20l3.35 4.25M3.8 17.1 8 24m20.2-6.9L24 24m-11-20L5.5 10m13.5-6 7.5 6M12 28h8"
              fill="none"
              stroke="#0a0a0a"
              strokeWidth="1.25"
            />
          </g>
        </>
      );
    case "CULTURE":
      return (
        <>
          <path
            fill="#efeff1"
            d="M2 10.4a2.7 2.7 0 0 1 2-3.2l21.3-5.04a2.75 2.75 0 0 1 3.24 2.02l.48 2.14-26.6 6.26Z"
          />
          <path d="m7.7 6.35 3.8 4m4.55-6 3.72 4m4.55-6 3.7 4" stroke="#060606" strokeWidth="2.35" />
          <path d="M2.48 13.66h27V26a3 3 0 0 1-3 3h-21a3 3 0 0 1-3-3z" fill="#b1b2b9" />
          <path d="M2.48 13.66h27v4.1h-27z" fill="white" />
          <path
            d="m11.25 13.39-3.42 4.6m11.79-4.6-3.42 4.6m11.79-4.6-3.42 4.6"
            stroke="#050505"
            strokeWidth="2.35"
          />
          <path
            fill="#060606"
            fillRule="evenodd"
            d="M4.44 18.9H27.5v6.85a1.24 1.24 0 0 1-1.24 1.24H5.68a1.24 1.24 0 0 1-1.24-1.24Zm9.52 1.25v5.65l5.18-2.83Z"
          />
        </>
      );
    default:
      return <circle fill="currentColor" cx="16" cy="16" r="7" />;
  }
}

export function Asset({ market, asset = market?.assetSymbol || market?.category }) {
  const id = useId();
  const colors = palettes[asset];
  return (
    <span className="asset" aria-hidden="true">
      <svg viewBox="0 0 32 32" width="32" height="32" fill="none">
        {colors && (
          <>
            <defs>
              <linearGradient id={id} x1=".2" y1="0" x2=".7" y2="1">
                <stop stopColor={colors[0]} />
                <stop offset=".56" stopColor={colors[1]} />
                <stop offset="1" stopColor={colors[2]} />
              </linearGradient>
            </defs>
            <circle cx="16" cy="16" r="16" fill={"url(#" + id + ")"} />
            <circle cx="16" cy="16" r="15.55" stroke="white" strokeOpacity=".21" strokeWidth=".7" />
          </>
        )}
        {tokenFace(asset, id + "-ink")}
      </svg>
    </span>
  );
}

// The 24-unit grid leaves room for the angled cuts in the Hunch lettering.
// Navigation gets a lit top face and a darker return, both tinted by currentColor.
function glyph(paths, weight = 2) {
  return function Glyph({ size = 24, ...props }) {
    return (
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth={weight}
        strokeLinecap="round"
        strokeLinejoin="round"
        {...props}
      >
        {paths}
      </svg>
    );
  };
}

export const MarketsIcon = glyph(
  <g stroke="none" fill="currentColor">
    <path d="M1.5 14.1 6.7 12v8.3l-5.2 2z" />
    <path d="m8.9 8.9 5.2-2.1v10.7l-5.2 2z" />
    <path d="m16.3 3.8 5.2-2.1v13l-5.2 2z" />
    <path
      opacity=".53"
      d="m1.5 14.1 5.2-2.1v8.3L1.5 22.3zm7.4-5.2 5.2-2.1v10.7l-5.2 2z"
      fill="#050505"
      fillOpacity=".46"
    />
    <path d="m1.5 14.1 5.2-2.1v2.2l-5.2 2zm7.4-5.2 5.2-2.1V9l-5.2 2z" />
    <path opacity=".6" d="m8.9 21.5 12.6-4.8v1.9L8.9 23.4z" />
  </g>,
);

export const PicksIcon = glyph(
  <g stroke="none" fill="currentColor">
    <path
      opacity=".48"
      d="M1.1 7.65c0-1 .58-1.86 1.57-2.2L16.1.8a2.28 2.28 0 0 1 3.02 2.15v1.73H6.95a3.93 3.93 0 0 0-3.96 3.96v9.97A2.26 2.26 0 0 1 1.1 16.4z"
    />
    <path
      fillRule="evenodd"
      d="M4.6 8.9a2.6 2.6 0 0 1 2.6-2.6h13a2.6 2.6 0 0 1 2.6 2.6v2.45a2.35 2.35 0 1 0 0 4.7v2.45a2.6 2.6 0 0 1-2.6 2.6h-13a2.6 2.6 0 0 1-2.6-2.6v-2.45a2.35 2.35 0 1 0 0-4.7zm12.35-.85v2.15h1.33V8.05zm0 4.55v2.16h1.33V12.6zm0 4.55v2.16h1.33v-2.16zm-8.8-3.08 3.26 3.14 4.44-6.01-1.44-1.07-3.21 4.33-1.78-1.7z"
    />
  </g>,
);

export const VaultIcon = glyph(
  <>
    <path
      stroke="none"
      fill="currentColor"
      opacity=".22"
      d="M4.7 4.8 18.3 2c1.9-.37 3.6.92 3.6 2.86v11.93a3 3 0 0 1-2.39 2.93l-2.52.53L4.7 17.46z"
    />
    <rect x="2.5" y="4.5" width="17.4" height="16.6" rx="3.5" strokeWidth="1.85" />
    <path d="M1.7 9.1h1.56m-1.56 7.05h1.56" strokeWidth="2.3" />
    <circle cx="11.25" cy="12.8" r="4.1" strokeWidth="1.75" />
    <path d="m11.25 12.8 3-3.1" strokeWidth="1.85" />
    <circle cx="11.25" cy="12.8" r="1.36" fill="currentColor" stroke="none" />
  </>,
);

export const Wallet = glyph(
  <>
    <path d="m3 7.76 13.46-5.04a1.61 1.61 0 0 1 2.18 1.52V7" fill="currentColor" opacity=".53" />
    <rect x="2.5" y="7" width="18.5" height="13.9" rx="3" />
    <path
      fill="currentColor"
      fillRule="evenodd"
      stroke="none"
      d="M16.25 10.68h6.03v6.64h-6.03a3.32 3.32 0 1 1 0-6.64zm.3 2.04a1.28 1.28 0 1 0 0 2.56 1.28 1.28 0 0 0 0-2.56z"
    />
  </>,
  1.85,
);

export const Search = glyph(
  <>
    <circle cx="10.25" cy="10.25" r="7.1" />
    <path d="m15.6 15.55 5.5 5.5" strokeWidth="2.65" />
  </>,
);
export const Profile = glyph(
  <g fill="currentColor" stroke="none">
    <path d="M12 2.05c3 0 5 1.8 5 4.97 0 3.27-2.22 5.85-5 5.85S7 10.3 7 7.02C7 3.85 9 2.05 12 2.05Z" />
    <path d="M2.1 20.76c.4-3.57 3.16-5.93 6.4-6.65l3.5 2.6 3.5-2.6c3.25.72 6 3.08 6.4 6.65.08.63-.42 1.19-1.05 1.19H3.15c-.63 0-1.13-.56-1.05-1.19Z" />
  </g>,
);
export const Clock = glyph(
  <>
    <circle cx="12" cy="12.55" r="9.16" />
    <path d="M12 7.35v5.35l3.75 1.65M10 1.55h4" />
  </>,
  1.85,
);
export const Info = glyph(
  <>
    <circle cx="12" cy="12" r="9.4" />
    <path d="M12 11.5v5" />
    <circle cx="12" cy="7.5" r="1.27" fill="currentColor" stroke="none" />
  </>,
  1.8,
);
export const ArrowRight = glyph(<path d="M2.9 12h17.55m-7.8-7.4L20.7 12l-8.05 7.4" />, 2.35);
export const ArrowUpRight = glyph(<path d="M4.35 19.65 19.4 4.6M6 4.45h13.55V18" />, 2.25);
export const ChevronDown = glyph(<path d="m5 8.4 7 7.2 7-7.2" />, 2.55);
export const ChevronLeft = glyph(<path d="m15.45 4.85-7.1 7.15 7.1 7.15" />, 2.35);
export const ChevronRight = glyph(<path d="m8.55 4.85 7.1 7.15-7.1 7.15" />, 2.35);
export const Plus = glyph(<path d="M3.8 12h16.4M12 3.8v16.4" />, 2.2);
export const Minus = glyph(<path d="M3.8 12h16.4" />, 2.2);
export const X = glyph(<path d="M5.3 5.3 18.7 18.7M5.3 18.7 18.7 5.3" />);
export const Check = glyph(<path d="m3.3 12.5 5.95 6.05L20.6 5.9" />, 2.35);
export const CheckCircle = glyph(
  <>
    <circle cx="12" cy="12" r="9.75" />
    <path d="m7.5 12.3 3.05 3.2 6-7.1" />
  </>,
);
export const ExchangeIcon = glyph(
  <path d="M3 7h17l-4.5-4.5M21 17H4l4.5 4.5" />,
);
export const Trophy = glyph(
  <path d="M6.5 3h11v5.5c0 4.1-2.6 6.5-5.5 6.5s-5.5-2.4-5.5-6.5ZM6.5 5H2c0 5 1.5 7 6 7m9.5-7H22c0 5-1.5 7-6 7m-4 3v4m-4 2h8" />,
  1.8,
);
export const Loader = glyph(
  <>
    <circle cx="12" cy="12" r="9" opacity=".22" />
    <path d="M12 3a9 9 0 0 1 9 9" />
  </>,
  2.4,
);
export const Pencil = glyph(
  <path d="m3.3 20.7 1.05-5.3L16.86 2.89a1.78 1.78 0 0 1 2.5 0l1.75 1.75a1.78 1.78 0 0 1 0 2.5L8.6 19.65zM14.6 5.2l4.2 4.2M4.35 15.4l4.25 4.25" />,
  1.8,
);
export const Download = glyph(
  <path d="M12 2.3V15m-5-5 5 5.1 5-5.1M3.2 14.7v3.6a2.7 2.7 0 0 0 2.7 2.7h12.2a2.7 2.7 0 0 0 2.7-2.7v-3.6" />,
);
export const ShareIcon = glyph(
  <path d="M12 15V2.6m-5 5 5-5.1 5 5.1M7 10H5.6A2.6 2.6 0 0 0 3 12.6v5.9A2.6 2.6 0 0 0 5.6 21h12.8a2.6 2.6 0 0 0 2.6-2.5v-5.9a2.6 2.6 0 0 0-2.6-2.6H17" />,
);
export const Copy = glyph(
  <>
    <path
      opacity=".64"
      d="M15.6 4.35A2.4 2.4 0 0 0 13 2.5H5A2.5 2.5 0 0 0 2.5 5v9A2.5 2.5 0 0 0 5 16.5"
    />
    <rect x="7.3" y="6.75" width="13.95" height="14.75" rx="3" />
  </>,
  1.95,
);
export const Fingerprint = glyph(
  <path d="M3.55 8.97A8.67 8.67 0 0 1 12 2.35c4.8 0 8.7 3.88 8.7 8.7v2.4M3.4 12.5c.05 1.69-.22 3.28-.79 4.22M5.2 19.05c1.35-2.1 1.51-4.76 1.51-7.9a5.3 5.3 0 0 1 10.6 0c0 3.55-.27 6.05-1.47 9.01M8.12 21c1.86-2.85 1.96-5.74 1.96-9.72a1.92 1.92 0 0 1 3.84 0c0 1.73-.08 3.07-.24 4.43m-.54 3.13-.99 2.96m8.28-5.3-.5 1.45" />,
  1.65,
);
