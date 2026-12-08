/* ==========================================================================
   Curve fitting (least squares)
   ========================================================================== */
const MODEL_LABELS = {
  linear: "Linear",
  polynomial: "Polynomial",
  quadratic: "Quadratic",
  exponential: "Exponential",
  logarithmic: "Logarithmic",
  power: "Power",
};

let selectedMethod = "best_fit";
let lastData = null;
let curveChart = null;

const pointsBody = document.getElementById("pointsBody");
const errorMsg = document.getElementById("errorMsg");
const calcBtn = document.getElementById("calcBtn");
const targetXInput = document.getElementById("targetX");
const states = {
  empty: document.getElementById("emptyState"),
  loading: document.getElementById("loadingState"),
  results: document.getElementById("resultsContent"),
};

const renderMath = (tex) => katex.renderToString(tex, { throwOnError: false });
const renderInline = (text) => text.replace(/\$(.*?)\$/g, (m, g1) => renderMath(g1));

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
  for (let i = 0; i < 5; i++) addRow();
}

document.getElementById("addRow").addEventListener("click", () => {
  addRow().querySelector(".x-input").focus();
});

document.getElementById("loadExample").addEventListener("click", () => {
  pointsBody.innerHTML = "";

  const type = Math.floor(Math.random() * 5); // linear, polynomial, exponential, logarithmic, power
  const numPoints = Math.floor(Math.random() * 4) + 5;
  let currentX = 1;
  const example = [];

  for (let i = 0; i < numPoints; i++) {
    let y = 0;
    if (type === 0) y = 2.0 * currentX + 5.0 + (Math.random() * 4 - 2);
    else if (type === 1) y = 1.5 * currentX * currentX - 0.5 * currentX + 3 + (Math.random() * 5 - 2.5);
    else if (type === 2) y = 2.5 * Math.exp(0.5 * currentX) + (Math.random() * 2 - 1);
    else if (type === 3) y = 3.0 * Math.log(currentX) + 2.0 + (Math.random() * 1.5 - 0.75);
    else y = 2.0 * Math.pow(currentX, 1.5) + (Math.random() * 2 - 1);
    example.push([currentX.toFixed(1), y.toFixed(2)]);
    currentX += Math.random() * 1.5 + 0.5;
  }

  example.forEach(([x, y]) => addRow(x, y));
  targetXInput.value = (1 + Math.random() * (currentX - 1)).toFixed(2);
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
  if (curveChart) {
    curveChart.destroy();
    curveChart = null;
  }
  lastData = null;
  NW.hideError(errorMsg);
  NW.setState("empty", states);
});

resetRows();

// ------------------------------------------------------------------
// Model toggle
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

    document.getElementById("polyDegreeWrap").hidden = selectedMethod !== "polynomial";
    document.getElementById("linearFormWrap").hidden = selectedMethod !== "linear";
    document.getElementById("expFormWrap").hidden = selectedMethod !== "exponential";
  });
});

