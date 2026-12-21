// Paste the published Chrome Web Store listing URL here to switch every install link.
const STORE_URL = "";

const select = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];

const root = document.documentElement;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const canAnimate = () => !reducedMotion.matches && !root.dataset.paused;
const themeButton = select("#theme");

function savePreference(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Private browsing can disable storage. */
  }
}
function describe(button, text) {
  button.title = text;
  button.setAttribute("aria-label", text);
}
function applyTheme(theme) {
  const dark = theme === "dark";
  root.dataset.theme = theme;
  select('meta[name="theme-color"]').content = dark ? "#0b0c0d" : "#faf9f4";
  describe(themeButton, dark ? "Switch to light mode" : "Switch to dark mode");
}
applyTheme(root.dataset.theme);
// Start loading the alternate print on intent so that the wipe reveals the artwork.
function prepareTheme() {
  if (!select(".hero")) return;
  const print = new Image();
  print.src = root.dataset.theme === "dark" ? "assets/storm.webp" : "assets/storm-night.webp";
  return print;
}
themeButton.addEventListener("pointerenter", prepareTheme);
themeButton.addEventListener("focus", prepareTheme);
themeButton.onclick = () => {
  const theme = root.dataset.theme === "dark" ? "light" : "dark";
  const change = () => {
    applyTheme(theme);
    savePreference("bawandar-theme", theme);
  };
  if (!canAnimate() || !document.startViewTransition) return change();
  const rect = themeButton.getBoundingClientRect();
  root.style.setProperty("--sun-x", rect.x + rect.width / 2 + "px");
  root.style.setProperty("--sun-y", rect.y + rect.height / 2 + "px");
  const print = prepareTheme();
  document.startViewTransition(async () => {
    change();
    // A failed image request should never prevent a palette change.
    await print?.decode().catch(() => {});
  });
};
const menu = select("#menu");
const menuToggle = select("#menu-toggle");
function toggleMenu(open) {
  menu.classList.toggle("open", open);
  menuToggle.setAttribute("aria-expanded", String(open));
}
menuToggle.addEventListener("click", () => toggleMenu(!menu.classList.contains("open")));
document.addEventListener("click", (e) => {
  if (!menuToggle.contains(e.target)) toggleMenu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && menu.classList.contains("open")) {
    toggleMenu(false);
    menuToggle.focus();
  }
});
for (const dialog of all("dialog")) {
  select(".close", dialog).onclick = () => dialog.close();
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom)
      dialog.close();
  });
}
for (const link of all("[data-install]")) {
  if (STORE_URL) {
    link.href = STORE_URL;
  } else {
    link.setAttribute("aria-haspopup", "dialog");
    link.onclick = (event) => {
      event.preventDefault();
      select("#setup").showModal();
    };
  }
}
