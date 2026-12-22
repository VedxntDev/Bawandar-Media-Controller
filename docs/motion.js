// The concentric lines behind the popup follow the two demo players.
// Nothing is drawn while the panel is out of view or the preview is paused.
(() => {
  const canvas = select(".rings");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const panel = select(".remote");
  const record = select(".disc");
  let recordVisible = false;
  let frame = 0,
    last = 0,
    phase = 0,
    visible = false,
    pointer = 0;
  function draw() {
    const { width, height } = canvas;
    if (!width || !height) return;
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = root.dataset.theme === "dark" ? "#79aeff" : "#3667a9";
    ctx.lineWidth = width / 700;
    const amplitude = music.playing ? (ducking ? 0.31 : 1) : 0.08;
    const scale = Math.min(width, height);
    for (let line = 0; line < 32; line++) {
      ctx.globalAlpha = 0.09 + 0.49 * Math.sin((Math.PI * line) / 32) ** 1.8;
      ctx.beginPath();
      const center = width * (0.5 + 0.06 * pointer);
      for (let j = 0; j <= 152; j++) {
        const t = (j * Math.PI) / 76;
        const wave =
          Math.sin(4 * t + phase + line * 0.115) * 0.069 +
          Math.cos(6 * t - phase * 1.52) * 0.043 +
          Math.sin(2 * t + phase * 0.9 - line * 0.07) * 0.11;
        const r = scale * (0.265 + line * 0.0096) * (1 + wave * amplitude);
        const x = center + Math.cos(t) * r * 1.12,
          y = height * 0.52 + Math.sin(t) * r * 0.95;
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }
  function tick(now) {
    frame = requestAnimationFrame(tick);
    if (now - last < 32) return;
    const strength = sessions.energy();
    if (recordVisible) record.style.setProperty("--pulse", strength.toFixed(2));
    phase += Math.min(0.08, (now - last) / 1000) * (0.83 + strength * 2.7);
    last = now;
    if (visible) draw();
  }
  function sync() {
    const active =
      (visible || (recordVisible && sessions.enabled && music.playing)) &&
      canAnimate() &&
      !document.hidden &&
      !select("dialog[open]") &&
      (music.playing || clip.playing);
    if (active && !frame) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    } else if (!active) {
      cancelAnimationFrame(frame);
      frame = 0;
      record.style.removeProperty("--pulse");
    }
    if (visible) draw();
  }
  new ResizeObserver(([entry]) => {
    const dpr = Math.min(devicePixelRatio, 1.5);
    canvas.width = Math.round(entry.contentRect.width * dpr);
    canvas.height = Math.round(entry.contentRect.height * dpr);
    if (visible) draw();
  }).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  }).observe(panel);
  new IntersectionObserver(([entry]) => {
    recordVisible = entry.isIntersecting;
    sync();
  }).observe(record);
  const state = new MutationObserver(sync);
  state.observe(select("#audition"), { attributes: true, attributeFilter: ["aria-pressed"] });
  state.observe(root, { attributes: true, attributeFilter: ["data-paused", "data-theme"] });
  for (const tab of tabs) state.observe(tab.node, { attributes: true, attributeFilter: ["class"] });
  for (const dialog of all("dialog")) state.observe(dialog, { attributes: true, attributeFilter: ["open"] });
  document.addEventListener("visibilitychange", sync);
  reducedMotion.addEventListener("change", sync);
  panel.addEventListener("pointermove", (event) => {
    if (!frame || event.pointerType !== "mouse") return;
    const rect = panel.getBoundingClientRect();
    pointer = ((event.clientX - rect.x) / rect.width) * 2 - 1;
  });
  panel.addEventListener("pointerleave", () => {
    pointer = 0;
  });
})();
