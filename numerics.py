"""
Numerical integration and initial-value problems (ODEs).

Kept free of Flask so the methods can be used and tested on their own. Every
public solver returns a JSON-ready dict with the answer, the worked steps
(LaTeX), the table of values and the points needed for the plot.
"""

import math
import re

import mpmath
import sympy as sp

MAX_INTERVALS = 1000
MAX_STEPS = 1000
MAX_ROMBERG_LEVELS = 10
WORKED_STEPS = 3  # ODE steps written out in full\\; the rest go in the table


# ----------------------------------------------------------------------
# Expression parser
# ----------------------------------------------------------------------
# A small recursive-descent parser. Input is never passed to eval(), so only
# the names listed here can ever be reached.

FUNCTIONS = {
    "asin": sp.asin, "acos": sp.acos, "atan": sp.atan,
    "sinh": sp.sinh, "cosh": sp.cosh, "tanh": sp.tanh,
    "sin": sp.sin, "cos": sp.cos, "tan": sp.tan,
    "sqrt": sp.sqrt, "exp": sp.exp, "abs": sp.Abs,
    "log10": lambda v: sp.log(v, 10), "log": sp.log, "ln": sp.log,
}
CONSTANTS = {"pi": sp.pi, "e": sp.E}
MAX_LENGTH = 200
MAX_DEPTH = 40


class _Parser:
    def __init__(self, text, variables):
        self.names = {**CONSTANTS, **{v: sp.Symbol(v, real=True) for v in variables}}
        words = sorted([*FUNCTIONS, *self.names], key=len, reverse=True)
        self.token_re = re.compile(
            r"\s*(?:(\d+\.?\d*|\.\d+)|(" + "|".join(words) + r")|(\*\*|[-+*/^()]))"
        )
        self.tokens = self._tokenise(text)
        self.pos = 0
        self.depth = 0

    def _tokenise(self, text):
        tokens, i = [], 0
        text = text.strip().replace("−", "-").replace("×", "*").replace("π", "pi")
        while i < len(text):
            m = self.token_re.match(text, i)
            if not m:
                allowed = ", ".join(n for n in self.names if n not in CONSTANTS)
                hint = f" Use only the variable{'s' if ',' in allowed else ''} {allowed}." if allowed else ""
                raise ValueError(f"Could not understand “{text[i:].strip()[:12]}”.{hint}")
            number, name, op = m.groups()
            if number:
                tokens.append(("num", number))
            elif name:
                tokens.append(("func" if name in FUNCTIONS else "name", name))
            else:
                tokens.append(("op", "^" if op == "**" else op))
            i = m.end()
        return tokens

    def peek(self):
        return self.tokens[self.pos] if self.pos < len(self.tokens) else (None, None)

    def accept(self, op):
        if self.peek() == ("op", op):
            self.pos += 1
            return True
        return False

    def parse(self):
        value = self.sum()
        if self.pos != len(self.tokens):
            raise ValueError(f"Unexpected “{self.peek()[1]}” in the expression.")
        return value

    def sum(self):
        self.depth += 1
        if self.depth > MAX_DEPTH:
            raise ValueError("The expression is nested too deeply.")
        value = self.product()
        while self.peek() in (("op", "+"), ("op", "-")):
            if self.accept("+"):
                value = value + self.product()
            else:
                self.pos += 1
                value = value - self.product()
        self.depth -= 1
        return value

    def product(self):
        value = self.unary()
        while True:
            if self.accept("*"):
                value = value * self.unary()
            elif self.accept("/"):
                divisor = self.unary()
                if divisor == 0:
                    raise ValueError("The expression divides by zero.")
                value = value / divisor
            elif self.peek()[0] in ("num", "name", "func") or self.peek() == ("op", "("):
                value = value * self.power()  # implicit: 2x, x sin(x), (x+1)(x-1)
            else:
                return value

    def unary(self):
        negative = False
        while self.peek() in (("op", "+"), ("op", "-")):
            negative ^= self.peek()[1] == "-"
            self.pos += 1
        value = self.power()
        return -value if negative else value

    def power(self):
        base = self.atom()
        if not self.accept("^"):
            return base
        exponent = self.exponent(base)
        if base.is_number and exponent.is_number and abs(sp.N(exponent)) > 400:
            raise ValueError("The expression contains a power that is too large.")
        return base ** exponent

    def exponent(self, base):
        # Right-associative, with its own sign: 2^-x, x^y^2
        negative = False
        while self.peek() in (("op", "+"), ("op", "-")):
            negative ^= self.peek()[1] == "-"
            self.pos += 1
        value = self.power()
        # e^2x and e^-2x are written to mean e^(2x), as elsewhere in the app.
        if base == sp.E and value.is_Number and self.peek()[0] == "name":
            value = value * self.power()
        return -value if negative else value

    def atom(self):
        kind, text = self.peek()
        if kind is None:
            raise ValueError("The expression is incomplete.")
        self.pos += 1
        if kind == "num":
            return sp.Integer(text) if text.isdigit() else sp.Rational(text.rstrip("."))
        if kind == "name":
            return self.names[text]
        if kind == "func":
            if self.accept("("):
                argument = self.close(self.sum())
            else:  # shorthand: sinx, sin 2x
                argument = self.power()
                while argument.is_number and self.peek()[0] == "name":
                    argument = argument * self.power()
            return FUNCTIONS[text](argument)
        if text == "(":
            return self.close(self.sum())
        raise ValueError(f"Unexpected “{text}” in the expression.")

    def close(self, value):
        if not self.accept(")"):
            raise ValueError("A closing bracket is missing.")
        return value


