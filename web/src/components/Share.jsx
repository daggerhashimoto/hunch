import { useRef, useEffect } from "react";
import { CheckCircle, Copy, Download } from "./Icons";
import { cash, prediction, when, isPrice, direction, price, sideText } from "../lib/market";
import { hunch } from "../lib/brand";
import { useApp, External, Empty } from "./Common";
import { StatefulButton } from "./Aceternity";

function draw(canvas, pick, info) {
  const ctx = canvas.getContext("2d");
  const { mint, ink, paper } = hunch;
  ctx.save();
  ctx.fillStyle = ink;
  ctx.fillRect(0, 0, 1080, 1080);
  ctx.save();
  ctx.translate(68, 66);
  ctx.scale(0.9, 0.9);
  ctx.fillStyle = mint;
  ctx.fill(new Path2D(hunch.arch + hunch.eye));
  ctx.restore();
  ctx.fillStyle = paper;
  ctx.font = "540 42px Inter, sans-serif";
  ctx.letterSpacing = "-1px";
  ctx.textAlign = "right";
  ctx.fillText("Predictions on Stellar", 1012, 126);
  ctx.textAlign = "left";
  const isQuote = isPrice(pick);
  const heading = isQuote
    ? ["I picked " + pick.assetSymbol, direction(pick, pick.side), price(pick.targetPriceUsd)]
    : ["I picked " + sideText(pick.side), pick.question];
  let size = 146,
    lines;
  do {
    ctx.font = "770 " + size + "px Inter, sans-serif";
    ctx.letterSpacing = -0.034 * size + "px";
    lines = [heading[0]];
    for (const part of heading.slice(1)) {
      let line = "";
      for (const word of part.split(" ")) {
        if (line && ctx.measureText(line + " " + word).width > 944) {
          lines.push(line);
          line = "";
        }
        line = line ? line + " " + word : word;
      }
      lines.push(line);
    }
    if (lines.length * size * 1.04 <= 478 && lines.every((line) => ctx.measureText(line).width <= 944))
      break;
    size -= 4;
  } while (size > 24);
  lines.forEach((line, i) => {
    ctx.fillStyle = i === (isQuote ? 1 : 0) ? getComputedStyle(canvas).color : paper;
    ctx.fillText(line, 65, 477 + size * (0.35 + (i - (lines.length - 1) / 2) * 1.04), 944);
  });
  ctx.fillStyle = paper;
  ctx.font = "580 50px Inter, sans-serif";
  ctx.letterSpacing = "-1.3px";
  ctx.fillText(info, 68, 815, 944);

  // A ticket edge drawn at the same incline as the h stems.
  ctx.fillStyle = mint;
  ctx.fillRect(0, 900, 1080, 180);
  ctx.fillStyle = ink;
  ctx.save();
  ctx.translate(68, 961);
  ctx.scale(0.54, 0.54);
  ctx.fill(new Path2D(hunch.arch + hunch.eye + hunch.letters + hunch.period + hunch.today), "evenodd");
  ctx.restore();
  ctx.transform(1, 0, -0.12, 1, 663, 900);
  for (let i = 0; i < 12; i++) ctx.fillRect(i * 32, 0, (i + 1) * 2.45, 180);
  ctx.restore();
}
export default function Share() {
  const { share: s, go, notify } = useApp();
  const ref = useRef(null);
  const title = s ? "I picked " + prediction(s, s.side) : "";
  const info = s
    ? cash(s.amount).replace(" USDC", " test USDC") + (isPrice(s) ? " · " + when(s.expiryTs, 0, true) : "")
    : "";
  useEffect(() => {
    if (!ref.current || !s) return;
    const canvas = ref.current;
    draw(canvas, s, info);
    document.fonts.ready.then(() => {
      if (ref.current === canvas) draw(canvas, s, info);
    });
  }, [s, info]);
  if (!s) return <Empty>No pick selected.</Empty>;
  function save() {
    const link = document.createElement("a");
    link.download = "hunch-" + s.id + ".png";
    link.href = ref.current.toDataURL("image/png");
    link.click();
  }
  async function copy() {
    const text = `${title}\n${info}\nHunch · Predictions on Stellar · https://${hunch.domain}/`;
    try {
      await navigator.clipboard.writeText(text);
      notify({ message: "Caption copied" });
    } catch {
      window.prompt("Copy your caption", text);
    }
  }
  return (
    <div className="wide split">
      <canvas
        data-positive={isPrice(s) ? s.isAbove === s.side : s.side}
        width="1080"
        height="1080"
        ref={ref}
        role="img"
        aria-label={title + " · " + info + " · Hunch on Stellar"}
      />
      <div className="stack">
        <h2>
          {s.confirmed && <CheckCircle className="mint" />}
          {s.confirmed ? "Pick confirmed" : "Share pick"}
        </h2>
        <div className="pair">
          <button className="small" onClick={save}>
            <Download />
            Save image
          </button>
          <button className="small" onClick={copy}>
            <Copy />
            Copy caption
          </button>
        </div>
        <StatefulButton onClick={() => go("picks", true)}>My picks</StatefulButton>
        <External url={s.url}>View transaction</External>
      </div>
    </div>
  );
}
