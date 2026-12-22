// A field of light from a rotating column of air, sampled into a grid of type.
// All dimensions in the simulation are relative to the height of the scene.
(() => {
  const tau = 2 * Math.PI;
  const { sin, cos, exp, min, max, floor } = Math;

  let seed = 1873;
  // Start from the same pose for first paint, stills and reduced motion.
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  const strands = Array.from({ length: 172 }, (_, i) => ({
    offset: random() * tau,
    phase: random() * tau,
    speed: 0.64 + random() * 0.55,
    radius: i < 130 ? 0.7 + random() * 0.46 : 1.2 + random() * 0.7,
    twist: 25 + random() * 20,
    strength: (i < 130 ? 1 : 0.42) * (0.12 + random() ** 3 * 1.8),
  }));

  // The core follows the prevailing wind. Cache its profile at each
  // elevation so every strand samples the same eye and silhouette.
  const profile = Array.from({ length: 244 }, (_, j) => {
    const h = (j + 0.5) / 244;
    const spread = 0.024 + 0.068 * h + 0.123 * h * h + 0.186 * h ** 5;
    return {
      h,
      spread,
      axis: 0.056 * sin(h * 5.8 - 3.55) + 0.054 * h - 0.044,
      twist: h - 0.22 * h * h,
      weight: (0.09 + spread * 5.6) * min(1, h * 9, (1 - h) * 13),
    };
  });
  function vortex(plot, time, bend, strength) {
    for (const { h, spread, axis, twist, weight } of profile) {
      const center = axis + bend * h + 0.009 * sin(h * 11 - time * 0.53);
      for (const s of strands) {
        const angle = s.offset - s.twist * twist - time * s.speed;
        const dx = cos(angle),
          dz = sin(angle);
        const eddy =
          sin(h * 17 + s.phase + time * 0.68) +
          sin(h * 38 - angle * 2 + s.offset) * 0.45 +
          sin(h * 123 + s.phase) * 0.18;
        const r = spread * s.radius * (1 + eddy * 0.07 + strength * 0.031);
        const x = center + dx * r;
        const y = 0.834 - 0.647 * h - r * (dz * 0.295 + dx * 0.13) + 0.006 * eddy;
        const front = 0.59 + 0.41 * dz;
        const light = 0.52 + 0.25 * dx + 0.22 * sin(h * 12 + dx * 3 + dz + s.phase);
        const line = 0.5 + 0.5 * cos(h * 35 + angle + time * 1.22 + eddy * 0.39);
        const ridges = 0.22 + 0.78 * line * line * line;
        const opacity = s.strength * front * max(0.07, light) * weight * ridges;
        plot(x, y, opacity);
      }
    }
    // Foreshorten the rim of the opening as it tilts towards the viewer.
    for (let j = 0; j < 12; j++) {
      const s = strands[j];
      for (let k = 0; k < 510; k++) {
        const angle = (k / 510) * tau;
        const a = angle + s.phase - time * 0.4;
        const radius = 0.255 + 0.014 * j + 0.018 * sin(3 * a + time) + 0.017 * cos(2 * angle + s.phase);
        const x = 0.02 + cos(a) * radius + bend;
        const y =
          0.206 - radius * (0.285 * sin(a) + 0.16 * cos(a)) - 0.005 * j + 0.009 * sin(5 * a + s.phase - time);
        plot(x, y, (0.11 + 0.09 * sin(angle * 3 + s.phase)) * (1 + 0.54 * cos(a)) * (1 + 0.33 * sin(a)));
      }
    }
    // Dust rotates faster near the contact point and thins as it spreads.
    for (let i = 1; i <= 4600; i++) {
      const d = i / 4600;
      const r = 0.027 + d * d * 0.55;
      const a = i * 1.721 - time / (0.32 + r);
      const z = sin(a);
      const x = cos(a) * r - 0.02;
      const y =
        0.838 +
        r * z * 0.128 -
        0.08 * (1 - d) * sin(i * 5.2 + time * 0.3) ** 4 +
        0.014 * sin(a * 3 + i * 0.3);
      plot(x, y, (1 - d) * 0.144);
    }
  }

  function surface(plot, time, quiet) {
    for (let row = 0; row < 84; row++) {
      const t = row / 84;
      const depth = sin(t * Math.PI) ** 1.3;
      for (let k = -220; k < 160; k++) {
        const x = k / 175;
        const u = x * 4 + t * 1.8 + 0.18 * time;
        const swell =
          0.048 * sin(u * 1.1 + 3 * t) +
          0.022 * sin(u * 2.54 + t * 0.56 + 0.6) +
          0.017 * sin(x * 15 + t * 2 - time * 0.21);
        const detail = 0.009 * sin(13 * u + 0.006 * time + row * 0.1) + 0.012 * sin(u * 5 + t * 3);
        const y = quiet
          ? 0.36 + 0.35 * t + swell * 2.58
          : 0.825 + 0.19 * t + (swell + detail * 0.32) * min(2.15, Math.abs(x) * 3.8);
        plot(
          x,
          y,
          (quiet ? 0.21 : 0.068) * depth * (0.78 + 0.33 * sin(u + row * 0.18) + 0.31 * cos(1.35 * u)),
        );
      }
    }
  }

  const debris = Array.from({ length: 470 }, () => ({
    h: random(),
    phase: random() * tau,
    speed: random() * 0.48 + 0.53,
    distance: random() ** 2,
    bright: random() ** 3,
  }));

  function breeze(plot, time, bend) {
    for (const bit of debris) {
      const angle = bit.phase - time * bit.speed;
      const h = (bit.h + 0.035 * time) % 1;
      const r = 0.102 + 0.29 * h * h + 0.41 * bit.distance;
      const x = cos(angle) * r + bend * h;
      const y = 0.87 - h * 0.69 - r * (0.19 * sin(angle) + 0.17 * cos(angle));
      const flash = 0.6 + 0.4 * sin(angle * 3);
      plot(x, y, (0.13 + bit.bright) * sin(Math.PI * h) * flash);
    }
    // Outlying folds of the vortex pull loose particles into broad arcs.
    for (let i = 0; i < 18; i++) {
      const s = strands[i];
      const elevation = (i + 0.5) / 18;
      for (let j = 0; j < 240; j++) {
        const k = j / 240;
        const angle = s.offset + k * 4 - time * 0.85;
        const r = 0.07 + 0.31 * elevation ** 2 + 0.12 * (1 - k) + 0.06 * sin(angle * 2 + s.phase);
        const x = r * cos(angle) + bend * elevation;
        const y = 0.9 - 0.58 * elevation - k * 0.17 - r * (0.19 * sin(angle) + 0.17 * cos(angle));
        plot(x, y, 0.14 * sin(k * Math.PI) ** 1.4);
      }
    }
  }

  function scene(canvas, quiet) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const glow = document.createElement("canvas");
    const paint = glow.getContext("2d");
    const haze = document.createElement("canvas");
    const blur = haze.getContext("2d");
    const type = document.createElement("canvas");
    const pen = type.getContext("2d");
    if (!paint || !blur || !pen) return;
    // A fixed second alphabet breaks up runs of identical glyphs without
    // introducing a new random pattern on each frame.
    const ramp = " ...:,=+-~!x/1ozOS$&8@#";
    const accent = " ...:-,~=+*xo?C7X80#@%M";
    const steps = 64;
    let cols, rows, w, h, field, frame, cell, leading, origin, scale, light, dark, alpha;
    let raf = 0,
      last = 0,
      t = 0,
      gust = 0,
      power = 0,
      target = 0,
      lean = 0,
      visible = false;

    // Rasterise each glyph and brightness just once, including HiDPI displays.
    function palette() {
      dark = root.dataset.theme === "dark";
      type.width = steps * cell;
      type.height = leading * 2;
      pen.font = "500 " + cell * 1.65 + "px monospace";
      pen.textBaseline = "middle";
      pen.textAlign = "center";
      for (let i = 0; i < steps; i++) {
        const v = i / (steps - 1);
        const ink = dark ? [255, 193 + 78 * v, 123 + 149 * v] : [97 - 84 * v, 62 - 51 * v, 19 - 6 * v];
        pen.fillStyle = "rgba(" + ink.join(",") + "," + min(1, 0.17 + v * 1.08) + ")";
        pen.fillText(ramp[floor(v * (ramp.length - 1))], (i + 0.5) * cell, leading * 0.53);
        pen.fillText(accent[floor(v * (accent.length - 1))], (i + 0.5) * cell, leading * 1.53);
      }
    }
    function resize() {
      const width = canvas.clientWidth,
        height = canvas.clientHeight;
      if (!width || !height) return;
      const view = canvas.closest(".scene").clientWidth;
      const stacked = width === view;
      const dpr = min(2, devicePixelRatio, 1590 / width);
      cell = Math.round(max(view < 620 ? 4.5 : 6, view / 220) * dpr);
      leading = Math.round(cell * 1.48);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      cols = Math.ceil(canvas.width / cell);
      rows = Math.ceil(canvas.height / leading);
      glow.width = w = cols * 2;
      glow.height = h = rows * 2;
      haze.width = cols;
      haze.height = rows;
      field = new Float32Array(w * h);
      frame = paint.createImageData(w, h);
      light = frame.data;
      const aspectScale = (h * leading) / cell;
      scale = stacked ? min(w * 0.91, max(w * 0.68, aspectScale)) : min(aspectScale, w * 0.747);
      origin = w * (stacked ? 0.49 : 0.567);
      // Compensate for how many pixels each simulated strand covers.
      alpha = (scale * h) / 56000;
      palette();
      draw();
    }
    // Bilinear splats preserve small movements below the size of a character.
    function plot(x, y, value) {
      const px = origin + x * scale,
        py = (quiet ? y : 0.074 + 0.9 * y) * h;
      if (px < 1 || px > w - 2 || py < 1 || py > h - 2) return;
      const i = floor(px) + floor(py) * w;
      const a = px - floor(px),
        b = py - floor(py);
      field[i] += value * (1 - a) * (1 - b);
      field[i + 1] += value * a * (1 - b);
      field[i + w] += value * (1 - a) * b;
      field[i + w + 1] += value * a * b;
    }

    function draw() {
      if (!field) return;
      field.fill(0);
      if (!quiet) {
        vortex(plot, t, lean, power);
        breeze(plot, t, lean);
      }
      surface(plot, t, quiet);
      const exposure = (1 + 0.31 * power) * 1.83 * alpha;
      for (let i = 0; i < field.length; i++) {
        if (!field[i]) {
          light[i * 4 + 3] = 0;
          continue;
        }
        const intensity = 1 - exp(-field[i] * exposure);
        const k = i * 4;
        light[k] = dark ? 255 : 123;
        light[k + 1] = dark ? 161 + 85 * intensity : 73;
        light[k + 2] = dark ? 71 + 151 * intensity : 16;
        light[k + 3] = intensity * (dark ? 176 : 132);
      }
      paint.putImageData(frame, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      blur.clearRect(0, 0, cols, rows);
      blur.filter = "blur(2.5px)";
      blur.drawImage(glow, 0, 0, cols, rows);
      ctx.drawImage(haze, 0, 0, cols * cell, rows * leading);
      ctx.globalAlpha = 0.65;
      ctx.drawImage(glow, 0, 0, cols * cell, rows * leading);
      ctx.globalAlpha = 1;
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          const i = (y * w + x) * 2;
          const density = field[i] + field[i + 1] + field[i + w] + field[i + w + 1];
          if (!density) continue;
          const value = floor((1 - exp(-density * exposure * 0.49)) * (steps - 1));
          if (value < 6) continue;
          const alternate = (Math.imul(i, 0x27d4eb2d) >>> 24) % 3 === 0;
          ctx.drawImage(
            type,
            value * cell,
            alternate ? leading : 0,
            cell,
            leading,
            x * cell,
            y * leading,
            cell,
            leading,
          );
        }
    }

    function tick(now) {
      raf = requestAnimationFrame(tick);
      const dt = min(0.07, (now - last) / 1000);
      if (dt < (quiet ? 0.048 : 0.032)) return;
      last = now;
      gust *= exp(-2.35 * dt);
      power += (sessions.energy() + gust - power) * min(1, dt * 7);
      lean += (target - lean) * dt * 3;
      t += dt * (0.56 + 0.76 * power);
      draw();
    }
    function sync() {
      if (visible && canAnimate() && !document.hidden && !select("dialog[open]")) {
        if (!raf) {
          last = performance.now();
          raf = requestAnimationFrame(tick);
        }
      } else {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    }
    new ResizeObserver(resize).observe(canvas);
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    }).observe(canvas);
    const observer = new MutationObserver(() => {
      if (dark !== (root.dataset.theme === "dark") && field) {
        palette();
        draw();
      }
      sync();
    });
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme", "data-paused"] });
    for (const dialog of all("dialog"))
      observer.observe(dialog, { attributes: true, attributeFilter: ["open"] });
    reducedMotion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    if (quiet) return;
    const hero = canvas.closest(".hero");
    hero.addEventListener("pointermove", (e) => {
      if (!raf || e.pointerType !== "mouse") return;
      const rect = hero.getBoundingClientRect();
      target = ((e.clientX - rect.left) / rect.width - 0.5) * 0.074;
    });
    hero.addEventListener("pointerleave", () => {
      target = 0;
    });
    hero.addEventListener("pointerdown", (e) => {
      if (raf && !e.target.closest("a,button,.sampler")) gust = 2.4;
    });
  }
  scene(select("#wind"), false);
  scene(select("#wake"), true);
})();
