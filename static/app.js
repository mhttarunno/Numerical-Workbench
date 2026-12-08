/* ==========================================================================
   Numerical Workbench — shared UI behaviour
   Theme, navigation, scroll reveal and small helpers used by every page.
   Exposes window.NW for the module scripts.
   ========================================================================== */
(() => {
  "use strict";

  const root = document.documentElement;
  const THEME_KEY = "newton_theme";
  const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const singleColumnQuery = window.matchMedia("(max-width: 1023px)");

  // ------------------------------------------------------------------
  // Theme
  // ------------------------------------------------------------------
  function storedTheme() {
    try {
      const t = localStorage.getItem(THEME_KEY);
      return t === "light" || t === "dark" ? t : null;
    } catch (e) {
      return null;
    }
  }

  function currentTheme() {
    return root.getAttribute("data-theme") === "dark" ? "dark" : "light";
  }

  function syncThemeControls(theme) {
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
      btn.setAttribute("aria-label", theme === "dark" ? "Switch to light theme" : "Switch to dark theme");
    });
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "dark" ? "#070b12" : "#f7f7f4");
  }

  function setTheme(theme, persist) {
    root.setAttribute("data-theme", theme);
    if (persist) {
      try { localStorage.setItem(THEME_KEY, theme); } catch (e) { /* storage unavailable */ }
    }
    syncThemeControls(theme);
    document.dispatchEvent(new CustomEvent("nw:themechange", { detail: { theme } }));
  }

  setTheme(storedTheme() || (darkQuery.matches ? "dark" : "light"), false);

  document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      root.classList.add("theme-switching");
      setTheme(currentTheme() === "dark" ? "light" : "dark", true);
      window.setTimeout(() => root.classList.remove("theme-switching"), 350);
    });
  });

  // Follow the OS setting until the user makes an explicit choice.
  darkQuery.addEventListener("change", (e) => {
    if (!storedTheme()) setTheme(e.matches ? "dark" : "light", false);
  });

  // ------------------------------------------------------------------
  // Header: scrolled state + mobile menu
  // ------------------------------------------------------------------
  const header = document.getElementById("siteHeader");
  const menuBtn = document.getElementById("mobileMenuBtn");
  const mobileNav = document.getElementById("mobileNav");

  if (header) {
    let ticking = false;
    const update = () => {
      header.classList.toggle("is-scrolled", window.scrollY > 4);
      ticking = false;
    };
    window.addEventListener("scroll", () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    }, { passive: true });
    update();
  }

  function setMenu(open) {
    if (!menuBtn || !mobileNav) return;
    menuBtn.setAttribute("aria-expanded", String(open));
    menuBtn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    mobileNav.classList.toggle("is-open", open);
    root.classList.toggle("menu-open", open);
    if (open) {
      const first = mobileNav.querySelector("a");
      if (first) first.focus({ preventScroll: true });
    }
  }

  if (menuBtn && mobileNav) {
    menuBtn.addEventListener("click", () => setMenu(menuBtn.getAttribute("aria-expanded") !== "true"));
    mobileNav.addEventListener("click", (e) => {
      if (e.target.closest("a")) setMenu(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && mobileNav.classList.contains("is-open")) {
        setMenu(false);
        menuBtn.focus();
      }
    });
    document.addEventListener("click", (e) => {
      if (mobileNav.classList.contains("is-open") && !header.contains(e.target)) setMenu(false);
    });
    window.matchMedia("(min-width: 960px)").addEventListener("change", (e) => {
      if (e.matches) setMenu(false);
    });
  }

  // ------------------------------------------------------------------
  // Scroll-triggered reveal
  // ------------------------------------------------------------------
  const revealEls = document.querySelectorAll("[data-reveal]");
  if (revealEls.length) {
    if (motionQuery.matches || !("IntersectionObserver" in window)) {
      revealEls.forEach((el) => el.classList.add("is-visible"));
    } else {
      const io = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        });
      }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
      revealEls.forEach((el) => io.observe(el));
    }
  }

  // ------------------------------------------------------------------
  // Enter key in an input panel triggers its primary action
  // ------------------------------------------------------------------
  document.querySelectorAll("[data-submit]").forEach((panel) => {
    panel.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      const t = e.target;
      if (!(t instanceof HTMLInputElement)) return;
      const btn = document.querySelector(panel.dataset.submit);
      if (btn && !btn.disabled) {
        e.preventDefault();
        btn.click();
      }
    });
  });

  // ------------------------------------------------------------------
  // Helpers shared by the module scripts
  // ------------------------------------------------------------------
  function cssVar(name) {
    return getComputedStyle(root).getPropertyValue(name).trim();
  }

  const NW = {
    cssVar,
    prefersReducedMotion: () => motionQuery.matches,

    /** Theme-aware colours for Chart.js and KaTeX \textcolor. */
    palette() {
      return {
        grid: cssVar("--plot-grid"),
        axis: cssVar("--plot-axis"),
        text: cssVar("--text-3"),
        ink: cssVar("--text"),
        surface: cssVar("--surface"),
        accent: cssVar("--accent"),
        amber: cssVar("--amber"),
        indigo: cssVar("--indigo"),
        success: cssVar("--success"),
        danger: cssVar("--danger"),
        safeZone: cssVar("--zone-safe"),
        riskZone: cssVar("--zone-risk"),
      };
    },

    /** Common Chart.js options so every plot looks the same. */
    chartOptions(extra = {}) {
      const c = NW.palette();
      const font = { family: "Inter, system-ui, sans-serif", size: 12 };
      const base = {
        responsive: true,
        maintainAspectRatio: false,
        animation: motionQuery.matches ? false : { duration: 500, easing: "easeOutQuart" },
        interaction: { mode: "nearest", intersect: false },
        scales: {
          x: {
            type: "linear",
            position: "bottom",
            grid: { color: c.grid },
            border: { color: c.axis },
            ticks: { color: c.text, font },
          },
          y: {
            grid: { color: c.grid },
            border: { color: c.axis },
            ticks: { color: c.text, font },
          },
        },
        plugins: {
          legend: {
            position: "bottom",
            labels: { color: c.text, font, usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 16 },
          },
          tooltip: {
            backgroundColor: c.surface,
            titleColor: c.ink,
            bodyColor: c.ink,
            borderColor: c.axis,
            borderWidth: 1,
            padding: 10,
            cornerRadius: 8,
            titleFont: { family: "Inter, system-ui, sans-serif", weight: "600" },
            bodyFont: { family: "'IBM Plex Mono', ui-monospace, monospace" },
            callbacks: {
              label: (ctx) => ` (${ctx.parsed.x.toFixed(4)}, ${ctx.parsed.y.toFixed(4)})`,
            },
          },
        },
      };
      if (extra.y) Object.assign(base.scales.y, extra.y);
      return base;
    },

    showError(el, msg) {
      if (!el) return;
      el.textContent = msg;
      el.hidden = false;
    },

    hideError(el) {
      if (el) el.hidden = true;
    },

    setBusy(btn, busy) {
      if (!btn) return;
      btn.disabled = busy;
      btn.classList.toggle("is-busy", busy);
      btn.setAttribute("aria-busy", String(busy));
    },

    /**
     * Switch a results panel between its empty / loading / results states.
     * Pass any of the three elements; missing ones are ignored.
     */
    setState(state, { empty, loading, results }) {
      if (empty) empty.hidden = state !== "empty";
      if (loading) loading.hidden = state !== "loading";
      if (results) {
        results.hidden = state !== "results";
        if (state === "results") {
          results.classList.remove("is-entering");
          void results.offsetWidth; // restart the entrance animation
          results.classList.add("is-entering");
        }
      }
    },

    /** On single-column layouts, bring freshly rendered results into view. */
    revealResults(el) {
      if (!el || !singleColumnQuery.matches) return;
      const top = el.getBoundingClientRect().top;
      if (top > window.innerHeight * 0.6 || top < 0) {
        el.scrollIntoView({ behavior: motionQuery.matches ? "auto" : "smooth", block: "start" });
      }
    },

    /** Parse "x, y" / tab / space separated two-column text into pairs. */
    parsePairs(text) {
      const pairs = [];
      let tabular = false;
      text.split(/\r?\n/).forEach((line) => {
        if (!line.trim()) return;
        const sep = line.includes("\t") ? "\t" : line.includes(",") ? "," : " ";
        const parts = line.split(sep).map((s) => s.trim()).filter(Boolean);
        if (parts.length >= 2) {
          tabular = true;
          const x = parseFloat(parts[0]);
          const y = parseFloat(parts[1]);
          if (!isNaN(x) && !isNaN(y)) pairs.push([x, y]);
        }
      });
      return tabular ? pairs : [];
    },
  };

  window.NW = NW;
})();
