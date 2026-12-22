// Projection space is shared by the two engraved editions. Render moving ink on
// a separate transparent canvas so the print stays crisp at all resolutions.
(() => {
  const canvas = document.querySelector("#wind");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const hero = canvas.closest(".hero");
  const root = document.documentElement;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const width = 1706,
    height = 922,
    tau = Math.PI * 2;
  const random = (size) => (Math.random() - 0.5) * size;
  // Center, radius, depth, bank and angular velocity, from the crown to the foot.
  const layers = [
    [1565, 65, 390, 132, -0.16, 1.24],
    [1540, 192, 337, 89, -0.29, 1.5],
    [1514, 305, 277, 75, -0.36, 1.7],
    [1456, 427, 229, 61, -0.45, 1.98],
    [1388, 520, 208, 55, -0.45, 2.13],
    [1318, 610, 141, 45, -0.44, 2.55],
    [1273, 715, 76, 25, -0.37, 3.13],
    [1260, 787, 45, 16, -0.19, 4.1],
    // The LP in front of the left mountain range, and a second smaller one.
    [298, 690, 308, 102, 0.44, 1.07],
    [1566, 483, 128, 37, -0.59, 1.51],
  ];
  const trails = layers.flatMap(([x, y, r, d, bank, speed], i) =>
    Array.from({ length: i === 8 ? 64 : 43 }, (_, j) => {
      const vinyl = i >= 8;
      const stream = j < 6;
      const radius = vinyl ? 0.45 + Math.random() * 0.7 : 1 + random(0.55);
      return {
        x,
        y: y + (vinyl ? 0 : random(stream ? 28 : 108)),
        r: r * radius,
        d: d * radius,
        bank: bank + (vinyl ? 0 : random(0.08)),
        phase: Math.random() * tau,
        omega: speed * (1 + random(0.39)),
        size: stream ? 1.1 + Math.random() * 1.6 : 1.2 + Math.random() * 2.35,
        length: stream ? 0.31 + Math.random() * 0.93 : 0.004 + Math.random() ** 4 * 0.094,
        stream,
        vinyl,
        gold: j % 3 !== 1,
      };
    }),
  );
  const sparks = Array.from({ length: 130 }, (_, i) => ({
    x: Math.random() * width,
    y: Math.random() * height,
    speed: 8 + Math.random() * 27,
    phase: Math.random() * tau,
    radius: 0.6 + Math.random() ** 3 * 2.6,
    glint: i % 12 === 0,
  }));
  let frame = 0,
    visible = false,
    last = 0,
    elapsed = 0,
    boost = 0,
    gust = 0,
    pointer = 0,
    strokeScale = 1,
    intensity = 0;
  function draw() {
    if (!canvas.width || !canvas.height) return;
    ctx.clearRect(0, 0, width, height);
    if (reduce.matches) return;
    const dark = root.dataset.theme === "dark";
    const hot = dark ? "#ffcb61" : "#b86d04";
    const ink = dark ? "#fff4d7" : "#2c210d";
    ctx.lineCap = "round";
    for (const s of trails) {
      const a = s.phase + elapsed * s.omega;
      const depth = Math.sin(a);
      // Foreshortening and occlusion hide the far side of the vortex.
      if (!s.vinyl && depth < -0.61) continue;
      const fade = s.vinyl ? 0.34 + 0.28 * Math.cos(a * 2) : Math.min(1, (depth + 0.61) * 2.1);
      const scale = s.vinyl ? 1 : 1 + gust * 0.045 + intensity * 0.06;
      const cy = s.vinyl ? s.y : s.y + 10 * Math.sin(s.phase + elapsed * 1.45) - 9 * gust;
      const r = s.r * scale;
      const x = s.x + Math.cos(a) * r;
      const y = cy + depth * s.d + (x - s.x) * s.bank;
      const end = a - s.length;
      const tailX = s.x + Math.cos(end) * r;
      if (!s.vinyl && Math.min(x, tailX) < 1160 && y < 510) continue;
      if (Math.min(x, tailX) > width || Math.max(x, tailX) < 0) continue;
      const color = s.gold ? hot : ink;
      ctx.strokeStyle = color;
      if (s.stream) {
        const tailY = cy + Math.sin(end) * s.d + (tailX - s.x) * s.bank;
        const brush = ctx.createLinearGradient(x, y, tailX, tailY);
        brush.addColorStop(0, color);
        brush.addColorStop(0.31, color + "b0");
        brush.addColorStop(1, color + "00");
        ctx.strokeStyle = brush;
      }
      ctx.globalAlpha = Math.min(1, fade * (s.stream ? 0.74 : 0.94) * (1 + intensity * 0.45));
      ctx.lineWidth = s.size * strokeScale * (0.82 + 0.18 * depth);
      ctx.beginPath();
      ctx.moveTo(x, y);
      const steps = s.stream ? 16 : 1;
      for (let j = 1; j <= steps; j++) {
        const angle = a - (s.length * j) / steps;
        const dx = Math.cos(angle) * r;
        ctx.lineTo(s.x + dx, cy + Math.sin(angle) * s.d + dx * s.bank);
      }
      ctx.stroke();
    }
    // Windblown flecks drift across the landscape, outside the reading area.
    ctx.fillStyle = hot;
    for (const p of sparks) {
      const x = (p.x + elapsed * p.speed * 1.8) % width;
      const y = height - ((p.y + elapsed * p.speed) % height);
      const edge = Math.min(1, Math.max(0, Math.abs(x - width / 2) - 330, y - 595) / 175);
      if (!edge) continue;
      const light = 0.5 + 0.5 * Math.cos(p.phase + elapsed * 2);
      ctx.globalAlpha = edge * light * (dark ? 0.95 : 0.66);
      const radius = p.radius * strokeScale * (0.65 + intensity * 0.44);
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, tau);
      ctx.fill();
      if (p.glint) {
        const arm = radius * (1 + light ** 3 * 3.6);
        ctx.fillRect(x - arm, y - 0.6, arm * 2, 1.2);
        ctx.fillRect(x - 0.6, y - arm, 1.2, arm * 2);
      }
    }
    // Audio energy lights the needle point and the left record's label.
    if (dark) {
      ctx.globalCompositeOperation = "lighter";
      for (const [x, y, r] of [
        [1257, 799, 119],
        [310, 678, 111],
        [175, 349, 145],
      ]) {
        ctx.globalAlpha = 0.19 + 0.06 * Math.sin(3 * elapsed) + 0.14 * gust + intensity * 0.52;
        const light = ctx.createRadialGradient(x, y, 0, x, y, r);
        light.addColorStop(0, "#ffb03d");
        light.addColorStop(1, "#c87c0000");
        ctx.fillStyle = light;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.globalAlpha = 1;
  }
  function tick(now) {
    frame = requestAnimationFrame(tick);
    if (now - last < 1000 / 60 - 1) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    boost *= Math.exp(-2.2 * dt);
    gust += (boost + pointer - gust) * (1 - Math.exp(-5 * dt));
    intensity += (sessions.energy() - intensity) * (1 - Math.exp(-14 * dt));
    elapsed += dt * (1 + gust + intensity * 0.85);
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
    strokeScale = Math.min(1.6, Math.max(1, 1200 / size.width));
    canvas.width = Math.round(size.width * dpr);
    canvas.height = Math.round(size.height * dpr);
    if (!canvas.width || !canvas.height) return;
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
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
    const x = (event.clientX - rect.left) / rect.width;
    pointer = Math.max(0, 1 - Math.min(Math.abs(x - 0.84), Math.abs(x - 0.16)) * 3.5) * 0.85;
  });
  hero.addEventListener("pointerleave", () => {
    pointer = 0;
  });
  hero.addEventListener("pointerdown", (event) => {
    if (frame && !event.target.closest("a,button,.sampler")) boost = 2.35;
  });
})();