// ------------------------------------------------------------------
// Calculate
// ------------------------------------------------------------------
calcBtn.addEventListener("click", async () => {
  NW.hideError(errorMsg);

  const xValues = Array.from(document.querySelectorAll(".x-input")).map((i) => i.value.trim());
  const yValues = Array.from(document.querySelectorAll(".y-input")).map((i) => i.value.trim());

  if (xValues.some((v) => v === "") || yValues.some((v) => v === "")) {
    NW.showError(errorMsg, "Please fill in every x and y value, or remove the empty rows.");
    const firstEmpty = Array.from(document.querySelectorAll(".x-input, .y-input")).find((i) => !i.value.trim());
    if (firstEmpty) firstEmpty.focus();
    return;
  }

  NW.setBusy(calcBtn, true);
  NW.setState("loading", states);

  try {
    const res = await fetch("/api/curve-fitting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        x_values: xValues,
        y_values: yValues,
        method: selectedMethod,
        x_target: targetXInput.value.trim(),
        degree: parseInt(document.getElementById("polyDegree").value, 10) || 2,
        linear_form: document.getElementById("linearForm").value,
        exp_form: document.getElementById("expForm").value,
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

  let modelLabel = MODEL_LABELS[data.method] || data.method;
  if (data.best_fit_selected) modelLabel = `Best Fit · ${modelLabel}`;
  document.getElementById("methodUsed").textContent = modelLabel;

  const r2 = Number(data.r_squared);
  document.getElementById("rSquaredValue").textContent = r2.toFixed(6);
  document.getElementById("rSquaredBar").style.width = `${Math.max(0, Math.min(1, r2)) * 100}%`;

  const formulaWrap = document.getElementById("formulaWrap");
  formulaWrap.innerHTML = "";
  katex.render(data.equation, formulaWrap, { throwOnError: false, displayMode: true });

  renderDerivation(data.derivation_steps);

  const estimateBox = document.getElementById("estimateResultBox");
  if (data.estimated_y !== undefined && data.estimated_y !== null) {
    estimateBox.hidden = false;
    const sub = data.equation_substituted ? ` = ${data.equation_substituted}` : "";
    katex.render(`f(${data.x_target})${sub} \\approx ${data.estimated_y.toFixed(4)}`, estimateBox, { throwOnError: false, displayMode: true });
  } else {
    estimateBox.hidden = true;
  }

  renderChart(data);
  NW.revealResults(states.results);
}

function renderDerivation(steps) {
  const wrap = document.getElementById("stepsWrap");
  wrap.innerHTML = "";
  if (!steps || steps.length === 0) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;

  const heading = document.createElement("h3");
  heading.className = "section-label section-label--first";
  heading.textContent = "Step-by-step derivation";
  wrap.appendChild(heading);

  const box = document.createElement("div");
  box.className = "deriv deriv--flow";

  steps.forEach((step) => {
    const el = document.createElement("div");
    if (step.type === "text") {
      el.className = "deriv-text";
      el.innerHTML = renderInline(step.content);
    } else if (step.type === "math") {
      el.className = "deriv-math";
      katex.render(step.content, el, { throwOnError: false, displayMode: true });
    } else if (step.type === "table") {
      el.className = "table-container table-container--flat";
      const table = document.createElement("table");
      table.className = "data-table";

      const thead = document.createElement("thead");
      const headRow = document.createElement("tr");
      step.headers.forEach((h) => {
        const th = document.createElement("th");
        th.innerHTML = renderInline(h);
        headRow.appendChild(th);
      });
      thead.appendChild(headRow);
      table.appendChild(thead);

      const tbody = document.createElement("tbody");
      step.rows.forEach((r) => {
        const row = document.createElement("tr");
        r.forEach((cell) => {
          const td = document.createElement("td");
          td.innerHTML = renderMath(cell);
          row.appendChild(td);
        });
        tbody.appendChild(row);
      });
      table.appendChild(tbody);

      if (step.footers) {
        const tfoot = document.createElement("tfoot");
        const footRow = document.createElement("tr");
        step.footers.forEach((f) => {
          const td = document.createElement("td");
          td.innerHTML = renderMath(f);
          footRow.appendChild(td);
        });
        tfoot.appendChild(footRow);
        table.appendChild(tfoot);
      }
      el.appendChild(table);
    }
    box.appendChild(el);
  });
  wrap.appendChild(box);
}

// ------------------------------------------------------------------
// Chart
// ------------------------------------------------------------------
function renderChart(data) {
  const canvas = document.getElementById("curveChart");
  if (!canvas || typeof Chart === "undefined") return;
  if (curveChart) curveChart.destroy();

  const c = NW.palette();
  const datasets = [
    {
      label: "Fitted curve",
      data: [...data.curve].sort((a, b) => a.x - b.x),
      type: "line",
      borderColor: c.accent,
      borderWidth: 2.5,
      pointRadius: 0,
      fill: false,
      tension: 0,
    },
    {
      label: "Data points",
      data: data.x_values.map((x, i) => ({ x, y: data.y_values[i] })),
      backgroundColor: c.amber,
      borderColor: c.surface,
      borderWidth: 2,
      pointRadius: 6,
      pointHoverRadius: 8,
      showLine: false,
    },
  ];

  if (data.x_target !== undefined && data.estimated_y !== undefined && data.estimated_y !== null) {
    datasets.push({
      label: "Estimated point",
      data: [{ x: data.x_target, y: data.estimated_y }],
      backgroundColor: c.indigo,
      borderColor: c.indigo,
      pointRadius: 10,
      pointHoverRadius: 12,
      pointStyle: "crossRot",
      borderWidth: 3,
      showLine: false,
    });
  }

  curveChart = new Chart(canvas.getContext("2d"), {
    type: "scatter",
    data: { datasets },
    options: NW.chartOptions(),
  });
}

document.addEventListener("nw:themechange", () => {
  if (lastData && !states.results.hidden) renderChart(lastData);
});
