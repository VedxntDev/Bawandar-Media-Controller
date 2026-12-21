// Keep the index in sync on direct links, manual scrolling and browser navigation.
const versions = all(".release-index a").map((link) => ({
  link,
  article: document.getElementById(link.hash.slice(1)),
}));
let active;
function highlightRelease() {
  // The final post may be too short to scroll all the way to the top.
  const bottom = innerHeight + scrollY >= root.scrollHeight - 2;
  const current = bottom
    ? versions.at(-1)
    : versions.findLast(({ article }) => article.getBoundingClientRect().top <= innerHeight * 0.32) ||
      versions[0];
  if (current === active) return;
  active?.link.removeAttribute("aria-current");
  current.link.setAttribute("aria-current", "location");
  active = current;
}
window.addEventListener("scroll", highlightRelease, { passive: true });
window.addEventListener("resize", highlightRelease);
window.addEventListener("pageshow", highlightRelease);
highlightRelease();

// Each permanent link works as a plain anchor when clipboard access is unavailable.
if (navigator.clipboard?.writeText) {
  const status = select(".copy-status");
  for (const link of all(".permalink")) {
    const label = select("span", link);
    const version = link.hash.slice(1);
    let timer;
    function reset() {
      label.textContent = "Copy link";
      link.setAttribute("aria-label", "Copy link to " + version);
      link.classList.remove("copied");
    }
    reset();
    link.addEventListener("click", async (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      clearTimeout(timer);
      try {
        status.textContent = "";
        await navigator.clipboard.writeText(link.href);
        label.textContent = "Copied";
        status.textContent = "Link copied for " + version;
        link.setAttribute("aria-label", "Copied link for " + version);
        link.classList.add("copied");
        timer = setTimeout(reset, 2000);
      } catch {
        location.hash = link.hash;
        status.textContent = "Copy the link from your address bar.";
        link.classList.remove("copied");
        label.textContent = "Link";
        link.setAttribute("aria-label", "Link to " + version);
      }
    });
  }
}
