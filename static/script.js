/* ==========================================================================
   Interpolation calculator
   ========================================================================== */
const SUPERSCRIPTS = { 0: "", 1: "", 2: "²", 3: "³", 4: "⁴", 5: "⁵",
  6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };

const METHOD_LABELS = {
  forward: "Newton Forward",
  backward: "Newton Backward",
  lagrange: "Lagrange",
  divided_difference: "Divided Difference",
};

let selectedMethod = "auto";
let lastData = null;
let interpolationChart = null;

const pointsBody = document.getElementById("pointsBody");
const errorMsg = document.getElementById("errorMsg");
const calcBtn = document.getElementById("calcBtn");
const targetXInput = document.getElementById("targetX");
const states = {
  empty: document.getElementById("emptyState"),
  loading: document.getElementById("loadingState"),
  results: document.getElementById("resultsContent"),
};

// ------------------------------------------------------------------
// Row management
// ------------------------------------------------------------------
function renumberRows() {
  Array.from(pointsBody.children).forEach((tr, i) => {
    tr.querySelector(".x-input").setAttribute("aria-label", `x value, point ${i + 1}`);
    tr.querySelector(".y-input").setAttribute("aria-label", `y value, point ${i + 1}`);
    tr.querySelector(".remove-row").setAttribute("aria-label", `Remove point ${i + 1}`);
  });
}

function addRow(x = "", y = "") {
  const tr = document.createElement("tr");
  tr.innerHTML = `
    <td><input type="text" class="input input-mono x-input" inputmode="decimal" autocomplete="off"></td>
    <td><input type="text" class="input input-mono y-input" inputmode="decimal" autocomplete="off"></td>
    <td><button type="button" class="remove-row" title="Remove point">&times;</button></td>
  `;
  tr.querySelector(".x-input").value = x;
  tr.querySelector(".y-input").value = y;
  tr.querySelector(".remove-row").addEventListener("click", () => {
    if (pointsBody.children.length > 2) {
      tr.remove();
      renumberRows();
    }
  });
  pointsBody.appendChild(tr);
  renumberRows();
  return tr;
}

function resetRows() {
  pointsBody.innerHTML = "";
  for (let i = 0; i < 4; i++) addRow();
}

document.getElementById("addRow").addEventListener("click", () => {
  addRow().querySelector(".x-input").focus();
});

document.getElementById("loadExample").addEventListener("click", () => {
  pointsBody.innerHTML = "";

  const scenario = Math.floor(Math.random() * 3); // 0 = Forward, 1 = Backward, 2 = Divided
  const isEqual = scenario !== 2;
  const startX = Math.floor(Math.random() * 10) - 5;
  const numPoints = Math.floor(Math.random() * 3) + 4;
  const step = Math.floor(Math.random() * 3) + 1;

  const example = [];
  let currentX = startX;
  for (let i = 0; i < numPoints; i++) {
    example.push([currentX, Math.floor(Math.random() * 200) - 100]);
    currentX += isEqual ? step : Math.floor(Math.random() * 4) + 1;
  }
  example.forEach(([x, y]) => addRow(x, y));

  const minX = example[0][0];
  const maxX = example[example.length - 1][0];
  let target;
  if (scenario === 0) target = minX + Math.random() * ((maxX - minX) * 0.3);       // near the start
  else if (scenario === 1) target = maxX - Math.random() * ((maxX - minX) * 0.3);  // near the end
  else target = minX + Math.random() * (maxX - minX);                              // anywhere
  targetXInput.value = target.toFixed(1);
  NW.hideError(errorMsg);
});

document.getElementById("pointsTable").addEventListener("paste", (e) => {
  const text = (e.clipboardData || window.clipboardData).getData("text");
  if (!text) return;
  const pairs = NW.parsePairs(text);
  if (pairs.length >= 2) {
    e.preventDefault();
    pointsBody.innerHTML = "";
    pairs.forEach(([x, y]) => addRow(x, y));
    NW.hideError(errorMsg);
  }
});

