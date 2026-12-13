/* ==========================================================================
   Numerical integration and differential equations
   Both pages share one layout, so one script drives them; everything that
   differs lives in the two entries of SOLVERS.
   ========================================================================== */
document.addEventListener("DOMContentLoaded", () => {
  const workspace = document.querySelector("[data-solver]");
  if (!workspace) return;

  const $ = (id) => document.getElementById(id);
  const methodSelect = $("methodSelect");
  const calculateBtn = $("calculateBtn");
  const errorMsg = $("errorMsg");
  const states = { empty: $("emptyState"), loading: $("loadingState"), results: $("resultsContent") };

  // ------------------------------------------------------------------
  // Formatting
  // ------------------------------------------------------------------
  function fmt(v) {
    if (v === null || v === undefined) return "–";
    if (Number.isInteger(v) && Math.abs(v) < 1e7) return String(v);
    const size = Math.abs(v);
    return size >= 1e-4 && size < 1e7 ? String(Number(v.toFixed(7))) : v.toExponential(4);
  }
  // Below ~1e-14 a difference is floating-point noise, not method error.
  const fmtError = (v) => (v === null || v === undefined ? "–" : v < 1e-14 ? "0" : v.toExponential(3));

  function tex(el, latex, displayMode = false) {
    try { katex.render(latex, el, { throwOnError: false, displayMode }); } catch (e) { el.textContent = latex; }
    return el;
  }

  function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  // ------------------------------------------------------------------
  // What differs between the two modules
  // ------------------------------------------------------------------
  const line = (label, data, color, extra = {}) => ({
    label, data, type: "line", borderColor: color, backgroundColor: color,
    borderWidth: 2.5, pointRadius: 0, pointHitRadius: 6, tension: 0, ...extra,
  });
  const dots = (label, data, c) => ({
    label, data, backgroundColor: c.amber, borderColor: c.surface, borderWidth: 2,
    pointRadius: 5, pointHoverRadius: 7, showLine: false,
  });

  const SOLVERS = {
    integration: {
      url: "/api/integration",
      fields: ["function", "a", "b", "n", "levels"],
      examples: [
        { method: "trapezoidal", function: "1/(1+x^2)", a: "0", b: "6", n: "6", levels: "5" },
        { method: "simpson_13", function: "e^(-x^2)", a: "0", b: "1", n: "4", levels: "4" },
        { method: "romberg", function: "sin(x)", a: "0", b: "pi", n: "6", levels: "5" },
        { method: "simpson_38", function: "sqrt(1+x^3)", a: "0", b: "3", n: "6", levels: "5" },
      ],
      onMethod(method) {
        $("nField").hidden = method === "romberg";
        $("levelsField").hidden = method !== "romberg";
        $("nHint").textContent = {
          simpson_13: "Must be even, up to 1000.",
          simpson_38: "Must be divisible by 3, up to 999.",
        }[method] || "Any whole number from 1 to 1000.";
      },
      summary: (d) => [["Method", d.method_name], ["Subintervals", d.n], ["Width h", fmt(d.h)]],
      answer: (d) => `${d.integral_latex} \\approx`,
      note: (d) => d.exact === null
        ? "No reliable reference value could be found, so the error is not shown. Check that f(x) has no break or asymptote between a and b."
        : `Reference value: ${fmt(d.exact)}. Absolute error: ${fmtError(d.error)}.`,
      chartTitle: "Area under the curve",
      yAxis: { beginAtZero: true }, // the shaded area is only honest from y = 0
      tableHeading: (d) => (d.method === "romberg" ? "Romberg table" : "Table of values"),
      datasets(d, c) {
        const sets = [
          line("f(x)", d.curve, c.accent),
          line("Area used by the method", d.outline, c.amber, {
            borderWidth: 1.5, borderDash: [5, 4], fill: "origin", backgroundColor: `${c.amber}26`,
          }),
        ];
        if (d.nodes.length <= 60) sets.unshift(dots("Nodes", d.nodes, c));
        return sets;
      },
    },

    ode: {
      url: "/api/ode",
      fields: ["function", "x0", "y0", "x_end", "h", "exact"],
      examples: [
        { method: "euler", function: "x + y", x0: "0", y0: "1", x_end: "1", h: "0.1", exact: "2e^x - x - 1" },
        { method: "rk4", function: "x + y", x0: "0", y0: "1", x_end: "1", h: "0.2", exact: "2e^x - x - 1" },
        { method: "heun", function: "-2xy", x0: "0", y0: "1", x_end: "2", h: "0.2", exact: "e^(-x^2)" },
        { method: "rk4", function: "y - x^2 + 1", x0: "0", y0: "0.5", x_end: "2", h: "0.2", exact: "(x+1)^2 - 0.5e^x" },
      ],
      summary: (d) => [["Method", d.method_name], ["Steps", d.n], ["Step size h", fmt(d.h)]],
      answer: (d) => `y(${fmt(d.x_end)}) \\approx`,
      note: (d) => d.exact === null
        ? "Enter the exact solution to see the error at each step."
        : `Exact value: ${fmt(d.exact)}. Absolute error: ${fmtError(d.error)}.`,
      chartTitle: "Solution curve",
      tableHeading: () => "Iteration table",
      datasets(d, c) {
        const sets = [line("Numerical solution", d.points, c.amber, { borderWidth: 2, borderDash: [5, 4] })];
        if (d.points.length <= 60) sets.unshift(dots("Computed points", d.points, c));
        if (d.curve) sets.push(line("Exact solution", d.curve, c.accent));
        return sets;
      },
    },
  };
  const solver = SOLVERS[workspace.dataset.solver];

  // ------------------------------------------------------------------
  // Inputs
  // ------------------------------------------------------------------
  function updateMethod() {
    if (solver.onMethod) solver.onMethod(methodSelect.value);
    NW.hideError(errorMsg);
  }
  methodSelect.addEventListener("change", updateMethod);

  let exampleIndex = 0;
  $("loadExample").addEventListener("click", () => {
    const example = solver.examples[exampleIndex++ % solver.examples.length];
    methodSelect.value = example.method;
    solver.fields.forEach((name) => { $(name).value = example[name]; });
    updateMethod();
  });

  // ------------------------------------------------------------------
  // Rendering
  // ------------------------------------------------------------------
  let chart = null;
  let lastData = null;

  function renderSummary(data) {
    $("summary").replaceChildren(...solver.summary(data).map(([label, value]) => {
      const item = make("div", "summary-item");
      item.append(make("span", "summary-label", label), make("span", "summary-value", value));
      return item;
    }));
  }

  function renderAnswer(data) {
    $("finalAnswer").replaceChildren(
      tex(make("span"), solver.answer(data)),
      make("span", "answer-value", fmt(data.value))
    );
    $("accuracyNote").textContent = solver.note(data);
  }

  function renderSteps(steps) {
    $("stepsWrap").replaceChildren(...steps.map((step, i) => {
      const el = make("div", "lin-step");
      const desc = make("div", "lin-step-desc");
      desc.append(make("span", "deriv-label", `Step ${i + 1}`), ` ${step.text}`);
      el.append(desc);
      if (step.math.length) {
        const card = make("div", "math-card");
        step.math.forEach((latex) => card.append(tex(make("div"), latex, true)));
        el.append(card);
      }
      return el;
    }));
  }

  function renderTable(data) {
    const { headers, rows } = data.table;
    $("tableHeading").textContent = solver.tableHeading(data);
    $("tableHead").replaceChildren(...headers.map((h) => {
      const th = make("th");
      th.scope = "col";
      return tex(th, h);
    }));
    const errorColumn = headers.findIndex((h) => h.includes("error"));
    $("tableBody").replaceChildren(...rows.map((row) => {
      const tr = make("tr");
      row.forEach((v, i) => {
        tr.append(make("td", i === 0 ? "cell-index" : "", v === null ? "" : i === errorColumn ? fmtError(v) : fmt(v)));
      });
      return tr;
    }));
  }

  function renderComparison(data) {
    $("comparisonBody").replaceChildren(...data.comparison.map((entry) => {
      const tr = make("tr", entry.method === data.method ? "is-final" : "");
      const name = entry.value !== null && entry.note ? `${entry.name} (${entry.note})` : entry.name;
      tr.append(
        make("td", "", name),
        make("td", "", entry.value === null ? entry.note : fmt(entry.value)),
        make("td", "", fmtError(entry.error))
      );
      return tr;
    }));
  }

  function renderChart(data) {
    $("chartTitle").textContent = solver.chartTitle;
    if (typeof Chart === "undefined") return;
    if (chart) chart.destroy();
    chart = new Chart($("solverChart").getContext("2d"), {
      type: "scatter",
      data: { datasets: solver.datasets(data, NW.palette()) },
      options: NW.chartOptions({ y: solver.yAxis }),
    });
  }

  // ------------------------------------------------------------------
  // Calculate
  // ------------------------------------------------------------------
  calculateBtn.addEventListener("click", async () => {
    NW.hideError(errorMsg);
    if (!methodSelect.value) {
      NW.showError(errorMsg, "Please choose a method first.");
      methodSelect.focus();
      return;
    }

    const payload = { method: methodSelect.value };
    solver.fields.forEach((name) => { payload[name] = $(name).value.trim(); });

    NW.setBusy(calculateBtn, true);
    NW.setState("loading", states);
    try {
      const response = await fetch(solver.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) {
        NW.showError(errorMsg, data.error || "Something went wrong.");
        NW.setState("empty", states);
        return;
      }
      lastData = data;
      NW.setState("results", states);
      renderSummary(data);
      renderAnswer(data);
      renderSteps(data.steps);
      renderTable(data);
      renderComparison(data);
      renderChart(data);
      NW.revealResults(states.results);
    } catch (err) {
      NW.showError(errorMsg, "Could not reach the server. Check your connection and try again.");
      NW.setState("empty", states);
    } finally {
      NW.setBusy(calculateBtn, false);
    }
  });

  document.addEventListener("nw:themechange", () => {
    if (lastData && !states.results.hidden) renderChart(lastData);
  });
});
