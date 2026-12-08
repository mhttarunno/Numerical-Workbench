/* ==========================================================================
   Root finding methods
   ========================================================================== */
document.addEventListener("DOMContentLoaded", () => {
  const methodSelect = document.getElementById("methodSelect");
  const funcInput = document.getElementById("funcInput");

  const boundAField = document.getElementById("boundAField");
  const boundBField = document.getElementById("boundBField");
  const guessField = document.getElementById("guessField");
  const boundA = document.getElementById("boundA");
  const boundB = document.getElementById("boundB");
  const guessX0 = document.getElementById("guessX0");
  const tolerance = document.getElementById("tolerance");
  const maxIter = document.getElementById("maxIter");

  const calculateBtn = document.getElementById("calculateBtn");
  const errorMsg = document.getElementById("errorMsg");

  const states = {
    empty: document.getElementById("emptyState"),
    loading: document.getElementById("loadingState"),
    results: document.getElementById("resultsContent"),
  };
  const searchLogWrap = document.getElementById("searchLogWrap");
  const derivationWrap = document.getElementById("derivationWrap");
  const finalRootBox = document.getElementById("finalRootBox");
  const finalDiffBox = document.getElementById("finalDifferenceBox");
  const iterTableHead = document.getElementById("iterTableHead");
  const iterTableBody = document.getElementById("iterTableBody");

  const BRACKETED = ["bisection", "false_position", "fixed_point"];
  const METHOD_NAMES = {
    bisection: "Bisection",
    false_position: "False Position",
    newton_raphson: "Newton–Raphson",
    fixed_point: "Fixed Point",
  };

  // Safe KaTeX render into an element looked up by id.
  const tex = (id, latex) => {
    const el = document.getElementById(id);
    if (!el) return;
    try { katex.render(latex, el, { throwOnError: false }); } catch (e) { el.textContent = latex; }
  };

  // ------------------------------------------------------------------
  // Field visibility per method
  // ------------------------------------------------------------------
  function updateFields() {
    const method = methodSelect.value;
    const bracketed = BRACKETED.includes(method);
    boundAField.hidden = !bracketed;
    boundBField.hidden = !bracketed;
    guessField.hidden = method !== "newton_raphson";
  }
  methodSelect.addEventListener("change", () => {
    updateFields();
    NW.hideError(errorMsg);
  });
  updateFields();

  // ------------------------------------------------------------------
  // Examples
  // ------------------------------------------------------------------
  const EXAMPLES = [
    { f: "x^3 - x - 2", a: "1", b: "2", x0: "1.5", method: "bisection" },
    { f: "cos(x) - x", a: "0", b: "1", x0: "0.5", method: "newton_raphson" },
    { f: "x^3 + 4x^2 - 10", a: "1", b: "2", x0: "1.5", method: "false_position" },
    { f: "exp(-x) - x", a: "0", b: "1", x0: "0.5", method: "fixed_point" },
  ];
  let exampleIndex = 0;
  document.getElementById("loadExample").addEventListener("click", () => {
    const ex = EXAMPLES[exampleIndex % EXAMPLES.length];
    exampleIndex++;
    if (!methodSelect.value) methodSelect.value = ex.method;
    funcInput.value = ex.f;
    boundA.value = ex.a;
    boundB.value = ex.b;
    guessX0.value = ex.x0;
    updateFields();
    NW.hideError(errorMsg);
  });

  // ------------------------------------------------------------------
  // Table rendering
  // ------------------------------------------------------------------
  function renderTableHeaders(method, data = {}) {
    iterTableHead.innerHTML = "";
    let headers = [];
    if (method === "bisection") {
      headers = ["n", "a", "b", "f(a)", "f(b)", "c = \\frac{a+b}{2}", "f(c)"];
    } else if (method === "false_position") {
      headers = ["n", "a", "b", "f(a)", "f(b)", "c = \\frac{a f(b) - b f(a)}{f(b) - f(a)}", "f(c)"];
    } else if (method === "newton_raphson") {
      const formula = data.iter_formula_latex ? `x_{n+1} = ${data.iter_formula_latex}` : "x_{n+1} = x_n - \\frac{f(x_n)}{f'(x_n)}";
      headers = ["n", "x_n", formula, "|x_{n+1} - x_n|"];
    } else if (method === "fixed_point") {
      const g = data.g_latex ? `x_{n+1} = g(x_n) = ${data.g_latex.replace(/x/g, "x_n")}` : "x_{n+1} = g(x_n)";
      headers = ["n", "x_n", g];
    }
    headers.forEach((h) => {
      const th = document.createElement("th");
      th.scope = "col";
      try { katex.render(h, th, { throwOnError: false }); } catch (e) { th.textContent = h; }
      iterTableHead.appendChild(th);
    });
  }

  function formatNumber(num) {
    if (num === null || num === undefined) return "-";
    return BRACKETED.includes(methodSelect.value) ? num.toFixed(9) : num.toFixed(5);
  }

  function renderTableRow(row, method, isLast) {
    const tr = document.createElement("tr");
    if (isLast) tr.className = "is-final";

    const plain = (text) => {
      const td = document.createElement("td");
      td.className = "cell-index";
      td.textContent = text;
      return td;
    };
    const math = (latex, cls = "") => {
      const td = document.createElement("td");
      if (cls) td.className = cls;
      try { katex.render(latex, td, { throwOnError: false }); } catch (e) { td.textContent = latex; }
      return td;
    };
    const value = (v, cls) => math(typeof v === "number" ? formatNumber(v) : v == null ? "-" : String(v), cls);

    if (method === "bisection" || method === "false_position") {
      tr.append(
        plain(row.iteration),
        value(row.a), value(row.b), value(row.f_a), value(row.f_b),
        value(row.c, isLast ? "cell-root" : ""),
        value(row.f_c, isLast ? "cell-residual" : "")
      );
    } else if (method === "newton_raphson") {
      const n = row.iteration - 1;
      tr.append(
        plain(n),
        math(`x_{${n}} = ${formatNumber(row.x)}`),
        math(`x_{${n + 1}} = ${formatNumber(row.x_next)}`, isLast ? "cell-root" : ""),
        math(formatNumber(row.error), isLast ? "cell-residual" : "")
      );
    } else if (method === "fixed_point") {
      const prev = row.iteration - 1;
      tr.append(
        plain(prev),
        math(`x_{${prev}} = ${formatNumber(row.x)}`),
        math(`x_{${row.iteration}} = ${formatNumber(row.g_x)}`, isLast ? "cell-root" : "")
      );
    }
    return tr;
  }

  // ------------------------------------------------------------------
  // Derivation blocks
  // ------------------------------------------------------------------
  const stepHead = (n, html) =>
    `<div class="deriv-head"><span class="deriv-label">Step ${n}</span><span>${html}</span></div>`;

  function findBracket(log) {
    return log ? log.find((e) => e.type === "compare" && e.fa * e.fb < 0) : null;
  }

  function renderSearchLog(data) {
    if (!data.search_log || data.search_log.length === 0) return false;

    const success = findBracket(data.search_log);
    const exact = success ? null : data.search_log.find((e) => e.type === "eval" && e.fx === 0);

    if (exact) {
      searchLogWrap.innerHTML = `<div class="deriv-step"><div class="deriv-head"><span class="deriv-label deriv-label--success">Exact root</span><span id="drvExact"></span></div></div>`;
      tex("drvExact", `f(${exact.x}) = 0`);
      return true;
    }

    if (!success) {
      searchLogWrap.innerHTML = `<div class="deriv-step"><div class="deriv-head"><span class="deriv-label deriv-label--danger">Search failed</span><span>No interval with <span id="drvFail"></span> was found in the search range. Please provide explicit bounds.</span></div></div>`;
      tex("drvFail", "f(a) \\times f(b) < 0");
      return true;
    }

    const evalA = data.search_log.find((e) => e.type === "eval" && e.x === success.a);
    const evalB = data.search_log.find((e) => e.type === "eval" && e.x === success.b);

    searchLogWrap.innerHTML = `
      <div class="deriv-step">
        ${stepHead(1, `Identify the function <span id="drvStep1_fx"></span> from the given equation <span id="givenEq"></span> = 0.`)}
        <div class="deriv-body"><div>∴ f(x) = <span id="letEq2"></span></div></div>
      </div>
      <div class="deriv-step">
        ${stepHead(2, `Choose two real numbers <span id="drvStep2_ab"></span> such that <span id="drvStep2_fafb"></span>.`)}
        <div class="deriv-body">
          <div>For <span id="drvStep2_x1"></span>, <span id="drvStep2_fx1"></span></div>
          <div>For <span id="drvStep2_x2"></span>, <span id="drvStep2_fx2"></span></div>
          <div>Since <span id="drvStep2_fA"></span> and <span id="drvStep2_fB"></span> have opposite signs, the root lies in <span id="drvStep2_interval"></span>.</div>
        </div>
      </div>`;

    tex("drvStep1_fx", "f(x)");
    tex("givenEq", data.f_latex);
    tex("letEq2", data.f_latex);
    tex("drvStep2_ab", "a \\text{ and } b");
    tex("drvStep2_fafb", "f(a) \\times f(b) < 0");
    if (evalA && evalB) {
      tex("drvStep2_x1", `x = ${evalA.x}`);
      tex("drvStep2_fx1", `f(${evalA.x}) = ${evalA.sub_latex || data.f_latex} = ${formatNumber(evalA.fx)} ${evalA.fx > 0 ? "> 0" : "< 0"}`);
      tex("drvStep2_x2", `x = ${evalB.x}`);
      tex("drvStep2_fx2", `f(${evalB.x}) = ${evalB.sub_latex || data.f_latex} = ${formatNumber(evalB.fx)} ${evalB.fx > 0 ? "> 0" : "< 0"}`);
      tex("drvStep2_fA", `f(${evalA.x})`);
      tex("drvStep2_fB", `f(${evalB.x})`);
      tex("drvStep2_interval", `[${evalA.x}, ${evalB.x}]`);
    }
    return true;
  }

  // Number of steps already used by the bracket search (0 if none was shown).
  function stepOffset(data) {
    const success = findBracket(data.search_log);
    const exact = !success && data.search_log ? data.search_log.find((e) => e.type === "eval" && e.fx === 0) : null;
    return data.search_log && data.search_log.length > 0 && !exact ? 2 : 0;
  }

  function appendDerivation(html) {
    const div = document.createElement("div");
    div.className = "deriv-group";
    div.innerHTML = html;
    searchLogWrap.appendChild(div);
    searchLogWrap.hidden = false;
  }

  function renderFixedPoint(data) {
    const s = stepOffset(data);
    const bracket = findBracket(data.search_log);
    const intervalText = bracket ? `\\quad \\text{for } (${bracket.a}, ${bracket.b})` : `\\quad \\text{for } x = ${data.x0_val}`;
    const intervalShort = bracket ? `x \\in (${bracket.a}, ${bracket.b})` : `x = ${data.x0_val}`;

    const rewrite = (data.derivation_steps || []).map((_, i) => `<div><span id="drvStep2_${i}"></span></div>`).join("");

    appendDerivation(`
      <div class="deriv-step">
        ${stepHead(s + 1, `Rewrite <span id="drvRewriteEq"></span> in the form <span id="drvFormG"></span>.`)}
        <div class="deriv-body">${rewrite}<div><span id="drvStep2Final"></span></div></div>
      </div>
      <div class="deriv-step">
        ${stepHead(s + 2, `Find <span id="drvStep4Math1"></span> and check <span id="drvStep4Math2"></span> for <span id="drvStep4Interval"></span>.`)}
        <div class="deriv-body">
          <div><span id="drvStep3A"></span></div>
          <div><span id="drvStep3B"></span></div>
          <div><span id="drvStep3C"></span></div>
          <div>At <span id="drvStep4ValueSub"></span> (radians),</div>
          <div><span id="drvStep3D"></span></div>
          <div><span id="drvStep3E"></span></div>
        </div>
      </div>
      <div class="deriv-step">
        ${stepHead(s + 3, `Take the initial value <span id="drvStep4X0"></span>; the successive approximations are tabulated below.`)}
      </div>`);

    tex("drvRewriteEq", "f(x) = 0");
    tex("drvFormG", "x = g(x)");
    tex("drvStep4Math1", "g'(x)");
    tex("drvStep4Math2", "|g'(x)| < 1");
    tex("drvStep4Interval", intervalShort);
    (data.derivation_steps || []).forEach((step, i) => tex(`drvStep2_${i}`, `${step.prefix} ${step.content}`));
    tex("drvStep2Final", `\\therefore g(x) = x = ${data.g_latex} \\dots\\dots (1)`);
    tex("drvStep3A", `\\therefore g(x) = ${data.g_latex}`);
    tex("drvStep3B", `\\frac{d}{dx} g(x) = \\frac{d}{dx} \\left( ${data.g_latex} \\right) \\Rightarrow g'(x) = ${data.g_prime_latex}`);
    tex("drvStep3C", `\\therefore |g'(x)| = \\left| ${data.g_prime_latex} \\right|`);
    tex("drvStep4ValueSub", `x = x_0 = ${data.x0_val}`);
    tex("drvStep3D", `= \\left| ${formatNumber(data.g_prime_x0_val)} \\right| ${intervalText}`);
    tex("drvStep3E", `\\therefore |g'(x)| = ${formatNumber(data.g_prime_x0_val)} ${data.g_prime_x0_val < 1 ? "< 1" : "\\ge 1"} ${intervalText}`);
    tex("drvStep4X0", `x = x_0 = ${data.x0_val}`);
  }

  function renderNewton(data) {
    const s = stepOffset(data);
    appendDerivation(`
      <div class="deriv-step">
        ${stepHead(s + 1, "Apply the Newton–Raphson formula.")}
        <div class="deriv-body">
          <div>Here, <span id="drvStep3_f_prime"></span></div>
          <div>So, <span id="drvStep3A_NR"></span></div>
        </div>
      </div>
      <div class="deriv-step">
        ${stepHead(s + 2, `Put <span id="drvStep4N_NR"></span> with initial value <span id="drvStep4X0_NR"></span>; the successive approximations are tabulated below.`)}
      </div>`);

    let formula = "x_{n+1} = x_n - \\frac{f(x_n)}{f'(x_n)}";
    if (data.iter_formula_latex) formula += ` \\Rightarrow x_{n+1} = ${data.iter_formula_latex}`;
    tex("drvStep3_f_prime", `\\frac{d}{dx} f(x) = \\frac{d}{dx} \\left( ${data.f_latex} \\right) \\Rightarrow f'(x) = ${data.f_prime_latex}`);
    tex("drvStep3A_NR", formula);
    tex("drvStep4N_NR", "n = 0");
    tex("drvStep4X0_NR", `x_0 = ${formatNumber(data.x0_val)}`);
  }

  // ------------------------------------------------------------------
  // Calculate
  // ------------------------------------------------------------------
  calculateBtn.addEventListener("click", async () => {
    NW.hideError(errorMsg);
    const method = methodSelect.value;
    if (!method) {
      NW.showError(errorMsg, "Please choose a method first.");
      methodSelect.focus();
      return;
    }
    const func = funcInput.value.trim();
    if (!func) {
      NW.showError(errorMsg, "Please enter a function f(x).");
      funcInput.focus();
      return;
    }

    const payload = {
      method,
      function: func,
      tolerance: tolerance.value.trim() || 1e-6,
      max_iterations: maxIter.value.trim() || 50,
    };
    const toNum = (input, label) => {
      const raw = input.value.trim();
      if (raw === "") return undefined;
      const v = parseFloat(raw);
      if (Number.isNaN(v)) throw new Error(`${label} must be a number.`);
      return v;
    };
    try {
      if (BRACKETED.includes(method)) {
        const a = toNum(boundA, "Bound a");
        const b = toNum(boundB, "Bound b");
        if (a !== undefined) payload.a = a;
        if (b !== undefined) payload.b = b;
      } else if (method === "newton_raphson") {
        const x0 = toNum(guessX0, "Initial guess x₀");
        if (x0 !== undefined) payload.x0 = x0;
      }
    } catch (e) {
      NW.showError(errorMsg, e.message);
      return;
    }

    NW.setBusy(calculateBtn, true);
    NW.setState("loading", states);
    searchLogWrap.hidden = true;
    searchLogWrap.innerHTML = "";
    derivationWrap.hidden = true;
    derivationWrap.innerHTML = "";

    try {
      const response = await fetch("/api/roots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();

      if (!response.ok || data.error) {
        NW.showError(errorMsg, data.error || "Something went wrong.");
        NW.setState("empty", states);
        return;
      }

      NW.setState("results", states);

      const hasLog = renderSearchLog(data);
      searchLogWrap.hidden = !hasLog;
      if (method === "fixed_point" && data.g_latex) renderFixedPoint(data);
      else if (method === "newton_raphson") renderNewton(data);

      document.getElementById("derivHeading").hidden = searchLogWrap.hidden;

      const iterations = data.iterations || [];
      document.getElementById("rootMethodUsed").textContent = METHOD_NAMES[method] || data.method;
      document.getElementById("rootIterCount").textContent = iterations.length;
      document.getElementById("rootTolUsed").textContent = String(payload.tolerance);

      finalRootBox.innerHTML = `<span class="answer-label">Root</span><span class="answer-value"></span>`;
      finalRootBox.querySelector(".answer-value").textContent = formatNumber(data.root);

      finalDiffBox.hidden = true;
      finalDiffBox.innerHTML = "";
      if (method === "fixed_point" && iterations.length > 0) {
        const last = iterations[iterations.length - 1];
        finalDiffBox.hidden = false;
        try {
          katex.render(`\\therefore |x_{${last.iteration}} - x_{${last.iteration - 1}}| = ${formatNumber(last.error)}`, finalDiffBox, { throwOnError: false });
        } catch (e) { finalDiffBox.hidden = true; }
      }

      renderTableHeaders(method, data);
      iterTableBody.innerHTML = "";
      iterations.forEach((row, i) => {
        iterTableBody.appendChild(renderTableRow(row, method, i === iterations.length - 1));
      });

      NW.revealResults(states.results);
    } catch (err) {
      NW.showError(errorMsg, "Could not reach the server. Check your connection and try again.");
      NW.setState("empty", states);
    } finally {
      NW.setBusy(calculateBtn, false);
    }
  });
});