document.getElementById("clearData").addEventListener("click", () => {
  resetRows();
  targetXInput.value = "";
  if (interpolationChart) {
    interpolationChart.destroy();
    interpolationChart = null;
  }
  lastData = null;
  NW.hideError(errorMsg);
  NW.setState("empty", states);
});

resetRows();

// ------------------------------------------------------------------
// Method toggle
// ------------------------------------------------------------------
document.querySelectorAll(".method-opt").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".method-opt").forEach((b) => {
      b.classList.remove("active");
      b.setAttribute("aria-pressed", "false");
    });
    btn.classList.add("active");
    btn.setAttribute("aria-pressed", "true");
    selectedMethod = btn.dataset.method;
  });
});

// ------------------------------------------------------------------
// Calculate
// ------------------------------------------------------------------
calcBtn.addEventListener("click", async () => {
  NW.hideError(errorMsg);

  const xValues = Array.from(document.querySelectorAll(".x-input")).map((i) => i.value.trim());
  const yValues = Array.from(document.querySelectorAll(".y-input")).map((i) => i.value.trim());
  const targetX = targetXInput.value.trim();

  if (xValues.some((v) => v === "") || yValues.some((v) => v === "")) {
    NW.showError(errorMsg, "Please fill in every x and y value, or remove the empty rows.");
    const firstEmpty = Array.from(document.querySelectorAll(".x-input, .y-input")).find((i) => !i.value.trim());
    if (firstEmpty) firstEmpty.focus();
    return;
  }

  NW.setBusy(calcBtn, true);
  NW.setState("loading", states);

  try {
    const res = await fetch("/api/calculate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        x_values: xValues,
        y_values: yValues,
        x_target: targetX,
        method: selectedMethod,
      }),
    });
    const data = await res.json();

    if (!res.ok || data.error) {
      NW.showError(errorMsg, data.error || "Something went wrong.");
      NW.setState(lastData ? "results" : "empty", states);
      return;
    }
    renderResults(data);
  } catch (err) {
    NW.showError(errorMsg, "Could not reach the server. Check your connection and try again.");
    NW.setState(lastData ? "results" : "empty", states);
  } finally {
    NW.setBusy(calcBtn, false);
  }
});

// ------------------------------------------------------------------
// Render results
// ------------------------------------------------------------------
function renderResults(data) {
  lastData = data;
  NW.setState("results", states);

  const isSymbolic = !!data.symbolic_mode;
  const isLagrange = data.method === "lagrange" || isSymbolic;

  document.getElementById("diffTableHeading").hidden = isLagrange;
  document.getElementById("diffTableNote").hidden = isLagrange;
  document.getElementById("diffTableContainer").hidden = isLagrange;

  document.getElementById("stepsHeading").hidden = false;
  document.getElementById("stepsWrap").hidden = false;

  const formulaHeading = document.getElementById("formulaHeading");
  const formulaWrap = document.getElementById("formulaWrap");
  if (data.general_formula_latex) {
    formulaHeading.hidden = false;
    formulaWrap.hidden = false;
    formulaWrap.innerHTML = "";
    const card = document.createElement("div");
    card.className = "formula-card";
    katex.render(data.general_formula_latex, card, { throwOnError: false, displayMode: true });
    formulaWrap.appendChild(card);
  } else {
    formulaHeading.hidden = true;
    formulaWrap.hidden = true;
  }

  document.querySelector(".result-summary").hidden = isSymbolic;
  const pFormEl = document.getElementById("pFormula");
  pFormEl.hidden = isSymbolic;

  const finalAnswer = document.getElementById("finalAnswer");

  if (!isSymbolic) {
    const methodEl = document.getElementById("methodUsed");
    methodEl.textContent = METHOD_LABELS[data.method] || data.method;
    methodEl.className = "summary-value " + (data.method === "divided_difference" ? "forward" : data.method);

    document.getElementById("hValue").textContent = data.h;
    document.getElementById("pValue").textContent = data.p;

    if (data.method === "divided_difference" || data.method === "lagrange") {
      katex.render(data.p_formula, pFormEl, { throwOnError: false });
    } else {
      katex.render("p = " + data.p_formula + " = " + data.p, pFormEl, { throwOnError: false });
    }

    if (!isLagrange) renderDiffTable(data);

    katex.render(`f(${data.x_target}) \\approx ${data.result}`, finalAnswer, { throwOnError: false, displayMode: true });
  } else {
    katex.render(data.latex_poly, finalAnswer, { throwOnError: false, displayMode: true });
  }

  renderSteps(data);
  renderChart(data);
  NW.revealResults(states.results);
}

