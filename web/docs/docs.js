import { daybreak } from "../src/lib/daybreak.js";
import { setupSearch } from "./search.js";

const root = document.documentElement;
const mode = document.querySelector(".mode");
function setTheme(theme) {
  root.dataset.theme = theme;
  mode.setAttribute(
    "aria-label",
    theme === "light" ? "Switch to dark mode" : "Switch to light mode",
  );
}
setTheme(root.dataset.theme || "dark");
mode.addEventListener("click", () => {
  setTheme(root.dataset.theme === "light" ? "dark" : "light");
  try {
    localStorage.setItem("hunch_docs_theme", root.dataset.theme);
  } catch {
    // Keep the choice for this page.
  }
});

const menu = document.querySelector("#menu");
menu.append(document.querySelector(".chapters").cloneNode(true));
document.querySelector(".nav-toggle").addEventListener("click", () => {
  menu.showModal();
  menu.querySelector('[aria-current="page"]').scrollIntoView({ block: "nearest" });
});
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("click", (event) => {
    if (event.target.closest("[data-close],a")) dialog.close();
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom
    )
      dialog.close();
  });
}
setupSearch();

const links = [...document.querySelectorAll("aside nav a")];
const headings = links.map((link) => document.getElementById(link.hash.slice(1)));
let current;
function updateSection() {
  const bottom = scrollY + innerHeight >= root.scrollHeight - 2;
  const index = bottom
    ? headings.length - 1
    : Math.max(
        0,
        headings.findLastIndex((heading) => heading.getBoundingClientRect().top <= 140),
      );
  if (current !== links[index]) {
    current?.removeAttribute("aria-current");
    current = links[index];
    current.setAttribute("aria-current", "location");
  }
}
window.addEventListener("scroll", updateSection, { passive: true });
window.addEventListener("resize", updateSection);
updateSection();

const toast = document.querySelector(".toast");
let clearToast;
for (const button of document.querySelectorAll("[data-copy]")) {
  button.addEventListener("click", async () => {
    const value = button.dataset.copy || location.href;
    clearTimeout(clearToast);
    try {
      await navigator.clipboard.writeText(value);
      toast.textContent = button.dataset.copy ? "Address copied" : "Link copied";
    } catch {
      window.prompt("Copy this text", value);
    }
    clearToast = setTimeout(() => (toast.textContent = ""), 2100);
  });
}

function sunrise(canvas) {
  try {
    const draw = daybreak(canvas);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return draw(2.4);
    const start = performance.now();
    let previous = -Infinity;
    function paint(now) {
      const elapsed = Math.max(0, now - start);
      if (elapsed - previous >= 40 || elapsed >= 2400) {
        draw(Math.min(elapsed / 1000, 2.4));
        previous = elapsed;
      }
      if (elapsed < 2400) requestAnimationFrame(paint);
    }
    requestAnimationFrame(paint);
  } catch {
    canvas.hidden = true;
  }
}
const canvas = document.querySelector(".daybreak canvas");
if (canvas) sunrise(canvas);

const outcomes = document.querySelectorAll("[data-won]");
for (const option of outcomes) {
  option.addEventListener("click", () => {
    const won = option.dataset.won === "true";
    for (const other of outcomes) other.setAttribute("aria-pressed", String(other === option));
    document.getElementById("reward").textContent = won ? "+2" : "0";
    document.getElementById("total").firstChild.nodeValue = won ? "52 " : "50 ";
    document.getElementById("example-result").textContent = won
      ? "At $2,010, your pick wins. You can claim 2 test USDC in addition to your deposit."
      : "At $1,990, your pick misses. You earn no prize and keep your 50 test USDC.";
  });
}

const calculator = document.querySelector(".calculator");
if (calculator) {
  const amount = document.getElementById("amount");
  const minutes = document.getElementById("minutes");
  // The other winner has 50 USDC at five minutes. Both use the same time unit.
  function calculate() {
    const weight = amount.valueAsNumber * minutes.valueAsNumber;
    const other = 50 * 5;
    const total = weight + other;
    const share = (weight / total) * 100;
    function payout(w) {
      return Math.floor((12 * 1e7 * w) / total) / 1e7 + " USDC";
    }
    document.getElementById("minutes-value").value = minutes.value + " min";
    document.getElementById("amount-value").value = amount.value + " USDC";
    minutes.setAttribute("aria-valuetext", minutes.value + " minutes");
    amount.setAttribute("aria-valuetext", amount.value + " test USDC");
    document.getElementById("percent").textContent = share.toFixed(2) + "%";
    document.getElementById("your-prize").textContent = payout(weight);
    document.getElementById("other-prize").textContent = payout(other);
    calculator.style.setProperty("--share", share + "%");
  }
  calculator.addEventListener("input", calculate);
  document.getElementById("reset").addEventListener("click", () => {
    amount.value = amount.defaultValue;
    minutes.value = minutes.defaultValue;
    calculate();
  });
  calculate();
}
