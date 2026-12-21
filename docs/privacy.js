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

// Generate 60 calibrated bezel ticks on the outer dial ring (major brass ticks every 30deg).
const ticksGroup = document.getElementById("vault-ticks");
if (ticksGroup) {
  const ns = "http://www.w3.org/2000/svg";
  for (let i = 0; i < 60; i++) {
    const angle = (i * 6 * Math.PI) / 180;
    const major = i % 5 === 0;
    const r1 = major ? 121 : 126;
    const r2 = 132;
    const line = document.createElementNS(ns, "line");
    line.setAttribute("x1", (150 + Math.cos(angle) * r1).toFixed(2));
    line.setAttribute("y1", (150 + Math.sin(angle) * r1).toFixed(2));
    line.setAttribute("x2", (150 + Math.cos(angle) * r2).toFixed(2));
    line.setAttribute("y2", (150 + Math.sin(angle) * r2).toFixed(2));
    if (major) line.setAttribute("class", "major");
    ticksGroup.appendChild(line);
  }
}

// Interactive mechanical detent on the Privacy Vault dial.
const vault = select(".vault");
if (vault) {
  let turns = 0;
  let pulseTimer;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  const engage = () => {
    turns += 1;
    vault.style.setProperty("--detent", `${turns * 60}deg`);
    vault.classList.remove("locked-click");
    // Force reflow so rapid clicks replay the mechanical shackle + pulse.
    void vault.offsetWidth;
    vault.classList.add("locked-click");
    clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => vault.classList.remove("locked-click"), 900);
  };

  vault.addEventListener("click", engage);

  // Subtle physical tilt on pointer move for desktop devices.
  const masthead = select(".policy-masthead");
  if (masthead && matchMedia("(pointer: fine)").matches) {
    masthead.addEventListener("pointermove", (e) => {
      if (reduced.matches || root.dataset.paused) return;
      const rect = vault.getBoundingClientRect();
      const dx = Math.max(-1, Math.min(1, (e.clientX - (rect.left + rect.width / 2)) / 260));
      const dy = Math.max(-1, Math.min(1, (e.clientY - (rect.top + rect.height / 2)) / 260));
      vault.style.setProperty("--tilt-x", `${(-dy * 6).toFixed(2)}deg`);
      vault.style.setProperty("--tilt-y", `${(dx * 6).toFixed(2)}deg`);
    });
    masthead.addEventListener("pointerleave", () => {
      vault.style.setProperty("--tilt-x", "0deg");
      vault.style.setProperty("--tilt-y", "0deg");
    });
  }
}
