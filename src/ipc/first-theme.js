// Runs before the page is parsed, often before it has a root element to hold the attribute.
(() => {
  const chosen = "CHOSEN";
  const light = matchMedia("(prefers-color-scheme: light)").matches;
  const wear = () => {
    const root = document.documentElement;
    if (root) root.dataset.theme = chosen === "system" ? (light ? "light" : "dark") : chosen;
    return root !== null;
  };
  if (wear()) return;
  const parsing = new MutationObserver(() => {
    if (wear()) parsing.disconnect();
  });
  parsing.observe(document, { childList: true });
})();
