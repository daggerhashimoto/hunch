// Apply the saved reading theme before the first paint, including on deep links.
try {
  if (localStorage.getItem("hunch_docs_theme") === "light") {
    document.documentElement.dataset.theme = "light";
  }
} catch {
  // The default dark theme works without site storage.
}
