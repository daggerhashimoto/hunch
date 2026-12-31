// All drawings use the same 24-unit grid as the app controls.
const strokes = {
  intro:
    '<path d="M2 19h20M4 22h16M6 16a6 6 0 1 1 12 0M12 2v3M2 7l2.5 2.5M22 7l-2.5 2.5M2 14h1m18 0h1"/>',
  flag: '<path d="M5 22V3m0 1c5-5 9 4 15 0v11c-6 4-10-5-15 0"/>',
  wallet:
    '<path d="m18 7-1-4L5 6a3 3 0 0 0-2 3v9a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2H5"/><path d="M21 12h-5a2 2 0 1 0 0 4h5"/>',
  markets: '<path d="M3 20h18M5 16v-4m7 4V7m7 9V3M3 9l8-5"/>',
  prize:
    '<path d="M6.5 3h11v6a5.5 5.5 0 0 1-11 0zM6 5H2v1a6 6 0 0 0 5 6m11-7h4v1a6 6 0 0 1-5 6m-5 3v5m-5 1h10"/>',
  vault:
    '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="12" cy="12" r="4"/><path d="M12 8V6m0 12v-2m4-4h2M6 12h2"/>',
  exchange: '<path d="M3 7h17l-5-5m6 15H4l5 5"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  code: '<path d="m7 6-5 6 5 6M17 6l5 6-5 6M14 3l-4 18"/>',
  help: '<circle cx="12" cy="12" r="9.5"/><path d="M9 9a3 3 0 1 1 4 2.83c-.8.3-1 .8-1 1.67M12 17v.1"/>',
  search: '<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
  external: '<path d="M6 18 18 6M6 6h12v12"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  moon: '<path d="M21 13A9 9 0 1 1 11 3a8 8 0 0 0 10 10Z"/>',
  next: '<path d="M3 12h18m-7-7 7 7-7 7"/>',
  prev: '<path d="M21 12H3m7-7-7 7 7 7"/>',
  link: '<path d="M9 15l6-6M7 11l-3 3a4.25 4.25 0 0 0 6 6l3-3m4-4 3-3a4.25 4.25 0 0 0-6-6l-3 3"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2"/>',
  menu: '<path d="M3 5h18M3 12h18M3 19h12"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  time: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  stellar: '<path d="M4 13a8 8 0 0 1 14-6m2 4a8 8 0 0 1-14 6M2 14 22 4M2 20l20-10"/>',
};

export function icon(name, size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7" aria-hidden="true">${strokes[name]}</svg>`;
}
