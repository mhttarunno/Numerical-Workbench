/* ==========================================================================
   Systems of linear equations — solved in the browser
   ========================================================================== */
document.addEventListener("DOMContentLoaded", () => {
  const methodSelect = document.getElementById("methodSelect");
  const numVariablesSelect = document.getElementById("numVariables");
  const matrixContainer = document.getElementById("matrixContainer");
  const seidelSettings = document.getElementById("seidelSettings");
  const guessContainer = document.getElementById("guessContainer");
  const calculateBtn = document.getElementById("calculateBtn");
  const errorMsg = document.getElementById("errorMsg");

  const states = {
    empty: document.getElementById("emptyState"),
    loading: document.getElementById("loadingState"),
    results: document.getElementById("resultsContent"),
  };
  const stepsWrap = document.getElementById("stepsWrap");
  const iterationTableContainer = document.getElementById("iterationTableContainer");
  const iterTableHead = document.getElementById("iterTableHead");
  const iterTableBody = document.getElementById("iterTableBody");
  const finalAnswerContainer = document.getElementById("finalAnswerContainer");
  const finalAnswerBox = document.getElementById("finalAnswerBox");

  const varNames = ["x", "y", "z", "w", "v"];
  const ITERATIVE = ["gauss_seidel", "jacobi"];

  // KaTeX \textcolor needs concrete colours: read them from the active theme.
  const hex = (name, fallback) => NW.cssVar(name) || fallback;

  // ------------------------------------------------------------------
  // Matrix inputs
  // ------------------------------------------------------------------
  const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

  /** Random, strictly diagonally dominant system so every method converges. */
  function randomSystem(n) {
    const A = [];
    const B = [];
    for (let i = 0; i < n; i++) {
      const row = [];
      let off = 0;
      for (let j = 0; j < n; j++) {
        if (i === j) { row.push(0); continue; }
        const v = randInt(-5, 6);
        row.push(v);
        off += Math.abs(v);
      }
      row[i] = off + randInt(2, 9);
      A.push(row);
      B.push(randInt(-20, 40));
    }
    return { A, B };
  }

  function initMatrix() {
    const n = parseInt(numVariablesSelect.value, 10);
    const { A, B } = randomSystem(n);

    const grid = document.createElement("div");
    grid.className = "matrix-grid";
    grid.style.setProperty("--cols", n + 1);

    for (let j = 0; j < n; j++) {
      const h = document.createElement("div");
      h.className = "matrix-head";
      h.textContent = varNames[j];
      grid.appendChild(h);
    }
    const hb = document.createElement("div");
    hb.className = "matrix-head matrix-b";
    hb.textContent = "B";
    grid.appendChild(hb);

    const cell = (id, value, label) => {
      const input = document.createElement("input");
      input.type = "number";
      input.step = "any";
      input.id = id;
      input.className = "input input-mono matrix-input";
      input.value = value;
      input.setAttribute("aria-label", label);
      return input;
    };

    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        grid.appendChild(cell(`cell_${i}_${j}`, A[i][j], `Equation ${i + 1}, coefficient of ${varNames[j]}`));
      }
      const wrap = document.createElement("div");
      wrap.className = "matrix-b";
      wrap.appendChild(cell(`cell_${i}_b`, B[i], `Equation ${i + 1}, constant`));
      grid.appendChild(wrap);
    }
    matrixContainer.replaceChildren(grid);

    // Initial guesses (Jacobi / Gauss–Seidel)
    guessContainer.replaceChildren(...varNames.slice(0, n).map((name, j) => {
      const item = document.createElement("label");
      item.className = "guess-item";
      const tag = document.createElement("span");
      tag.textContent = `${name}₀`;
      const input = cell(`guess_${j}`, 0, `Initial guess for ${name}`);
      item.append(tag, input);
      return item;
    }));
  }

  function updateMethod() {
    seidelSettings.hidden = !ITERATIVE.includes(methodSelect.value);
    NW.hideError(errorMsg);
  }

  function showEmpty() {
    NW.setState("empty", states);
    NW.hideError(errorMsg);
  }

  numVariablesSelect.addEventListener("change", () => { initMatrix(); showEmpty(); });
  methodSelect.addEventListener("change", updateMethod);
  document.getElementById("loadExample").addEventListener("click", initMatrix);
  document.getElementById("clearBtn").addEventListener("click", () => {
    document.querySelectorAll("#matrixContainer input, #guessContainer input").forEach((input) => { input.value = ""; });
    showEmpty();
  });

  initMatrix();
  updateMethod();

  // ------------------------------------------------------------------
  // Formatting helpers
  // ------------------------------------------------------------------
  function fmt(num) {
    if (Number.isInteger(num)) return num.toString();
    return Number(num.toFixed(4)).toString();
  }

  function matrixToLatex(A, B, highlightRow = -1) {
    const hl = hex("--accent", "#0d7a70");
    let latex = "\\begin{bmatrix}\n";
    for (let i = 0; i < A.length; i++) {
      let rowStr = A[i].map((v) => fmt(v)).join(" & ") + ` & | & ${fmt(B[i])}`;
      if (i === highlightRow) {
        rowStr = `\\textcolor{${hl}}{${A[i].map((v) => fmt(v)).join(`} & \\textcolor{${hl}}{`)}} & | & \\textcolor{${hl}}{${fmt(B[i])}}`;
      }
      latex += rowStr + " \\\\\n";
    }
    return latex + "\\end{bmatrix}";
  }

  // ------------------------------------------------------------------
  // Solvers
  // ------------------------------------------------------------------
  function solveGaussJordan(A, B) {
    const n = A.length;
    const steps = [];
    const a = A.map((row) => [...row]);
    const b = [...B];

    steps.push({ desc: "Initial augmented matrix:", latex: matrixToLatex(a, b) });

    for (let i = 0; i < n; i++) {
      // 1. Partial pivoting
      let maxEl = Math.abs(a[i][i]);
      let maxRow = i;
      for (let k = i + 1; k < n; k++) {
        if (Math.abs(a[k][i]) > maxEl) {
          maxEl = Math.abs(a[k][i]);
          maxRow = k;
        }
      }
      if (maxEl === 0) return { error: "The matrix is singular (or nearly singular), so the system has no unique solution." };

      if (maxRow !== i) {
        [a[i], a[maxRow]] = [a[maxRow], a[i]];
        [b[i], b[maxRow]] = [b[maxRow], b[i]];
        steps.push({ desc: `Swap Row ${i + 1} and Row ${maxRow + 1} (partial pivoting):`, latex: matrixToLatex(a, b, i) });
      }

      // 2. Normalise the pivot row
      const pivot = a[i][i];
      if (pivot !== 1 && pivot !== 0) {
        for (let j = i; j < n; j++) a[i][j] /= pivot;
        b[i] /= pivot;
        steps.push({ desc: `Row ${i + 1} &larr; Row ${i + 1} / (${fmt(pivot)}) (normalise pivot):`, latex: matrixToLatex(a, b, i) });
      }

      // 3. Eliminate the column in every other row
      for (let k = 0; k < n; k++) {
        if (k === i) continue;
        const factor = a[k][i];
        if (factor !== 0) {
          for (let j = i; j < n; j++) a[k][j] -= factor * a[i][j];
          b[k] -= factor * b[i];
          steps.push({ desc: `Row ${k + 1} &larr; Row ${k + 1} &minus; (${fmt(factor)}) &times; Row ${i + 1}:`, latex: matrixToLatex(a, b, k) });
        }
      }
    }

    return { roots: b.map((v) => fmt(v)), steps, method: "Gauss–Jordan Elimination", failed: false };
  }

  function solveIterative(A, B, x0, tol, maxIter, isJacobi) {
    if (maxIter > 5000) maxIter = 5000;
    const n = A.length;
    const indigo = hex("--indigo", "#4f46e5");
    const success = hex("--success", "#15803d");
    let x = [...x0];
    const iterations = [];
    const steps = [];

    const A_latex = "\\begin{pmatrix} " + A.map((row) => row.map((v) => fmt(v)).join(" & ")).join(" \\\\ ") + " \\end{pmatrix}";
    const X_latex = "\\begin{pmatrix} " + varNames.slice(0, n).join(" \\\\ ") + " \\end{pmatrix}";
    const B_latex = "\\begin{pmatrix} " + B.map((v) => fmt(v)).join(" \\\\ ") + " \\end{pmatrix}";
    const initialLatex = n > 3
      ? `\\begin{aligned} A &= ${A_latex} \\\\[8pt] X &= ${X_latex} \\\\[8pt] B &= ${B_latex} \\end{aligned}`
      : `A = ${A_latex}, \\quad X = ${X_latex}, \\quad B = ${B_latex}`;
    steps.push({ desc: "Note: Initial system (AX = B):", latex: initialLatex });

    // Step 1: strict diagonal dominance
    let isDominant = true;
    const domSteps = [];
    for (let i = 0; i < n; i++) {
      const diag = Math.abs(A[i][i]);
      let sum = 0;
      const sumStr = [];
      for (let j = 0; j < n; j++) {
        if (i !== j) {
          sum += Math.abs(A[i][j]);
          sumStr.push(`|${fmt(A[i][j])}|`);
        }
      }
      const relation = diag > sum ? ">" : diag === sum ? "=" : "<";
      if (diag <= sum) isDominant = false;
      domSteps.push(n > 3
        ? `\\begin{aligned} &|a_{${i + 1}${i + 1}}| = ${fmt(diag)} \\\\ &\\sum |a_{${i + 1}j}| = ${sumStr.join(" + ")} = ${fmt(sum)} \\\\ &\\implies ${fmt(diag)} ${relation} ${fmt(sum)} \\end{aligned}`
        : `|a_{${i + 1}${i + 1}}| = ${fmt(diag)} ${relation} \\sum |a_{${i + 1}j}| = ${sumStr.join(" + ")} = ${fmt(sum)}`);
    }
    steps.push({
      desc: "Step 1: Check strict diagonal dominance:",
      latex: domSteps.join(" \\\\[8pt] \n") + "\\\\[12pt] \\text{" + (isDominant ? "The matrix is strictly diagonally dominant." : "The matrix is NOT strictly diagonally dominant.") + "}",
    });

    if (!isDominant) {
      const newA = [];
      const newB = [];
      const used = new Array(n).fill(false);
      const perm = [];
      let canMakeDominant = true;

      for (let i = 0; i < n; i++) {
        let found = false;
        for (let r = 0; r < n; r++) {
          if (used[r]) continue;
          const diag = Math.abs(A[r][i]);
          let sum = 0;
          for (let c = 0; c < n; c++) if (c !== i) sum += Math.abs(A[r][c]);
          if (diag > sum) {
            newA[i] = [...A[r]];
            newB[i] = B[r];
            used[r] = true;
            found = true;
            perm.push(r);
            break;
          }
        }
        if (!found) { canMakeDominant = false; break; }
      }

      if (canMakeDominant) {
        A = newA;
        B = newB;
        const order = Array.from({ length: n }, (_, i) => i);
        const swaps = [];
        for (let i = 0; i < n; i++) {
          const idx = order.indexOf(perm[i]);
          if (idx !== i) {
            swaps.push(`R_{${i + 1}} \\leftrightarrow R_{${idx + 1}}`);
            [order[i], order[idx]] = [order[idx], order[i]];
          }
        }
        let latex = matrixToLatex(A, B);
        if (swaps.length > 0) latex = `\\textcolor{${success}}{${swaps.join("; \\quad ")};}` + " \\\\[12pt] \n" + latex;
        steps.push({ desc: "Step 1.1: Rearrange rows to achieve strict diagonal dominance:", latex });
      } else {
        steps.push({ desc: "Note: The rows could not be rearranged to make the matrix strictly diagonally dominant, so the method may not converge.", latex: "" });
      }
    }

    // Step 2: isolate each variable
    const isolated = [];
    for (let i = 0; i < n; i++) {
      let eq = `${varNames[i]} = \\frac{${fmt(B[i])}`;
      for (let j = 0; j < n; j++) {
        if (i !== j) eq += ` ${A[i][j] >= 0 ? "-" : "+"} ${fmt(Math.abs(A[i][j]))}${varNames[j]}`;
      }
      isolated.push(eq + `}{${fmt(A[i][i])}}`);
    }
    steps.push({ desc: "Step 2: Isolate each variable:", latex: isolated.join(" \\\\[8pt] \n") });

    // Step 3: iterative formulation
    const prefixFor = (i) => {
      const d = fmt(A[i][i]);
      return d === "1" ? "" : d === "-1" ? "-" : `\\frac{1}{${d}}`;
    };
    const iterative = [];
    for (let i = 0; i < n; i++) {
      let rhs = `${fmt(B[i])}`;
      for (let j = 0; j < n; j++) {
        if (i !== j) {
          let val = fmt(Math.abs(A[i][j]));
          if (val === "1") val = "";
          const sup = isJacobi ? "^{(k-1)}" : j < i ? "^{(k)}" : "^{(k-1)}";
          rhs += ` ${A[i][j] >= 0 ? "-" : "+"} ${val}${varNames[j]}${sup}`;
        }
      }
      iterative.push(`${varNames[i]}^{(k)} = ${prefixFor(i)} \\left( ${rhs} \\right)`);
    }
    steps.push({ desc: "Step 3: Formulate the iterative equations:", latex: iterative.join(" \\\\[8pt] \n") });

    const header = ["n", ...varNames.slice(0, n), "Error"];

    // Step 4: iterations (first 10 shown in full)
    const step4 = [];
    const initVals = varNames.slice(0, n).map((v, i) => `${v}^{(0)} = ${fmt(x0[i])}`);
    step4.push(`\\begin{aligned} & \\text{Take the initial values } ${initVals.join(", ")} \\text{ and set } k=1 \\text{ for iteration 1.} \\end{aligned}`);

    let prevX = [...x];
    let diverged = false;
    for (let k = 1; k <= maxIter; k++) {
      let maxErr = 0;
      const newX = [...x];
      const iterEqs = [];
      for (let i = 0; i < n; i++) {
        let sum = B[i];
        let rhsFormula = `${fmt(B[i])}`;
        let rhsSubst = `${fmt(B[i])}`;
        for (let j = 0; j < n; j++) {
          if (i === j) continue;
          const usedVal = isJacobi ? prevX[j] : newX[j];
          sum -= A[i][j] * usedVal;
          if (k <= 10) {
            const sign = A[i][j] >= 0 ? "-" : "+";
            let val = fmt(Math.abs(A[i][j]));
            if (val === "1") val = "";
            const sup = isJacobi ? `^{(${k - 1})}` : j < i ? `^{(${k})}` : `^{(${k - 1})}`;
            rhsFormula += ` ${sign} ${val}${varNames[j]}${sup}`;
            let numStr = fmt(usedVal);
            if (numStr.startsWith("-")) numStr = `(${numStr})`;
            rhsSubst += ` ${sign} ${val === "" ? "" : val + " \\times "}${numStr}`;
          }
        }
        const newXi = sum / A[i][i];
        if (k <= 10) {
          const p = prefixFor(i);
          iterEqs.push(`${varNames[i]}^{(${k})} = ${p} \\left( ${rhsFormula} \\right) = ${p} \\left( ${rhsSubst} \\right) = ${fmt(newXi)}`);
        }
        const err = Math.abs(newXi - prevX[i]);
        if (err > maxErr) maxErr = err;
        newX[i] = newXi;
      }

      if (k <= 10) {
        const head = `& \\textcolor{${indigo}}{\\text{Iteration ${k} (putting }} k=${k} \\textcolor{${indigo}}{\\text{):}}`;
        step4.push(`\\begin{aligned} ${head} \\\\[8pt] \n` + iterEqs.map((eq) => "& " + eq).join(" \\\\[8pt] \n") + " \\end{aligned}");
      } else if (k === 11) {
        step4.push("\\text{… further iterations are summarised in the table below.}");
      }

      x = [...newX];
      iterations.push({ n: k, vals: [...x], err: maxErr });

      const match2Dec = newX.every((v, i) => v.toFixed(2) === prevX[i].toFixed(2));
      if (match2Dec || maxErr < tol) break;
      if (!isFinite(maxErr) || maxErr > 1e15) { diverged = true; break; }
      prevX = [...x];
    }

    steps.push({ desc: "Step 4: Iterations", latex: step4 });

    const last = iterations[iterations.length - 1];
    const notConverged = !diverged && iterations.length === maxIter && last && last.err > tol;
    if (diverged) {
      steps.push({ desc: "Note: The method diverged (values grew without bound). This system cannot be solved with this method because the matrix is not diagonally dominant.", latex: "" });
    } else if (notConverged) {
      steps.push({ desc: "Note: The method did not converge within the maximum number of iterations. The matrix may not be diagonally dominant.", latex: "" });
    }

    return {
      roots: x.map((v) => fmt(v)),
      steps,
      method: isJacobi ? "Gauss–Jacobi Iteration" : "Gauss–Seidel Iteration",
      iterations,
      header,
      failed: diverged || notConverged,
    };
  }

  // ------------------------------------------------------------------
  // Rendering
  // ------------------------------------------------------------------
  function renderSteps(steps) {
    stepsWrap.innerHTML = "";
    steps.forEach((step, idx) => {
      const stepDiv = document.createElement("div");
      stepDiv.className = "lin-step";

      const desc = document.createElement("div");
      desc.className = "lin-step-desc";
      const text = step.desc;
      if (text.startsWith("Note:")) {
        stepDiv.classList.add("lin-step--note");
        desc.innerHTML = `<span class="deriv-label deriv-label--warning">Note</span> ${text.substring(5).trim()}`;
      } else if (/^Step [\d.]+:?/.test(text)) {
        desc.innerHTML = text.replace(/^Step ([\d.]+):?/, '<span class="deriv-label">Step $1</span>');
      } else {
        desc.innerHTML = `<span class="deriv-label">Step ${idx + 1}</span> ${text}`;
      }
      stepDiv.appendChild(desc);

      const list = Array.isArray(step.latex) ? step.latex : step.latex ? [step.latex] : [];
      const leftAlign = text.includes("Step 4");
      list.forEach((latex) => {
        const card = document.createElement("div");
        card.className = "math-card";
        try {
          katex.render(latex, card, { displayMode: true, fleqn: leftAlign, throwOnError: false });
        } catch (e) {
          card.textContent = "Could not render this step: " + e.message;
        }
        stepDiv.appendChild(card);
      });
      stepsWrap.appendChild(stepDiv);
    });
  }

  function renderFinal(result, n) {
    if (result.failed || !result.roots || result.roots.length === 0) {
      finalAnswerContainer.hidden = true;
      return;
    }
    finalAnswerContainer.hidden = false;
    const color = hex("--accent", "#0d7a70");
    const parts = result.roots.slice(0, n).map((r, i) => ({ name: varNames[i], r }));
    const latex = n <= 3
      ? parts.map((p) => `${p.name} = \\textcolor{${color}}{${p.r}}`).join(" ,\\quad ")
      : `\\begin{aligned} ${parts.map((p) => `${p.name} &= \\textcolor{${color}}{${p.r}}`).join(" \\\\ ")} \\end{aligned}`;
    try {
      katex.render(latex, finalAnswerBox, { displayMode: true, throwOnError: false });
    } catch (e) {
      finalAnswerBox.textContent = parts.map((p) => `${p.name} = ${p.r}`).join(", ");
    }
  }

  function renderIterationTable(result) {
    iterationTableContainer.hidden = false;
    iterTableHead.innerHTML = "";
    iterTableBody.innerHTML = "";
    result.header.forEach((h) => {
      const th = document.createElement("th");
      th.scope = "col";
      try { katex.render(h, th, { throwOnError: false }); } catch (e) { th.textContent = h; }
      iterTableHead.appendChild(th);
    });
    result.iterations.forEach((row, i) => {
      const tr = document.createElement("tr");
      if (i === result.iterations.length - 1 && !result.failed) tr.className = "is-final";
      const cells = [row.n, ...row.vals.map(fmt), fmt(row.err)];
      cells.forEach((v, ci) => {
        const td = document.createElement("td");
        if (ci === 0) td.className = "cell-index";
        td.textContent = v;
        tr.appendChild(td);
      });
      iterTableBody.appendChild(tr);
    });
  }

  // ------------------------------------------------------------------
  // Solve
  // ------------------------------------------------------------------
  calculateBtn.addEventListener("click", () => {
    NW.hideError(errorMsg);
    const method = methodSelect.value;
    if (!method) {
      NW.showError(errorMsg, "Please choose a method first.");
      methodSelect.focus();
      return;
    }

    const n = parseInt(numVariablesSelect.value, 10);
    const A = [];
    const B = [];
    let blanks = 0;
    const read = (id) => {
      const v = parseFloat(document.getElementById(id).value);
      if (Number.isNaN(v)) { blanks++; return 0; }
      return v;
    };
    for (let i = 0; i < n; i++) {
      const row = [];
      for (let j = 0; j < n; j++) row.push(read(`cell_${i}_${j}`));
      A.push(row);
      B.push(read(`cell_${i}_b`));
    }
    if (blanks === n * (n + 1)) {
      NW.showError(errorMsg, "Enter the coefficients of the system, or press Random example.");
      return;
    }

    NW.setBusy(calculateBtn, true);
    NW.setState("loading", states);

    // Brief pause so the loading state registers before the synchronous solve.
    window.setTimeout(() => {
      let result;
      if (method === "gauss_jordan") {
        result = solveGaussJordan(A, B);
      } else {
        const x0 = varNames.slice(0, n).map((_, j) => {
          const v = parseFloat(document.getElementById(`guess_${j}`).value);
          return Number.isNaN(v) ? 0 : v;
        });
        const tol = parseFloat(document.getElementById("tolerance").value) || 0.0001;
        const mIter = parseInt(document.getElementById("maxIter").value, 10) || 50;
        result = solveIterative(A, B, x0, tol, mIter, method === "jacobi");
      }

      NW.setBusy(calculateBtn, false);

      if (result.error) {
        NW.showError(errorMsg, result.error);
        NW.setState("empty", states);
        return;
      }

      NW.setState("results", states);
      renderSteps(result.steps || []);
      renderFinal(result, n);
      if (ITERATIVE.includes(method)) renderIterationTable(result);
      else iterationTableContainer.hidden = true;
      NW.revealResults(states.results);
    }, NW.prefersReducedMotion() ? 0 : 220);
  });
});
