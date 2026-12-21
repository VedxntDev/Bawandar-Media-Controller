// Keep the section index synced with scroll position and hash navigation.
const sections = all(".policy nav a").map((link) => ({
  link,
  section: document.getElementById(link.hash.slice(1)),
}));
let currentSection;
function highlightSection() {
  if (!sections.length) return;
  const bottom = innerHeight + scrollY >= root.scrollHeight - 4;
  const next = bottom
    ? sections.at(-1)
    : sections.findLast(({ section }) => section.getBoundingClientRect().top <= innerHeight * 0.34) ||
      sections[0];
  if (next === currentSection) return;
  currentSection?.link.removeAttribute("aria-current");
  next.link.setAttribute("aria-current", "location");
  currentSection = next;
}
window.addEventListener("scroll", highlightSection, { passive: true });
window.addEventListener("resize", highlightSection);
window.addEventListener("pageshow", highlightSection);
highlightSection();

// Toggle tape transport when the user clicks the cassette.
const cassette = select(".cassette");
if (cassette) {
  cassette.addEventListener("click", () => {
    const paused = cassette.classList.toggle("stopped");
    cassette.setAttribute("aria-pressed", String(paused));
    cassette.setAttribute(
      "aria-label",
      paused
        ? "Analog cassette tape paused. Click to spin reels."
        : "Analog cassette tape spinning. Click to pause reels.",
    );
  });
}
