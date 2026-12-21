// Independent particles follow the depth and changing radius of the illustrated funnel.
// The static engraving stays sharp, even when the wind is turned off.
(() => {
  const canvas = document.querySelector("#wind");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const hero = canvas.closest(".hero");
  const root = document.documentElement;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const tau = Math.PI * 2;
  const width = 1881,
    height = 836,
    start = width * 0.33;

  // Centerline, elevation, orbit radius, perspective depth, banking and angular speed.
  const layers = [
    [1320, 128, 587, 127, -0.16, 0.95],
    [1262, 222, 506, 95, -0.12, 1.17],
    [1274, 355, 496, 91, 0.13, 1.39],
    [1306, 480, 377, 75, -0.14, 1.67],
    [1220, 580, 343, 58, 0.16, 1.85],
    [1158, 674, 249, 42, -0.065, 2.14],
    [1223, 740, 156, 27, -0.03, 2.35],
  ];
  const random = (n) => (Math.random() - 0.5) * n;
  const strands = layers.flatMap(([x, y, r, depth, bank, speed]) =>
    Array.from({ length: 44 }, (_, i) => {
      const ribbon = i < 5;
      return {
        x,
        y: y + random(ribbon ? 35 : 134),
        radius: r * (1 + random(0.29)),
        depth,
        bank: bank + random(0.08),
        phase: Math.random() * tau,
        speed: speed * (1 + random(0.39)),
        width: ribbon ? 0.9 + Math.random() * 1.15 : 1 + Math.random() * 2.8,
        length: ribbon ? 0.32 + Math.random() * 0.7 : 0.003 + Math.random() ** 4 * 0.075,
        orange: i % 4 === 1,
        ribbon,
      };
    }),
  );

  let frame = 0,
    visible = false,
    last = 0,
    elapsed = 0,
    gust = 0,
    pointer = 0,
    boost = 0,
    strokeScale = 1;
  function draw() {
    const dark = root.dataset.theme === "dark";
    ctx.clearRect(start, 0, width - start, height);
    if (!canvas.width || !canvas.height || reduce.matches) return;
    ctx.lineCap = "round";
    for (const s of strands) {
      const angle = s.phase + elapsed * s.speed;
      const front = Math.sin(angle);
      // The back of the orbit disappears behind the body of the funnel.
      if (front < -0.78) continue;
      const opacity = Math.min(1, (front + 0.78) * 1.7);
      const scale = 1 + 0.025 * Math.sin(s.phase + elapsed * 1.3) + 0.025 * gust;
      const radius = s.radius * scale;
      const cy = s.y + 12 * Math.sin(s.phase + elapsed * 1.4) - 10 * gust;
      const x = s.x + Math.cos(angle) * radius;
      const y = cy + front * s.depth + (x - s.x) * s.bank;
      // Fade before the headline and the horizon at the bottom of the print.
      const tailAngle = angle - s.length;
      const tailX = s.x + Math.cos(tailAngle) * radius;
      const fade = Math.min(1, (Math.min(x, tailX) - 742) / 98, (795 - y) / 50);
      if (fade <= 0) continue;
      const color = s.orange ? (dark ? "#ff6d29" : "#e84108") : dark ? "#fff0d9" : "#252017";
      if (s.ribbon) {
        const tailY = cy + Math.sin(tailAngle) * s.depth + (tailX - s.x) * s.bank;
        const trail = ctx.createLinearGradient(x, y, tailX, tailY);
        trail.addColorStop(0, color);
        trail.addColorStop(0.35, color + "c0");
        trail.addColorStop(1, color + "00");
        ctx.strokeStyle = trail;
      } else {
        ctx.strokeStyle = color;
      }
      ctx.globalAlpha = opacity * fade * (s.ribbon ? 0.76 : 0.88);
      ctx.lineWidth = s.width * strokeScale * (0.83 + 0.16 * front);
      ctx.beginPath();
      ctx.moveTo(x, y);
      const steps = s.ribbon ? 18 : 1;
      for (let j = 1; j <= steps; j++) {
        const a = angle - (s.length * j) / steps;
        const dx = Math.cos(a) * radius;
        ctx.lineTo(s.x + dx, cy + Math.sin(a) * s.depth + dx * s.bank);
      }
      ctx.stroke();
    }
  }
  function tick(now) {
    frame = requestAnimationFrame(tick);
    if (now - last < 1000 / 60 - 1) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    boost *= Math.exp(-2.2 * dt);
    gust += (boost + pointer - gust) * (1 - Math.exp(-5 * dt));
    elapsed += dt * (1 + gust);
    draw();
  }
  function sync() {
    const running =
      visible &&
      !document.hidden &&
      !document.querySelector("dialog[open]") &&
      !root.dataset.paused &&
      !reduce.matches;
    if (!running) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else if (!frame) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }
  new ResizeObserver(([entry]) => {
    const size = entry.contentRect;
    const dpr = Math.min(1.6, devicePixelRatio, 2560 / size.width);
    strokeScale = Math.min(1.6, Math.max(1, 780 / size.width));
    canvas.width = Math.round(size.width * dpr);
    canvas.height = Math.round(size.height * dpr);
    if (!canvas.width || !canvas.height) return;
    ctx.setTransform(
      canvas.width / (width - start),
      0,
      0,
      canvas.height / height,
      (-start * canvas.width) / (width - start),
      0,
    );
    draw();
  }).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  }).observe(canvas);
  const observer = new MutationObserver(() => {
    draw();
    sync();
  });
  observer.observe(root, { attributes: true, attributeFilter: ["data-theme", "data-paused"] });
  document
    .querySelectorAll("dialog")
    .forEach((dialog) => observer.observe(dialog, { attributes: true, attributeFilter: ["open"] }));
  document.addEventListener("visibilitychange", sync);
  reduce.addEventListener("change", sync);
  hero.addEventListener("pointermove", (event) => {
    if (!frame || event.pointerType !== "mouse") return;
    const rect = canvas.getBoundingClientRect();
    pointer = Math.max(0, 1 - Math.abs((event.clientX - rect.left) / rect.width - 0.5) * 2) * 0.75;
  });
  hero.addEventListener("pointerleave", () => {
    pointer = 0;
  });
  hero.addEventListener("pointerdown", (event) => {
    if (frame && !event.target.closest("a,button")) boost = 2.35;
  });
})();