function renderDiffTable(data) {
  const wrap = document.getElementById("diffTableWrap");
  wrap.innerHTML = "";

  const n = data.table.length;
  const pathSet = new Set(data.path.map(([r, c]) => `${r}-${c}`));
  const methodClass = data.method === "divided_difference" ? "forward" : data.method;

  const grid = document.createElement("div");
  grid.className = "diff-table-grid";
  grid.style.gridTemplateColumns = `repeat(${n + 1}, minmax(80px, max-content))`;

  // Header row
  addCell(grid, "x", 1, 1, "head");
  addCell(grid, "y", 1, 2, "head");
  for (let j = 1; j < n; j++) {
    const label = data.method === "divided_difference"
      ? "Diff " + j
      : "Δ/∇" + (j > 1 ? SUPERSCRIPTS[j] || j : "");
    addCell(grid, label, 1, j + 2, "head");
  }

  // Data rows, laid out as the classic triangular table
  for (let i = 0; i < n; i++) {
    addCell(grid, formatNum(data.x_values[i]), 2 * i + 2, 1, "xcol");
    for (let j = 0; j < n - i; j++) {
      const cls = pathSet.has(`${i}-${j}`) ? `path ${methodClass}` : "";
      addCell(grid, formatNum(data.table[i][j]), 2 * i + j + 2, j + 2, cls, i, j);
    }
  }

  wrap.appendChild(grid);
  requestAnimationFrame(() => drawPathLine(grid, data));
}

function addCell(grid, text, row, col, extraClass = "", r = null, c = null) {
  const div = document.createElement("div");
  div.className = "diff-cell " + extraClass;
  div.textContent = text;
  div.style.gridRow = row;
  div.style.gridColumn = col;
  if (r !== null) {
    div.dataset.row = r;
    div.dataset.col = c;
  }
  grid.appendChild(div);
}

function drawPathLine(grid, data) {
  const existing = grid.querySelector(".path-svg");
  if (existing) existing.remove();

  const rect = grid.getBoundingClientRect();
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "path-svg");
  svg.setAttribute("width", grid.scrollWidth);
  svg.setAttribute("height", grid.scrollHeight);
  svg.setAttribute("aria-hidden", "true");

  const points = data.path.map(([r, c]) => {
    const cell = grid.querySelector(`.diff-cell[data-row="${r}"][data-col="${c}"]`);
    if (!cell) return null;
    const cr = cell.getBoundingClientRect();
    return [cr.left - rect.left + cr.width / 2, cr.top - rect.top + cr.height / 2];
  }).filter(Boolean);

  if (points.length > 1) {
    const poly = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    poly.setAttribute("points", points.map((p) => p.join(",")).join(" "));
    poly.setAttribute("fill", "none");
    poly.setAttribute("stroke-width", "2");
    poly.setAttribute("stroke-dasharray", "5 4");
    poly.setAttribute("class", "path-line " + data.method);
    svg.appendChild(poly);
  }
  grid.appendChild(svg);
}