def parse_expression(text, variables=("x",), label="f(x)"):
    """Parse user input into a SymPy expression in the given variables."""
    text = str(text if text is not None else "").strip()
    if not text:
        raise ValueError(f"Please enter {label}.")
    if len(text) > MAX_LENGTH:
        raise ValueError(f"{label} is too long (maximum {MAX_LENGTH} characters).")
    try:
        expr = _Parser(text, variables).parse()
    except ValueError as e:
        raise ValueError(f"{label}: {e}") from None
    if expr.has(sp.zoo, sp.nan, sp.oo, sp.I):
        raise ValueError(f"{label} is not a real, finite expression.")
    return expr


def parse_number(text, label):
    """Parse a real number\\; constants such as pi/2 are allowed."""
    value = float(parse_expression(text, (), label))
    if not math.isfinite(value):
        raise ValueError(f"{label} must be a finite number.")
    return value


def parse_count(text, label, low, high):
    try:
        value = float(text)
    except (TypeError, ValueError):
        value = math.nan
    if not (math.isfinite(value) and value == int(value) and low <= value <= high):
        raise ValueError(f"{label} must be a whole number from {low} to {high}.")
    return int(value)


def make_function(expr, variables=("x",), name="f"):
    """Compile an expression into a float function with readable errors."""
    raw = sp.lambdify([sp.Symbol(v, real=True) for v in variables], expr, "math")

    def call(*args):
        try:
            value = float(raw(*args))
        except (ZeroDivisionError, ValueError, OverflowError, TypeError):
            value = math.nan
        if not math.isfinite(value):
            at = ", ".join(f"{v} = {a:.6g}" for v, a in zip(variables, args))
            raise ValueError(f"{name}({', '.join(variables)}) is undefined or too large at {at}.")
        return value

    return call


# ----------------------------------------------------------------------
# LaTeX helpers
# ----------------------------------------------------------------------

def num(value):
    """Format a float for LaTeX: up to 6 decimals, or a power of ten."""
    if value == 0:
        return "0"
    if 1e-4 <= abs(value) < 1e7:
        return f"{value:.6f}".rstrip("0").rstrip(".")
    mantissa, exponent = f"{value:.5e}".split("e")
    return f"{mantissa.rstrip('0').rstrip('.')} \\times 10^{{{int(exponent)}}}"


def par(value):
    """Like num(), bracketed when negative so it can follow an operator."""
    return f"({num(value)})" if value < 0 else num(value)


def joined(values):
    """a + b + c, shortened in the middle when there are many terms."""
    terms = [par(v) for v in values]
    if len(terms) > 8:
        terms = terms[:4] + ["\\cdots"] + terms[-2:]
    return " + ".join(terms)


