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
  select('meta[name="theme-color"]').content = dark ? "#05070b" : "#f4f7fb";
  describe(themeButton, dark ? "Switch to light mode" : "Switch to dark mode");
}
applyTheme(root.dataset.theme);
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
  document.startViewTransition(change);
};
const menu = select("#menu");
const menuToggle = select("#menu-toggle");
function toggleMenu(open) {
  menu.classList.toggle("open", open);
  menuToggle.setAttribute("aria-expanded", String(open));
  if (open) select("a", menu).focus({ preventScroll: true });
}
menuToggle.addEventListener("click", () => toggleMenu(!menu.classList.contains("open")));
matchMedia("(max-width: 760px)").addEventListener("change", () => toggleMenu(false));
function closeOutsideMenu(event) {
  if (menu.classList.contains("open") && !menuToggle.contains(event.target) && !menu.contains(event.target))
    toggleMenu(false);
}
menu.addEventListener("click", (event) => {
  if (event.target.closest("a")) toggleMenu(false);
});
document.addEventListener("click", closeOutsideMenu);
document.addEventListener("focusin", closeOutsideMenu);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && menu.classList.contains("open")) {
    toggleMenu(false);
    menuToggle.focus({ preventScroll: true });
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

// Let visitors on a phone take the install page to a desktop browser.
if (!STORE_URL) {
  const setup = select("#setup");
  select(".setup-preview", setup).onclick = () => setup.close();
  const handoff = document.createElement("button");
  handoff.className = "desktop-link";
  handoff.type = "button";
  handoff.textContent = "Copy link for desktop";
  handoff.setAttribute("aria-live", "polite");
  const home =
    location.protocol === "file:" ? "https://bawandar-sigma.vercel.app/" : new URL("./", location.href).href;
  handoff.onclick = async () => {
    try {
      await navigator.clipboard.writeText(home);
      handoff.textContent = "Link copied";
    } catch {
      const field = document.createElement("input");
      field.readOnly = true;
      field.value = home;
      field.className = "desktop-link";
      field.setAttribute("aria-label", "Copy this link to open on desktop");
      handoff.replaceWith(field);
      field.select();
    }
  };
  setup.addEventListener("close", () => {
    handoff.textContent = "Copy link for desktop";
  });
  select("p", setup).after(handoff);
}