function renderSteps(data) {
  const wrap = document.getElementById("stepsWrap");
  wrap.innerHTML = "";

  data.terms.forEach((term) => {
    let latexStr;
    if (data.symbolic_mode) {
      latexStr = `${term.label} = ${term.latexStr}`;
    } else if (term.order === 0 && data.method !== "lagrange") {
      latexStr = `${term.label} = ${formatNum(term.diff_value)}`;
    } else {
      const pf = term.p_factor_desc;
      const factor = !pf.includes("\\frac") && pf !== "1" ? pf : `\\left[${pf}\\right]`;
      latexStr = `${factor} \\cdot ${term.label} = ${formatNum(term.coeff)} \\cdot ${formatNum(term.diff_value)} = ${formatNum(term.term_value)}`;
    }

    const row = document.createElement("div");
    row.className = "step-row";

    const ord = document.createElement("div");
    ord.className = "step-order";
    ord.textContent = `Term ${term.order}`;

    const expr = document.createElement("div");
    expr.className = "step-expr";
    katex.render(latexStr, expr, { throwOnError: false });

    const total = document.createElement("div");
    total.className = "step-total";
    const totalStr = data.symbolic_mode ? term.running_total_latex : formatNum(term.running_total);
    katex.render(`\\Sigma = ${totalStr}`, total, { throwOnError: false });

    row.append(ord, expr, total);
    wrap.appendChild(row);
  });
}

function formatNum(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (Number.isInteger(v)) return v.toString();
  return Number(v.toFixed(6)).toString();
}

let resizeTimer = null;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const grid = document.querySelector(".diff-table-grid");
    if (grid && lastData) drawPathLine(grid, lastData);
  }, 120);
});

// ------------------------------------------------------------------
// Chart
// ------------------------------------------------------------------
function renderChart(data) {
  const canvas = document.getElementById("interpolationChart");
  if (!canvas || typeof Chart === "undefined") return;
  if (interpolationChart) interpolationChart.destroy();

  const c = NW.palette();
  const yRange = data.y_max_data - data.y_min_data;
  const safeRange = yRange === 0 ? 1 : yRange;

  // Shade the extrapolation zones outside [x_min, x_max] where error grows quickly.
  const zonePlugin = {
    id: "extrapolationZones",
    beforeDatasetsDraw: (chart) => {
      const { ctx, chartArea: { top, left, right, height }, scales: { x } } = chart;
      const start = Math.max(left, Math.min(right, x.getPixelForValue(data.x_values[0])));
      const end = Math.max(left, Math.min(right, x.getPixelForValue(data.x_values[data.x_values.length - 1])));
      ctx.save();
      ctx.fillStyle = c.riskZone;
      if (start > left) ctx.fillRect(left, top, start - left, height);
      if (right > end) ctx.fillRect(end, top, right - end, height);
      ctx.fillStyle = c.safeZone;
      if (end > start) ctx.fillRect(start, top, end - start, height);
      ctx.restore();
    },
  };

  const datasets = [
    {
      label: "Interpolating polynomial",
      data: data.curve,
      borderColor: c.accent,
      borderWidth: 2.5,
      pointRadius: 0,
      fill: false,
      tension: 0,
    },
    {
      label: "Given data",
      data: data.x_values.map((x, i) => ({ x, y: data.y_values[i] })),
      backgroundColor: c.amber,
      borderColor: c.surface,
      borderWidth: 2,
      pointRadius: 6,
      pointHoverRadius: 8,
      showLine: false,
    },
  ];

  if (!data.symbolic_mode) {
    datasets.push({
      label: "Interpolated value",
      data: [{ x: data.x_target, y: data.result }],
      backgroundColor: c.indigo,
      borderColor: c.indigo,
      pointRadius: 10,
      pointHoverRadius: 12,
      pointStyle: "crossRot",
      borderWidth: 3,
      showLine: false,
    });
  }

  interpolationChart = new Chart(canvas.getContext("2d"), {
    type: "line",
    data: { datasets },
    options: NW.chartOptions({
      y: { suggestedMin: data.y_min_data - safeRange * 0.5, suggestedMax: data.y_max_data + safeRange * 0.5 },
    }),
    plugins: [zonePlugin],
  });
}

document.addEventListener("nw:themechange", () => {
  if (lastData && !states.results.hidden) renderChart(lastData);
});