def sample(f, a, b, count=240):
    points = []
    for i in range(count + 1):
        x = a + (b - a) * i / count
        try:
            points.append({"x": x, "y": f(x)})
        except ValueError:
            points.append({"x": x, "y": None})
    return points


# ----------------------------------------------------------------------
# Numerical integration
# ----------------------------------------------------------------------

INTEGRATION_NAMES = {
    "trapezoidal": "Trapezoidal Rule",
    "simpson_13": "Simpson's 1/3 Rule",
    "simpson_38": "Simpson's 3/8 Rule",
    "midpoint": "Midpoint Rule",
    "romberg": "Romberg Integration",
}


def _check_intervals(method, n):
    if method == "simpson_13" and n % 2:
        raise ValueError("Simpson's 1/3 rule needs an even number of subintervals.")
    if method == "simpson_38" and n % 3:
        raise ValueError("Simpson's 3/8 rule needs a number of subintervals divisible by 3.")


def _weights(method, n):
    if method == "trapezoidal":
        return [1 if i in (0, n) else 2 for i in range(n + 1)]
    if method == "simpson_13":
        return [1 if i in (0, n) else 4 if i % 2 else 2 for i in range(n + 1)]
    if method == "simpson_38":
        return [1 if i in (0, n) else 2 if i % 3 == 0 else 3 for i in range(n + 1)]
    return [1] * n  # midpoint


def _factor(method, h):
    return {"trapezoidal": h / 2, "simpson_13": h / 3, "simpson_38": 3 * h / 8, "midpoint": h}[method]


def _nodes(method, a, b, n):
    h = (b - a) / n
    if method == "midpoint":
        return [a + (i + 0.5) * h for i in range(n)]
    return [a + i * h for i in range(n)] + [b]


def quadrature(method, f, a, b, n):
    """Composite rule: returns (value, nodes, function values, weights)."""
    _check_intervals(method, n)
    xs = _nodes(method, a, b, n)
    ys = [f(x) for x in xs]
    ws = _weights(method, n)
    value = _factor(method, (b - a) / n) * math.fsum(w * y for w, y in zip(ws, ys))
    return value, xs, ys, ws


def romberg(f, a, b, levels):
    """Romberg table: R[i][0] uses 2^i trapezoids\\; each column extrapolates."""
    table = [[(b - a) / 2 * (f(a) + f(b))]]
    for i in range(1, levels):
        n = 2 ** i
        h = (b - a) / n
        new = math.fsum(f(a + k * h) for k in range(1, n, 2))
        row = [table[i - 1][0] / 2 + h * new]
        for j in range(1, i + 1):
            row.append(row[j - 1] + (row[j - 1] - table[i - 1][j - 1]) / (4 ** j - 1))
        table.append(row)
    return table


def reference_integral(expr, a, b):
    """High-precision value to compare against, or None if it is not reliable."""
    g = sp.lambdify(sp.Symbol("x", real=True), expr, "mpmath")
    try:
        with mpmath.workdps(20):
            value, error = mpmath.quad(g, mpmath.linspace(a, b, 9), error=True, maxdegree=6)
            if mpmath.im(value) != 0 or not mpmath.isfinite(value):
                return None
            if error > 1e-9 * max(1, abs(value)):
                return None
            return float(mpmath.re(value))
    except Exception:
        return None


