/* ==========================================================================
   Homepage — live numerical demonstrations in the hero.
   Every value shown is computed here, frame by frame: Newton–Raphson on
   f(x) = x³ − x − 2, Lagrange interpolation through five nodes, and a
   least-squares line settling onto noisy data.
   ========================================================================== */
(() => {
  "use strict";

  const canvas = document.getElementById("heroCanvas");
  if (!canvas) return;

  const ctx = canvas.getContext("2d");
  const tabs = Array.from(document.querySelectorAll("[data-demo]"));
  const panel = document.getElementById("vizPanel");
  const playBtn = document.getElementById("vizPlay");
  const out = {
    method: document.getElementById("vizMethod"),
    formula: document.getElementById("vizFormula"),
    value: document.getElementById("vizValue"),
    status: document.getElementById("vizStatus"),
    hint: document.getElementById("vizHint"),
  };

  const reduced = () => (window.NW ? NW.prefersReducedMotion() : false);

  // ------------------------------------------------------------------
  // Canvas + coordinate system
  // ------------------------------------------------------------------
  let W = 0;
  let H = 0;
  let colors = {};
  let view = { x0: -1, x1: 1, y0: -1, y1: 1 };
  const pad = { l: 34, r: 14, t: 14, b: 26 };

  function readColors() {
    const s = getComputedStyle(document.documentElement);
    const v = (n) => s.getPropertyValue(n).trim();
    colors = {
      grid: v("--plot-grid"), axis: v("--plot-axis"), label: v("--text-3"), ink: v("--text"),
      accent: v("--accent"), amber: v("--amber"), indigo: v("--indigo"), success: v("--success"),
      surface: v("--surface"), accentSoft: v("--accent-soft"),
    };
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width;
    H = r.height;
    canvas.width = Math.max(1, Math.round(W * dpr));
    canvas.height = Math.max(1, Math.round(H * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  const sx = (x) => pad.l + ((x - view.x0) / (view.x1 - view.x0)) * (W - pad.l - pad.r);
  const sy = (y) => H - pad.b - ((y - view.y0) / (view.y1 - view.y0)) * (H - pad.t - pad.b);
  const toWorldX = (px) => view.x0 + ((px - pad.l) / (W - pad.l - pad.r)) * (view.x1 - view.x0);

  const clamp01 = (t) => Math.max(0, Math.min(1, t));
  const easeOut = (t) => 1 - Math.pow(1 - clamp01(t), 3);
  const easeInOut = (t) => {
    t = clamp01(t);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  };
  const seg = (t, start, dur) => clamp01((t - start) / dur);

  function niceStep(range, target) {
    const raw = range / target;
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const m = raw / p;
    return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
  }

  const fmtTick = (v) => (Math.abs(v) < 1e-9 ? "0" : Number(v.toFixed(2)).toString());

  function drawGrid() {
    ctx.clearRect(0, 0, W, H);
    ctx.font = "500 10.5px 'IBM Plex Mono', ui-monospace, monospace";
    ctx.lineWidth = 1;

    const xs = niceStep(view.x1 - view.x0, Math.max(4, W / 90));
    const ys = niceStep(view.y1 - view.y0, Math.max(3, H / 70));

    ctx.strokeStyle = colors.grid;
    ctx.fillStyle = colors.label;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let x = Math.ceil(view.x0 / xs) * xs; x <= view.x1 + 1e-9; x += xs) {
      const px = Math.round(sx(x)) + 0.5;
      ctx.beginPath(); ctx.moveTo(px, pad.t); ctx.lineTo(px, H - pad.b); ctx.stroke();
      ctx.fillText(fmtTick(x), px, H - pad.b + 7);
    }
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let y = Math.ceil(view.y0 / ys) * ys; y <= view.y1 + 1e-9; y += ys) {
      const py = Math.round(sy(y)) + 0.5;
      ctx.beginPath(); ctx.moveTo(pad.l, py); ctx.lineTo(W - pad.r, py); ctx.stroke();
      ctx.fillText(fmtTick(y), pad.l - 7, py);
    }

    ctx.strokeStyle = colors.axis;
    ctx.lineWidth = 1.25;
    if (view.y0 < 0 && view.y1 > 0) {
      const py = Math.round(sy(0)) + 0.5;
      ctx.beginPath(); ctx.moveTo(pad.l, py); ctx.lineTo(W - pad.r, py); ctx.stroke();
    }
    if (view.x0 < 0 && view.x1 > 0) {
      const px = Math.round(sx(0)) + 0.5;
      ctx.beginPath(); ctx.moveTo(px, pad.t); ctx.lineTo(px, H - pad.b); ctx.stroke();
    }
  }

  function clipPlot() {
    ctx.save();
    ctx.beginPath();
    ctx.rect(pad.l, pad.t, W - pad.l - pad.r, H - pad.t - pad.b);
    ctx.clip();
  }

  function plotFn(f, color, width, progress = 1) {
    const xEnd = view.x0 + (view.x1 - view.x0) * clamp01(progress);
    const step = (view.x1 - view.x0) / Math.max(120, W / 2);
    ctx.beginPath();
    let started = false;
    for (let x = view.x0; x <= xEnd + 1e-9; x += step) {
      const y = f(x);
      if (!isFinite(y)) { started = false; continue; }
      const py = Math.max(-H, Math.min(2 * H, sy(y)));
      if (!started) { ctx.moveTo(sx(x), py); started = true; } else ctx.lineTo(sx(x), py);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();
  }

  function line(x1, y1, x2, y2, color, width = 1.5, dash = null) {
    ctx.beginPath();
    ctx.setLineDash(dash || []);
    ctx.moveTo(sx(x1), sy(y1));
    ctx.lineTo(sx(x2), sy(y2));
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function dot(x, y, r, color, scale = 1) {
    if (scale <= 0) return;
    ctx.beginPath();
    ctx.arc(sx(x), sy(y), r * scale, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = colors.surface;
    ctx.stroke();
  }

  function halo(x, y, r, color, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(sx(x), sy(y), r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  function tag(text, x, y, color, dy = 16) {
    ctx.font = "600 11px 'IBM Plex Mono', ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, sx(x), sy(y) + dy);
  }

  const SUB = "₀₁₂₃₄₅₆₇₈₉";
  const sub = (n) => String(n).split("").map((d) => SUB[+d]).join("");
  const num = (v, d = 6) => (Number.isFinite(v) ? Number(v.toFixed(d)).toString().replace("-", "−") : "—");

  function setReadout(method, formula, value, status) {
    if (out.method.textContent !== method) out.method.textContent = method;
    if (out.formula.textContent !== formula) out.formula.textContent = formula;
    if (out.value.textContent !== value) out.value.textContent = value;
    if (out.status.textContent !== status) out.status.textContent = status;
  }

  // ------------------------------------------------------------------
  // Demo 1 — Newton–Raphson
  // ------------------------------------------------------------------
  const newton = (() => {
    const f = (x) => x * x * x - x - 2;
    const df = (x) => 3 * x * x - 1;
    const INTRO = 900;
    const STEP = 950;
    const HOLD = 2400;
    let xs = [];
    let diverged = false;
    let x0 = 2.4;

    function solve(start) {
      x0 = start;
      xs = [start];
      diverged = false;
      let x = start;
      for (let k = 0; k < 10; k++) {
        const d = df(x);
        if (Math.abs(d) < 1e-9) { diverged = true; break; }
        const nx = x - f(x) / d;
        xs.push(nx);
        if (Math.abs(nx) > 60) { diverged = true; break; }
        if (Math.abs(nx - x) < 1e-7) break;
        x = nx;
      }
    }

    return {
      name: "newton",
      view: { x0: -1.6, x1: 2.8, y0: -5, y1: 12 },
      interactive: true,
      setup(start) { solve(start === undefined ? 2.4 : start); },
      get duration() { return INTRO + (xs.length - 1) * STEP + HOLD; },
      draw(t) {
        drawGrid();
        clipPlot();
        plotFn(f, colors.accent, 2.5, easeOut(t / INTRO));

        const steps = xs.length - 1;
        const active = Math.min(steps, Math.max(0, Math.floor((t - INTRO) / STEP)));
        const local = (t - INTRO - active * STEP) / STEP;

        for (let i = 0; i <= active && i < steps; i++) {
          const xi = xs[i];
          const xn = xs[i + 1];
          const p = i < active ? 1 : clamp01(local);
          const up = easeOut(p / 0.35);
          const across = easeOut((p - 0.35) / 0.45);
          const fade = i < active - 1 ? 0.35 : 1;

          ctx.globalAlpha = fade;
          if (up > 0) line(xi, 0, xi, f(xi) * up, colors.label, 1.25, [3, 4]);
          if (across > 0) {
            const xe = xi + (xn - xi) * across;
            line(xi, f(xi), xe, f(xi) + df(xi) * (xe - xi), colors.amber, 1.75);
          }
          if (up >= 1) dot(xi, f(xi), 4, colors.amber);
          ctx.globalAlpha = 1;
          if (i < 3 && up > 0) tag(`x${sub(i)}`, xi, 0, colors.label);
        }

        const done = t >= INTRO + steps * STEP;
        const last = xs[Math.min(active + (local > 0.8 ? 1 : 0), xs.length - 1)];
        if (done && !diverged) {
          const pulse = 0.18 + 0.12 * Math.sin(t / 260);
          halo(last, 0, 13, colors.success, pulse);
          dot(last, 0, 5, colors.success);
          tag("x*", last, 0, colors.success, -16);
        } else if (steps > 0) {
          dot(xs[Math.min(active + 1, steps)], 0, 3.5, colors.ink, clamp01((local - 0.8) / 0.2));
        }
        ctx.restore();

        const formula = "xₙ₊₁ = xₙ − f(xₙ) / f′(xₙ)";
        if (done) {
          setReadout("Newton–Raphson", formula,
            diverged ? "diverged" : `x* ≈ ${num(last, 6)}`,
            diverged ? `x₀ = ${num(x0, 3)} · try another start` : `converged in ${steps} iterations · x₀ = ${num(x0, 3)}`);
        } else {
          const k = Math.min(active + 1, steps);
          const delta = Math.abs(xs[k] - xs[k - 1]);
          setReadout("Newton–Raphson", formula, `x${sub(k)} = ${num(xs[k], 5)}`,
            t < INTRO ? "f(x) = x³ − x − 2" : `iteration ${k} · |Δx| = ${delta.toExponential(1).replace("-", "−")}`);
        }
      },
    };
  })();

  // ------------------------------------------------------------------
  // Demo 2 — Lagrange interpolation
  // ------------------------------------------------------------------
  const lagrange = (() => {
    const BASE = [1.1, 2.9, 2.0, 3.9, 3.2];
    const XS = [0, 1, 2, 3, 4];
    let ys = BASE.slice();
    const POP = 230;
    const CURVE = 1500;
    const SWEEP = 2800;
    const HOLD = 1400;

    const P = (x) => {
      let s = 0;
      for (let i = 0; i < XS.length; i++) {
        let term = ys[i];
        for (let j = 0; j < XS.length; j++) if (i !== j) term *= (x - XS[j]) / (XS[i] - XS[j]);
        s += term;
      }
      return s;
    };

    return {
      name: "lagrange",
      view: { x0: -0.5, x1: 4.5, y0: -0.5, y1: 5.5 },
      setup() { ys = BASE.map((y) => y + (Math.random() - 0.5) * 0.8); },
      get duration() { return XS.length * POP + CURVE + SWEEP + HOLD; },
      draw(t) {
        drawGrid();
        clipPlot();
        const tPoints = XS.length * POP;
        const curveP = easeInOut(seg(t, tPoints, CURVE));
        if (curveP > 0) plotFn(P, colors.accent, 2.5, curveP);

        const sweepP = easeInOut(seg(t, tPoints + CURVE, SWEEP));
        const probeX = 0.25 + sweepP * 3.5;
        if (t > tPoints + CURVE) {
          const py = P(probeX);
          line(probeX, 0, probeX, py, colors.label, 1.25, [3, 4]);
          halo(probeX, py, 11, colors.indigo, 0.18);
          dot(probeX, py, 5, colors.indigo);
        }
        XS.forEach((x, i) => {
          const s = easeOut(seg(t, i * POP, POP * 1.6));
          dot(x, ys[i], 5, colors.amber, s);
        });
        ctx.restore();

        const formula = "P(x) = Σ yᵢ · Lᵢ(x)";
        if (t <= tPoints + CURVE) {
          setReadout("Lagrange interpolation", formula, "P₄(x)", `degree 4 · ${XS.length} nodes`);
        } else {
          setReadout("Lagrange interpolation", formula, `P(${num(probeX, 2)}) = ${num(P(probeX), 4)}`, `degree 4 · ${XS.length} nodes`);
        }
      },
    };
  })();

  // ------------------------------------------------------------------
  // Demo 3 — least-squares line
  // ------------------------------------------------------------------
  const lsq = (() => {
    const N = 16;
    let pts = [];
    let fit = { a: 0, b: 0 };
    let meanY = 0;
    const POP = 900;
    const SETTLE = 2800;
    const HOLD = 2200;

    const gauss = () => {
      let u = 0;
      let v = 0;
      while (u === 0) u = Math.random();
      while (v === 0) v = Math.random();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };

    function r2(a, b) {
      let ssr = 0;
      let sst = 0;
      pts.forEach(([x, y]) => {
        ssr += (y - (a * x + b)) ** 2;
        sst += (y - meanY) ** 2;
      });
      return 1 - ssr / sst;
    }

    return {
      name: "lsq",
      view: { x0: 0, x1: 10, y0: 0, y1: 9 },
      setup() {
        const slope = 0.5 + Math.random() * 0.25;
        const icpt = 1 + Math.random() * 0.8;
        pts = Array.from({ length: N }, (_, i) => {
          const x = 0.5 + (i * 9) / (N - 1) + (Math.random() - 0.5) * 0.35;
          return [x, slope * x + icpt + gauss() * 0.55];
        });
        let sx_ = 0; let sy_ = 0; let sxx = 0; let sxy = 0;
        pts.forEach(([x, y]) => { sx_ += x; sy_ += y; sxx += x * x; sxy += x * y; });
        const a = (N * sxy - sx_ * sy_) / (N * sxx - sx_ * sx_);
        fit = { a, b: (sy_ - a * sx_) / N };
        meanY = sy_ / N;
      },
      get duration() { return POP + SETTLE + HOLD; },
      draw(t) {
        drawGrid();
        clipPlot();
        const k = easeInOut(seg(t, POP, SETTLE));
        const a = fit.a * k;
        const b = meanY + (fit.b - meanY) * k;

        if (t > POP * 0.6) {
          ctx.globalAlpha = 0.55;
          pts.forEach(([x, y]) => line(x, y, x, a * x + b, colors.amber, 1.25));
          ctx.globalAlpha = 1;
          line(view.x0, a * view.x0 + b, view.x1, a * view.x1 + b, colors.accent, 2.5);
        }
        pts.forEach(([x, y], i) => {
          const s = easeOut(seg(t, (i / N) * POP * 0.8, 260));
          dot(x, y, 4, colors.ink, s);
        });
        ctx.restore();

        const fitted = k >= 1;
        setReadout(
          "Least squares · linear",
          "minimise Σ (yᵢ − (a·xᵢ + b))²",
          `y = ${num(a, 3)}x + ${num(b, 3)}`,
          `R² = ${num(Math.max(0, r2(a, b)), 4)}${fitted ? " · optimal" : ""}`
        );
      },
    };
  })();

  const DEMOS = { newton, lagrange, lsq };
  const ORDER = ["newton", "lagrange", "lsq"];

  // ------------------------------------------------------------------
  // Playback
  // ------------------------------------------------------------------
  let current = newton;
  let t0 = 0;
  let elapsed = 0;
  let playing = !reduced();
  let visible = true;
  let rafId = 0;

  function frame(now) {
    rafId = 0;
    elapsed = now - t0;
    current.draw(elapsed);
    if (elapsed > current.duration) {
      next();
      return;
    }
    schedule();
  }

  function schedule() {
    if (!rafId && playing && visible && !document.hidden) rafId = requestAnimationFrame(frame);
  }

  function stop() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  function select(name, opts = {}) {
    stop();
    current = DEMOS[name];
    view = current.view;
    current.setup(opts.x0);
    tabs.forEach((tab) => {
      const on = tab.dataset.demo === name;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      if (on) panel.setAttribute("aria-labelledby", tab.id);
    });
    canvas.classList.toggle("is-interactive", !!current.interactive);
    out.hint.hidden = !current.interactive;
    t0 = performance.now();
    elapsed = 0;
    if (playing) schedule();
    else current.draw(current.duration); // static, fully-drawn frame
  }

  function next() {
    const i = ORDER.indexOf(current.name);
    select(ORDER[(i + 1) % ORDER.length]);
  }

  function setPlaying(on) {
    playing = on;
    playBtn.setAttribute("aria-pressed", String(!on));
    playBtn.setAttribute("aria-label", on ? "Pause animation" : "Play animation");
    playBtn.classList.toggle("is-paused", !on);
    if (on) {
      t0 = performance.now() - Math.min(elapsed, current.duration);
      schedule();
    } else {
      stop();
      current.draw(Math.max(elapsed, 1));
    }
  }

  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => select(tab.dataset.demo));
    tab.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      const j = (i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
      tabs[j].focus();
      select(tabs[j].dataset.demo);
    });
  });

  playBtn.addEventListener("click", () => setPlaying(!playing));

  // Click the plot to restart Newton–Raphson from a new x₀.
  canvas.addEventListener("click", (e) => {
    if (!current.interactive) return;
    const r = canvas.getBoundingClientRect();
    const x = toWorldX(e.clientX - r.left);
    if (x < view.x0 || x > view.x1) return;
    select("newton", { x0: Number(x.toFixed(3)) });
    if (!playing) current.draw(current.duration);
  });

  // ------------------------------------------------------------------
  // Lifecycle: only animate while visible
  // ------------------------------------------------------------------
  if ("IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
      visible = entries[0].isIntersecting;
      if (visible) {
        t0 = performance.now() - elapsed;
        schedule();
      } else {
        stop();
      }
    }, { threshold: 0.05 }).observe(canvas);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else {
      t0 = performance.now() - elapsed;
      schedule();
    }
  });

  const redraw = () => current.draw(playing ? elapsed : current.duration);

  let resizeTimer = 0;
  new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { resize(); redraw(); }, 60);
  }).observe(canvas);

  document.addEventListener("nw:themechange", () => { readColors(); redraw(); });

  readColors();
  resize();
  select("newton");
  if (!playing) setPlaying(false);

  // ------------------------------------------------------------------
  // Module cards: pointer-following spotlight
  // ------------------------------------------------------------------
  if (window.matchMedia("(hover: hover)").matches) {
    document.querySelectorAll(".module-card").forEach((card) => {
      card.addEventListener("pointermove", (e) => {
        const r = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${e.clientX - r.left}px`);
        card.style.setProperty("--my", `${e.clientY - r.top}px`);
      });
    });
  }

  // ------------------------------------------------------------------
  // Hero stats count-up
  // ------------------------------------------------------------------
  const counters = document.querySelectorAll("[data-count]");
  if (counters.length && !reduced() && "IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        io.unobserve(entry.target);
        const el = entry.target;
        const target = Number(el.dataset.count);
        const start = performance.now();
        const tick = (now) => {
          const p = easeOut((now - start) / 1100);
          el.textContent = Math.round(target * p);
          if (p < 1) requestAnimationFrame(tick);
        };
        el.textContent = "0";
        requestAnimationFrame(tick);
      });
    }, { threshold: 0.6 });
    counters.forEach((el) => io.observe(el));
  }
})();
