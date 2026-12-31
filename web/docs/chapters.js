export const groups = {
  "Getting started": [
    ["", "Introduction", "intro"],
    ["first-pick", "Your first pick", "flag"],
    ["wallets", "Wallets & access", "wallet"],
  ],
  "Using Hunch": [
    ["markets", "Markets", "markets"],
    ["prize-pool", "Prize pool", "prize"],
    ["settlement", "Results & claims", "check"],
    ["vault", "Vault & withdrawals", "vault"],
    ["exchange", "Ticket exchange", "exchange"],
  ],
  Reference: [
    ["contracts", "Network & contracts", "code"],
    ["faq", "FAQ", "help"],
  ],
};

export const chapters = Object.entries(groups).flatMap(([group, items]) =>
  items.map(([slug, label, symbol]) => ({
    group,
    label,
    symbol,
    slug,
    url: slug ? `/docs/${slug}/` : "/docs/",
  })),
);