def _approximation_outline(method, xs, ys, a, b, n):
    """Polyline tracing the shape whose area the rule actually computes."""
    if method == "midpoint":
        h = (b - a) / n
        points = []
        for i, y in enumerate(ys):
            points += [(a + i * h, 0), (a + i * h, y), (a + (i + 1) * h, y), (a + (i + 1) * h, 0)]
    elif method in ("simpson_13", "simpson_38"):
        degree = 2 if method == "simpson_13" else 3
        detail = max(2, min(12, 600 // n))
        points = []
        for s in range(0, n, degree):
            px, py = xs[s:s + degree + 1], ys[s:s + degree + 1]
            for k in range(detail * degree + 1):
                t = k / detail  # position in units of h within this panel
                y = sum(
                    py[i] * math.prod((t - j) / (i - j) for j in range(degree + 1) if j != i)
                    for i in range(degree + 1)
                )
                points.append((px[0] + (px[-1] - px[0]) * t / degree, y))
    else:
        points = list(zip(xs, ys))
    return [{"x": x, "y": y} for x, y in points]


def _composite_steps(method, expr, a, b, n, value, ys):
    h = (b - a) / n
    total = math.fsum(ys)
    f_tex = sp.latex(expr)
    steps = [{
        "text": "Find the width of each subinterval",
        "math": [f"h = \\frac{{b - a}}{{n}} = \\frac{{{num(b)} - {par(a)}}}{{{n}}} = {num(h)}"],
    }, {
        "text": "Evaluate the function at the midpoint of each subinterval" if method == "midpoint"
                else "Evaluate the function at each node (full table below)",
        "math": [
            (f"f(x) = {f_tex}, \\quad \\bar{{x}}_i = a + \\left(i - \\tfrac{{1}}{{2}}\\right)h" if method == "midpoint"
             else f"f(x) = {f_tex}, \\quad x_i = a + ih, \\quad y_i = f(x_i)")
        ],
    }]

    if method == "midpoint":
        formula = "I \\approx h \\left[ f(\\bar{x}_1) + f(\\bar{x}_2) + \\cdots + f(\\bar{x}_n) \\right]"
        groups = [f"= {num(h)} \\left[ {joined(ys)} \\right]", f"= {num(h)} \\times {par(total)}"]
    else:
        ends = f"({par(ys[0])} + {par(ys[-1])})"
        end_sum = ys[0] + ys[-1]
        inner = range(1, n)
        if method == "trapezoidal":
            formula = "I \\approx \\frac{h}{2} \\left[ (y_0 + y_n) + 2 (y_1 + y_2 + \\cdots + y_{n-1}) \\right]"
            lead, parts = f"\\frac{{{num(h)}}}{{2}}", [(2, [ys[i] for i in inner])]
        elif method == "simpson_13":
            formula = ("I \\approx \\frac{h}{3} \\left[ (y_0 + y_n) + 4 (y_1 + y_3 + \\cdots + y_{n-1})"
                       " + 2 (y_2 + y_4 + \\cdots + y_{n-2}) \\right]")
            lead = f"\\frac{{{num(h)}}}{{3}}"
            parts = [(4, [ys[i] for i in inner if i % 2]), (2, [ys[i] for i in inner if i % 2 == 0])]
        else:
            formula = ("I \\approx \\frac{3h}{8} \\left[ (y_0 + y_n) + 3 (y_1 + y_2 + y_4 + y_5 + \\cdots + y_{n-1})"
                       " + 2 (y_3 + y_6 + \\cdots + y_{n-3}) \\right]")
            lead = f"\\frac{{3 \\times {par(h)}}}{{8}}"
            parts = [(3, [ys[i] for i in inner if i % 3]), (2, [ys[i] for i in inner if i % 3 == 0])]
        parts = [(w, v) for w, v in parts if v]
        groups = [
            f"= {lead} \\left[ {ends}" + "".join(f" + {w} ({joined(v)})" for w, v in parts) + " \\right]",
            f"= {lead} \\left[ {par(end_sum)}"
            + "".join(f" + {w} \\times {par(math.fsum(v))}" for w, v in parts) + " \\right]",
        ]
    steps.append({"text": f"Apply {'the ' if method in ('trapezoidal', 'midpoint') else ''}{INTEGRATION_NAMES[method].replace('Rule', 'rule')}", "math": [formula]})
    steps.append({"text": "Substitute the values", "math": groups + [f"\\therefore I \\approx {num(value)}"]})
    return steps


def _romberg_steps(f, a, b, table):
    levels = len(table)
    first = [f"R_{{1,1}} = \\frac{{b-a}}{{2}} \\left[ f(a) + f(b) \\right] = "
             f"\\frac{{{num(b - a)}}}{{2}} \\left[ {par(f(a))} + {par(f(b))} \\right] = {num(table[0][0])}"]
    for i in range(1, min(levels, 4)):
        first.append(f"R_{{{i + 1},1}} = {num(table[i][0])} \\quad (n = {2 ** i})")
    steps = [{
        "text": "First column: trapezoidal estimates, doubling the number of subintervals each time",
        "math": first,
    }]
    if levels > 1:
        worked = []
        for i in range(1, min(levels, 4)):
            for j in range(1, i + 1):
                p, q, d = table[i][j - 1], table[i - 1][j - 1], 4 ** j - 1
                worked.append(f"R_{{{i + 1},{j + 1}}} = {num(p)} + \\frac{{{num(p)} - {par(q)}}}{{{d}}} = {num(table[i][j])}")
        steps.append({
            "text": "Richardson extrapolation fills in the remaining columns",
            "math": ["R_{i,j} = R_{i,j-1} + \\frac{R_{i,j-1} - R_{i-1,j-1}}{4^{\\,j-1} - 1}"] + worked,
        })
    steps.append({
        "text": "The last diagonal entry is the best estimate",
        "math": [f"\\therefore I \\approx R_{{{levels},{levels}}} = {num(table[-1][-1])}"],
    })
    return steps


def solve_integral(method, function, a, b, n=None, levels=None):
    if method not in INTEGRATION_NAMES:
        raise ValueError("Unknown integration method.")
    expr = parse_expression(function)
    a, b = parse_number(a, "Lower limit a"), parse_number(b, "Upper limit b")
    if a == b:
        raise ValueError("The limits a and b must be different.")
    f = make_function(expr)

    if method == "romberg":
        levels = parse_count(levels, "Romberg levels", 2, MAX_ROMBERG_LEVELS)
        n = 2 ** (levels - 1)
        table = romberg(f, a, b, levels)
        value = table[-1][-1]
        _, xs, ys, _ = quadrature("trapezoidal", f, a, b, n)
        steps = _romberg_steps(f, a, b, table)
        headers = ["n"] + [f"R_{{i,{j + 1}}}" for j in range(levels)]
        rows = [[2 ** i] + row + [None] * (levels - len(row)) for i, row in enumerate(table)]
    else:
        n = parse_count(n, "The number of subintervals n", 1, MAX_INTERVALS)
        value, xs, ys, ws = quadrature(method, f, a, b, n)
        steps = _composite_steps(method, expr, a, b, n, value, ys)
        first = 1 if method == "midpoint" else 0
        node = "\\bar{x}_i" if method == "midpoint" else "x_i"
        headers = ["i", node, f"f({node})", "\\text{weight } w_i", f"w_i \\, f({node})"]
        rows = [[i + first, x, y, w, w * y] for i, (x, y, w) in enumerate(zip(xs, ys, ws))]

    exact = reference_integral(expr, a, b)
    comparison = []
    for key, name in INTEGRATION_NAMES.items():
        entry = {"method": key, "name": name, "value": None, "error": None, "note": None}
        try:
            if key == method:
                entry["value"] = value
            elif key == "romberg":
                # Same cost or less: the largest power of two not above n.
                k = min(MAX_ROMBERG_LEVELS, int(math.log2(n)) + 1)
                entry["value"] = romberg(f, a, b, k)[-1][-1]
                entry["note"] = f"{2 ** (k - 1)} subintervals"
            else:
                entry["value"] = quadrature(key, f, a, b, n)[0]
        except ValueError as e:
            entry["note"] = ("needs even n" if key == "simpson_13" and n % 2
                             else "needs n divisible by 3" if key == "simpson_38" and n % 3 else str(e))
        if exact is not None and entry["value"] is not None:
            entry["error"] = abs(entry["value"] - exact)
        comparison.append(entry)

    return {
        "method": method,
        "method_name": INTEGRATION_NAMES[method],
        "integral_latex": f"\\int_{{{num(a)}}}^{{{num(b)}}} {sp.latex(expr)} \\, dx",
        "value": value,
        "n": n,
        "h": (b - a) / n,
        "exact": exact,
        "error": abs(value - exact) if exact is not None else None,
        "steps": steps,
        "table": {"headers": headers, "rows": rows},
        "comparison": comparison,
        "curve": sample(f, a, b),
        "outline": _approximation_outline(method, xs, ys, a, b, n),
        "nodes": [{"x": x, "y": y} for x, y in zip(xs, ys)],
    }


# ----------------------------------------------------------------------
# Ordinary differential equations: y' = f(x, y), y(x0) = y0
# ----------------------------------------------------------------------

ODE_NAMES = {
    "euler": "Euler's Method",
    "heun": "Heun's Method (Modified Euler)",
    "rk4": "Runge–Kutta 4th Order",
}
ODE_HEADERS = {
    "euler": ["n", "x_n", "y_n", "f(x_n, y_n)", "y_{n+1}"],
    "heun": ["n", "x_n", "y_n", "k_1", "k_2", "y_{n+1}"],
    "rk4": ["n", "x_n", "y_n", "k_1", "k_2", "k_3", "k_4", "y_{n+1}"],
}
ODE_FORMULAS = {
    "euler": ["y_{n+1} = y_n + h \\, f(x_n, y_n)"],
    "heun": [
        "k_1 = h \\, f(x_n, y_n), \\quad k_2 = h \\, f(x_n + h, \\; y_n + k_1)",
        "y_{n+1} = y_n + \\tfrac{1}{2} (k_1 + k_2)",
    ],
    "rk4": [
        "k_1 = h \\, f(x_n, y_n), \\quad k_2 = h \\, f\\left(x_n + \\tfrac{h}{2}, \\; y_n + \\tfrac{k_1}{2}\\right)",
        "k_3 = h \\, f\\left(x_n + \\tfrac{h}{2}, \\; y_n + \\tfrac{k_2}{2}\\right), \\quad k_4 = h \\, f(x_n + h, \\; y_n + k_3)",
        "y_{n+1} = y_n + \\tfrac{1}{6} (k_1 + 2k_2 + 2k_3 + k_4)",
    ],
}


def ode_step(method, f, x, y, h):
    """One step: returns (slopes shown in the table, next y)."""
    if method == "euler":
        slope = f(x, y)
        return [slope], y + h * slope
    k1 = h * f(x, y)
    if method == "heun":
        k2 = h * f(x + h, y + k1)
        return [k1, k2], y + (k1 + k2) / 2
    k2 = h * f(x + h / 2, y + k1 / 2)
    k3 = h * f(x + h / 2, y + k2 / 2)
    k4 = h * f(x + h, y + k3)
    return [k1, k2, k3, k4], y + (k1 + 2 * k2 + 2 * k3 + k4) / 6


def integrate_ode(method, f, x0, y0, h, count):
    """Returns (rows of [n, x, y, slopes..., next y], solution points)."""
    rows, points, y = [], [(x0, y0)], y0
    for i in range(count):
        x = x0 + i * h
        slopes, y_next = ode_step(method, f, x, y, h)
        if not math.isfinite(y_next) or abs(y_next) > 1e100:
            raise ValueError(f"The solution grows without bound near x = {x:.6g}. Try a smaller step or range.")
        rows.append([i, x, y, *slopes, y_next])
        y = y_next
        points.append((x0 + (i + 1) * h, y))
    return rows, points


def _worked_step(method, row, h):
    i, x, y, *slopes, y_next = row
    lead = f"y_{{{i + 1}}} = {num(y)}"
    if method == "euler":
        return [
            f"f({num(x)}, \\; {num(y)}) = {num(slopes[0])}",
            f"{lead} + {par(h)} \\times {par(slopes[0])} = {num(y_next)}",
        ]
    k = slopes
    lines = [f"k_1 = {num(h)} \\, f({num(x)}, \\; {num(y)}) = {num(k[0])}"]
    if method == "heun":
        lines.append(f"k_2 = {num(h)} \\, f({num(x + h)}, \\; {num(y + k[0])}) = {num(k[1])}")
        lines.append(f"{lead} + \\tfrac{{1}}{{2}} \\left( {num(k[0])} + {par(k[1])} \\right) = {num(y_next)}")
        return lines
    lines.append(f"k_2 = {num(h)} \\, f({num(x + h / 2)}, \\; {num(y + k[0] / 2)}) = {num(k[1])}")
    lines.append(f"k_3 = {num(h)} \\, f({num(x + h / 2)}, \\; {num(y + k[1] / 2)}) = {num(k[2])}")
    lines.append(f"k_4 = {num(h)} \\, f({num(x + h)}, \\; {num(y + k[2])}) = {num(k[3])}")
    lines.append(f"{lead} + \\tfrac{{1}}{{6}} \\left( {num(k[0])} + 2 \\times {par(k[1])}"
                 f" + 2 \\times {par(k[2])} + {par(k[3])} \\right) = {num(y_next)}")
    return lines


def solve_ode(method, function, x0, y0, x_end, h, exact=None):
    if method not in ODE_NAMES:
        raise ValueError("Unknown ODE method.")
    expr = parse_expression(function, ("x", "y"), "f(x, y)")
    x0, y0 = parse_number(x0, "Initial x₀"), parse_number(y0, "Initial y₀")
    x_end, h = parse_number(x_end, "Target x"), parse_number(h, "Step size h")
    if x_end == x0:
        raise ValueError("Target x must be different from x₀.")
    if h <= 0:
        raise ValueError("Step size h must be greater than 0.")
    ratio = abs(x_end - x0) / h
    if ratio > MAX_STEPS + 0.5:
        raise ValueError(f"That needs more than {MAX_STEPS} steps. Use a larger step size h.")
    count = round(ratio)
    if count < 1 or abs(ratio - count) > 1e-6 * max(1, ratio):
        raise ValueError("Step size h must divide the distance from x₀ to the target x into whole steps.")
    h = (x_end - x0) / count  # signed, and free of rounding drift

    f = make_function(expr, ("x", "y"))
    rows, points = integrate_ode(method, f, x0, y0, h, count)

    g = None
    if exact is not None and str(exact).strip():
        exact_expr = parse_expression(exact, ("x",), "The exact solution y(x)")
        g = make_function(exact_expr, name="y")
        if abs(g(x0) - y0) > 1e-4 * max(1, abs(y0)):
            raise ValueError(f"The exact solution gives y(x₀) = {g(x0):.6g}, but y₀ is {y0:.6g}. Check that they match.")

    steps = [{
        "text": "Write down the problem and the number of steps",
        "math": [
            f"\\frac{{dy}}{{dx}} = {sp.latex(expr)}, \\quad y({num(x0)}) = {num(y0)}",
            f"\\text{{steps}} = \\frac{{{num(x_end)} - {par(x0)}}}{{{par(h)}}} = {count}",
        ],
    }, {"text": f"Formula: {ODE_NAMES[method]}", "math": ODE_FORMULAS[method]}]
    for row in rows[:WORKED_STEPS]:
        steps.append({
            "text": f"Iteration {row[0] + 1}: from x = {row[1]:.6g} to x = {row[1] + h:.6g}",
            "math": _worked_step(method, row, h),
        })
    if count > WORKED_STEPS:
        steps.append({"text": "The remaining iterations repeat the same process and are listed in the table below", "math": []})

    value = points[-1][1]
    exact_end = g(x_end) if g else None
    headers = list(ODE_HEADERS[method])
    if g:
        headers += ["y(x_{n+1})", "|\\text{error}|"]
        for row in rows:
            true = g(row[1] + h)
            row += [true, abs(true - row[-1])]

    comparison = []
    for key, name in ODE_NAMES.items():
        entry = {"method": key, "name": name, "value": None, "error": None, "note": None}
        try:
            entry["value"] = value if key == method else integrate_ode(key, f, x0, y0, h, count)[1][-1][1]
            if g:
                entry["error"] = abs(entry["value"] - exact_end)
        except ValueError as e:
            entry["note"] = str(e)
        comparison.append(entry)

    return {
        "method": method,
        "method_name": ODE_NAMES[method],
        "value": value,
        "x_end": x_end,
        "h": h,
        "n": count,
        "exact": exact_end,
        "error": abs(value - exact_end) if g else None,
        "steps": steps,
        "table": {"headers": headers, "rows": rows},
        "comparison": comparison,
        "points": [{"x": x, "y": y} for x, y in points],
        "curve": sample(g, x0, x_end) if g else None,
    }
