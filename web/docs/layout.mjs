import { chapters, groups } from "./chapters.js";
import { icon } from "./icons.js";
import deployment from "../../deployed-testnet.json" with { type: "json" };

export const docsInputs = Object.fromEntries(
  chapters.map(({ slug, url }) => [slug || "docs", url.slice(1) + "index.html"]),
);

function navigation(current) {
  return Object.keys(groups)
    .map(
      (group) => `
    <div class="nav-section">
      <p>${group}</p>
      ${chapters
        .filter((page) => page.group === group)
        .map(
          (page) => `
        <a href="${page.url}" ${page === current ? 'aria-current="page"' : ""}>
          ${icon(page.symbol)}${page.label}
        </a>`,
        )
        .join("")}
    </div>`,
    )
    .join("");
}

function pager(page, back) {
  if (!page) return "";
  return `<a href="${page.url}" rel="${back ? "prev" : "next"}">
    ${icon(back ? "prev" : "next", 19)}
    <span><small>${back ? "Previous" : "Next"}</small>${page.label}</span>
  </a>`;
}

function contract(key, label) {
  const id = deployment.contracts[key];
  if (!id) throw new Error("Missing Testnet contract: " + key);
  return `<div class="contract">
    <a href="https://stellar.expert/explorer/testnet/contract/${id}" rel="noopener noreferrer" target="_blank">${label} ${icon("external", 16)}</a>
    <code>${id}</code>
    <button type="button" data-copy="${id}" aria-label="Copy ${label} address">${icon("copy")}</button>
  </div>`;
}

function layout(page, html) {
  const index = chapters.indexOf(page);
  const title = html.match(/<h1>(.+?)<\/h1>/)[1];
  const description = html
    .match(/<p class="lead">([\s\S]*?)<\/p>/)[1]
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replaceAll('"', "&quot;");
  const sections = Array.from(html.matchAll(/<h2 id="([\w-]+)">(.+?)<\/h2>/g));
  const article = html
    .replace(
      /<h2 id="([\w-]+)">(.+?)<\/h2>/g,
      (_, id, text) =>
        `<h2 id="${id}">${text}<a href="#${id}" aria-label="Link to ${text}">${icon("link", 17)}</a></h2>`,
    )
    .replace(/<i data-icon="(\w+)"><\/i>/g, (_, name) => icon(name, 20))
    .replace(/<div data-contract="(\w+)">([^<]+)<\/div>/g, (_, key, name) => contract(key, name));
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${title} · Hunch Docs</title>
    <meta name="description" content="${description}" />
    <link rel="canonical" href="https://hunch.today${page.url}" />
    <link rel="describedby" href="/llms.txt" type="text/plain" />
    <meta property="og:title" content="${title} · Hunch Docs" />
    <meta property="og:description" content="${description}" />
    <meta property="og:image" content="https://hunch.today/hunch-social.png" />
    <meta property="og:type" content="article" />
    <meta property="og:url" content="https://hunch.today${page.url}" />
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <script src="/docs-theme.js"></script>
    <link rel="stylesheet" href="/docs/docs.css" />
    <script type="module" src="/docs/docs.js"></script>
  </head>
  <body>
    <a class="skip" href="#article">Skip to content</a>
    <header class="bar">
      <div class="wrap">
        <div class="brand">
          <button class="nav-toggle" aria-label="Browse documentation" aria-haspopup="dialog">${icon("menu", 21)}</button>
          <a href="/docs/" aria-label="Hunch Docs home"><img alt="Hunch" src="/hunch.svg" width="103" height="24"><span>Docs</span></a>
        </div>
        <button class="find" aria-label="Search docs" aria-haspopup="dialog">
          ${icon("search", 18)}<span>Search docs</span><kbd>⌘ K</kbd>
        </button>
        <div class="utilities">
          <button class="mode" aria-label="Switch to light mode">${icon("sun", 20)}${icon("moon", 20)}</button>
          <a class="open-app" href="/">Open app ${icon("external", 17)}</a>
        </div>
      </div>
    </header>
    <div class="wrap layout">
      <nav class="chapters" aria-label="Documentation">
        ${navigation(page)}
        <div class="network">${icon("stellar")} Stellar</div>
      </nav>
      <main id="article">
        <article>
          <div class="eyebrow">
            <span>${page.group}</span>
            <button class="copy-link" data-copy="">${icon("link", 16)} Copy link</button>
          </div>
          ${article}
        </article>
        <nav class="pager" aria-label="More guides">
          ${pager(chapters[index - 1], true)}${pager(chapters[index + 1], false)}
        </nav>
      </main>
      <aside>
        <nav aria-label="On this page">
          <p>On this page</p>
          ${sections.map(([, id, text]) => `<a href="#${id}">${text}</a>`).join("")}
        </nav>
        <button class="copy-link" data-copy="">${icon("link", 16)} Copy link</button>
      </aside>
    </div>
    <dialog id="menu" aria-label="Documentation">
      <div class="dialog-bar">Browse docs<button aria-label="Close menu" data-close>${icon("close", 20)}</button></div>
    </dialog>
    <dialog id="search" aria-label="Search docs">
      <div class="dialog-bar">
        ${icon("search", 21)}
        <input autofocus type="search" placeholder="Search docs" aria-label="Search docs" autocomplete="off" spellcheck="false">
        <button data-close aria-label="Close search">${icon("close", 20)}</button>
      </div>
      <div class="matches"></div>
      <p class="sr" role="status"></p>
    </dialog>
    <div class="toast" role="status"></div>
    <noscript><nav class="fallback" aria-label="All guides">${navigation(page)}</nav></noscript>
  </body>
</html>`;
}

// Match the trailing-slash URLs served by Pages and Express before Vite's SPA fallback.
function docsRedirects(server) {
  server.middlewares.use((req, res, next) => {
    const path = req.url.split("?")[0];
    if (!chapters.some((page) => page.url === path + "/")) return next();
    res.writeHead(302, { Location: path + "/" + req.url.slice(path.length) });
    res.end();
  });
}

// Keep articles in the build as real pages. No app bootstrap or API session is needed.
export const docsLayout = {
  name: "hunch-docs",
  configureServer: docsRedirects,
  configurePreviewServer: docsRedirects,
  transformIndexHtml: {
    order: "pre",
    handler(html, { path }) {
      const page = chapters.find((p) => path === p.url + "index.html" || path === p.url);
      if (page) return layout(page, html);
    },
  },
};
