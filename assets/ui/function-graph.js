/**
 * @fileoverview Multi-subject safe math expression parser, smart auto-detector across
 * Toán (2D/3D/contour), Vật lí (t, V, auto period/amplitude), Hóa học, Sinh học,
 * Địa lí / GDKT&PL / Thống kê (Bar/Line/Pie SVG charts).
 * Zero eval() / zero new Function() — pure recursive-descent AST evaluator.
 */

import { esc } from './core.js';

const MATH_FUNCS = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  cot: x => 1 / Math.tan(x),
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  sqrt: x => (x < 0 ? NaN : Math.sqrt(x)),
  cbrt: Math.cbrt,
  abs: Math.abs,
  ln: x => (x <= 0 ? NaN : Math.log(x)),
  lg: x => (x <= 0 ? NaN : Math.log10(x)),
  log: x => (x <= 0 ? NaN : Math.log10(x)),
  log2: x => (x <= 0 ? NaN : Math.log2(x)),
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
};

const MATH_CONSTS = {
  pi: Math.PI,
  e: Math.E,
};

const CURVE_COLORS = ['#0f4c81', '#b91c1c', '#15803d', '#7c3aed', '#b45309'];
const CHART_COLORS = ['#0f4c81', '#2b7bba', '#16806c', '#d97706', '#c2410c', '#6d28d9', '#475569', '#0e7490'];

export function classifySubjectFamily(subject = '') {
  const s = String(subject || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();
  if (!s) return 'general';
  if (/toan|giai tich|dai so|hinh hoc/.test(s)) return 'math';
  if (/vat li|vat ly|co hoc|dien hoc/.test(s)) return 'physics';
  if (/hoa/.test(s)) return 'chemistry';
  if (/sinh/.test(s)) return 'biology';
  if (/dia li|dia ly/.test(s)) return 'geography';
  if (/gdkt|kinh te|cong dan|thong ke/.test(s)) return 'economics';
  if (/ngu van|van hoc|lich su|tieng anh|ngoai ngu|anh van/.test(s)) return 'humanities';
  return 'general';
}

function readBraced(str, startIdx) {
  if (str[startIdx] !== '{') return null;
  let depth = 0;
  for (let i = startIdx; i < str.length; i++) {
    if (str[i] === '{') depth++;
    else if (str[i] === '}') {
      depth--;
      if (depth === 0) return { content: str.slice(startIdx + 1, i), end: i + 1 };
    }
  }
  return null;
}

function replaceLatexFracs(input) {
  let s = input;
  const re = /\\(?:d|t)?frac\s*/g;
  for (let guard = 0; guard < 24; guard++) {
    re.lastIndex = 0;
    const m = re.exec(s);
    if (!m) break;
    const afterCmd = m.index + m[0].length;
    const num = readBraced(s, afterCmd);
    if (!num) break;
    let nextPos = num.end;
    while (nextPos < s.length && /\s/.test(s[nextPos])) nextPos++;
    const den = readBraced(s, nextPos);
    if (!den) break;
    s = s.slice(0, m.index) + `((${num.content})/(${den.content}))` + s.slice(den.end);
  }
  return s;
}

function replaceLatexSqrt(input) {
  let s = input;
  const re = /\\sqrt\s*(?:\[([^\]]+)\])?\s*/g;
  for (let guard = 0; guard < 24; guard++) {
    re.lastIndex = 0;
    const m = re.exec(s);
    if (!m) break;
    const afterCmd = m.index + m[0].length;
    const body = readBraced(s, afterCmd);
    if (!body) break;
    const rootOrder = m[1] ? m[1].trim() : '';
    const repl = rootOrder
      ? (rootOrder === '3' ? `cbrt(${body.content})` : `((${body.content})^(1/(${rootOrder})))`)
      : `sqrt(${body.content})`;
    s = s.slice(0, m.index) + repl + s.slice(body.end);
  }
  return s;
}

function replaceBracedPowers(input) {
  let s = input;
  for (let guard = 0; guard < 40; guard++) {
    const idx = s.indexOf('^{');
    if (idx === -1) break;
    const blk = readBraced(s, idx + 1);
    if (!blk) break;
    s = s.slice(0, idx) + `^(${blk.content})` + s.slice(blk.end);
  }
  return s;
}

function replaceLogBase(input) {
  // \log_2(x) or \log_{10}(x) -> (ln(x)/ln(base))
  let s = input.replace(/\\log_\{([^}]+)\}\s*\(([^()]+)\)/g, '(ln($2)/ln($1))');
  s = s.replace(/\\log_(\d+)\s*\(([^()]+)\)/g, '(ln($2)/ln($1))');
  s = s.replace(/\\log_(\d+)\s*([a-zA-Z])\b/g, '(ln($2)/ln($1))');
  return s;
}

export function normalizeLatexExpression(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  s = replaceLogBase(s);
  s = s
    .replace(/\$\$/g, '')
    .replace(/\$/g, '')
    .replace(/\\(?:left|right|big|Big|bigg|Bigg|displaystyle|textstyle|quad|qquad|,|;|!|:)/g, ' ')
    .replace(/\\cdot|\\times|×|·/g, '*')
    .replace(/\\div|÷/g, '/')
    .replace(/[−–—]/g, '-')
    .replace(/π/g, 'pi')
    .replace(/\\pi\b/g, 'pi')
    .replace(/\\(sin|cos|tan|cot|asin|acos|atan|sinh|cosh|tanh|ln|lg|log|exp|sqrt|abs)\b/g, '$1')
    .replace(/\\lvert/g, '|')
    .replace(/\\rvert/g, '|')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/⁴/g, '^4')
    .replace(/¹/g, '^1')
    .replace(/(\d),(\d)/g, '$1.$2');

function replaceAbsBars(expr) {
  if (!expr.includes('|')) return expr;
  let out = '';
  let depth = 0;
  const prevNonSpace = idx => {
    for (let k = idx - 1; k >= 0; k--) {
      if (!/\s/.test(expr[k])) return expr[k];
    }
    return '';
  };
  const nextNonSpace = idx => {
    for (let k = idx + 1; k < expr.length; k++) {
      if (!/\s/.test(expr[k])) return expr[k];
    }
    return '';
  };
  for (let i = 0; i < expr.length; i++) {
    if (expr[i] !== '|') {
      out += expr[i];
      continue;
    }
    const prev = prevNonSpace(i);
    const next = nextNonSpace(i);
    const prevIsOp = !prev || /[+\-*/^(,=]/.test(prev);
    const nextIsClose = !next || /[+\-*/^),=]/.test(next);
    const openNow = depth === 0 || prevIsOp || (!nextIsClose && /[0-9a-zA-Z(]/.test(next) && /[0-9a-zA-Z)]/.test(prev));
    if (openNow) {
      if (prev && /[0-9a-zA-Z)]/.test(prev)) out += '*';
      out += 'abs(';
      depth += 1;
    } else {
      out += ')';
      depth -= 1;
    }
  }
  while (depth > 0) {
    out += ')';
    depth -= 1;
  }
  return out;
}

  s = replaceLatexFracs(s);
  s = replaceLatexSqrt(s);
  s = replaceBracedPowers(s);

  // Convert trig powers like sin^2(x), sin^(2)(x), or sin^2 x -> (sin(x))^2
  s = s.replace(/\b(sin|cos|tan|cot)\^\(?(\d+)\)?\s*\(([^()]+)\)/g, '($1($3))^$2');
  s = s.replace(/\b(sin|cos|tan|cot)\^\(?(\d+)\)?\s*([a-zA-Z])\b/g, '($1($3))^$2');

  // Convert function calls without parens like sin x, cos 2x, ln x -> sin(x), cos(2*x), ln(x)
  s = s.replace(/\b(sin|cos|tan|cot|ln|lg|log|exp|sqrt|abs)\s+([0-9.]*[a-zA-Z](?:\^[0-9]+)?)/g, '$1($2)');

  // Convert simple and nested |expr| -> abs(expr), e.g. |x^2 - 2|x| - 3|
  s = replaceAbsBars(s);

  s = s.replace(/[{}]/g, m => (m === '{' ? '(' : ')'));
  s = s.replace(/[.,;:\s]+$/g, '').trim();
  return s;
}

function tokenizeMath(expr, allowedVars) {
  const s = normalizeLatexExpression(expr);
  if (!s) throw Error('Biểu thức hàm số đang trống.');
  if (s.length > 320) throw Error('Biểu thức hàm số quá dài (tối đa 320 ký tự).');

  const rawTokens = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      let dots = 0;
      while (j < s.length && /[0-9.]/.test(s[j])) {
        if (s[j] === '.') dots++;
        j++;
      }
      if (dots > 1) throw Error('Số thập phân trong biểu thức chưa hợp lệ.');
      const val = Number(s.slice(i, j));
      if (!Number.isFinite(val)) throw Error('Số trong biểu thức chưa hợp lệ.');
      rawTokens.push({ type: 'num', value: val });
      i = j;
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let j = i;
      while (j < s.length && /[a-zA-Z0-9]/.test(s[j])) j++;
      const word = s.slice(i, j);
      const low = word.toLowerCase();
      if (low in MATH_FUNCS) {
        rawTokens.push({ type: 'fn', name: low });
      } else if (low in MATH_CONSTS) {
        rawTokens.push({ type: 'num', value: MATH_CONSTS[low] });
      } else if (allowedVars.has(low)) {
        rawTokens.push({ type: 'var', name: low });
      } else {
        // Split implicit product like "xy", "pit", "2pit" -> pi * t
        let ok = true;
        const pieces = [];
        let k = 0;
        while (k < low.length) {
          if (low.startsWith('pi', k)) {
            pieces.push({ type: 'num', value: Math.PI });
            k += 2;
            continue;
          }
          const c = low[k];
          if (allowedVars.has(c)) {
            pieces.push({ type: 'var', name: c });
            k += 1;
          } else if (c in MATH_CONSTS) {
            pieces.push({ type: 'num', value: MATH_CONSTS[c] });
            k += 1;
          } else {
            ok = false;
            break;
          }
        }
        if (!ok || !pieces.length) {
          throw Error(`Biến hoặc hàm "${word}" chưa hỗ trợ trong đồ thị.`);
        }
        for (const p of pieces) rawTokens.push(p);
      }
      i = j;
      continue;
    }
    if ('+-*/^()'.includes(ch)) {
      rawTokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    throw Error(`Ký tự "${ch}" không hợp lệ trong biểu thức hàm số.`);
  }

  const tokens = [];
  const isValueEnd = t => t && (t.type === 'num' || t.type === 'var' || (t.type === 'op' && t.value === ')'));
  const isValueStart = t => t && (t.type === 'num' || t.type === 'var' || t.type === 'fn' || (t.type === 'op' && t.value === '('));
  for (let k = 0; k < rawTokens.length; k++) {
    const cur = rawTokens[k];
    const prev = tokens[tokens.length - 1];
    if (isValueEnd(prev) && isValueStart(cur)) {
      tokens.push({ type: 'op', value: '*' });
    }
    tokens.push(cur);
  }
  return tokens;
}

export function compileMathExpr(expr, vars = ['x']) {
  const allowed = new Set(vars.map(v => String(v).toLowerCase()));
  const tokens = tokenizeMath(expr, allowed);
  let pos = 0;

  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function parseExpression() {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseTerm();
      const l = left;
      const r = right;
      left = op === '+' ? env => l(env) + r(env) : env => l(env) - r(env);
    }
    return left;
  }

  function parseTerm() {
    let left = parseUnary();
    while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const right = parseUnary();
      const l = left;
      const r = right;
      left = op === '*' ? env => l(env) * r(env) : env => l(env) / r(env);
    }
    return left;
  }

  function parseUnary() {
    if (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const inner = parseUnary();
      return op === '-' ? env => -inner(env) : inner;
    }
    return parsePower();
  }

  function parsePower() {
    const base = parsePrimary();
    if (peek()?.type === 'op' && peek().value === '^') {
      consume();
      const exp = parseUnary();
      return env => {
        const b = base(env);
        const e = exp(env);
        if (!Number.isFinite(b) || !Number.isFinite(e)) return NaN;
        if (b < 0 && !Number.isInteger(e)) {
          for (const q of [3, 5, 7]) {
            const p = Math.round(e * q);
            if (Math.abs(e * q - p) < 1e-9) {
              const mag = Math.pow(-b, e);
              return Math.abs(p) % 2 === 1 ? -mag : mag;
            }
          }
          return NaN;
        }
        return Math.pow(b, e);
      };
    }
    return base;
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) throw Error('Biểu thức kết thúc thiếu toán hạng.');
    if (tok.type === 'num') {
      consume();
      const v = tok.value;
      return () => v;
    }
    if (tok.type === 'var') {
      consume();
      const name = tok.name;
      return env => env[name];
    }
    if (tok.type === 'fn') {
      consume();
      const fn = MATH_FUNCS[tok.name];
      if (peek()?.type === 'op' && peek().value === '(') {
        consume();
        const arg = parseExpression();
        if (peek()?.type !== 'op' || peek().value !== ')') {
          throw Error(`Thiếu dấu đóng ngoặc cho hàm ${tok.name}(...).`);
        }
        consume();
        return env => fn(arg(env));
      }
      const arg = parseUnary();
      return env => fn(arg(env));
    }
    if (tok.type === 'op' && tok.value === '(') {
      consume();
      const inner = parseExpression();
      if (peek()?.type !== 'op' || peek().value !== ')') {
        throw Error('Thiếu dấu đóng ngoặc ")" trong biểu thức.');
      }
      consume();
      return inner;
    }
    throw Error('Cú pháp biểu thức hàm số chưa hợp lệ.');
  }

  const evaluator = parseExpression();
  if (pos < tokens.length) {
    throw Error('Biểu thức có ký tự dư chưa hiểu được.');
  }
  return evaluator;
}

/**
 * Guard against false-positive LHS matches inside algebraic/differential equations such as:
 *   y' + \frac{2}{x}y = x^2   (before 'y' is '}')
 *   x + y = 2x + 1            (before 'y' is '+ ')
 *   2y = x^2                  (before 'y' is '2')
 *   C_xH_yO_z                 (before 'z' is '_')
 */
function hasCleanEquationLHS(text, matchIndex) {
  let j = matchIndex - 1;
  while (j >= 0 && /\s/.test(text[j])) j--;
  if (j < 0) return true;
  const prev = text[j];
  if ('+-*/^_}])=\'`\\'.includes(prev)) return false;
  if (/[0-9]/.test(prev)) return false;
  // Reject if immediately preceded by a LaTeX math symbol/letter without separator
  if (j === matchIndex - 1 && /[a-zA-Z]/.test(prev)) return false;
  return true;
}

function cleanDetectedRHS(raw) {
  let rhs = String(raw || '').trim();
  // Cut at parenthesized units like "(cm)" or "(V; t tính bằng s)"
  rhs = rhs.replace(/\s*\(\s*(?:cm|mm|m|km|m\/s|cm\/s|V|A|mA|W|J|Pa|atm|mol|g|kg|s|phút|giờ|°C|K|t\s+tính|x\s+tính)[^)]*\)/gi, '').trim();
  // Cut at Vietnamese prose words or sentence terminators
  rhs = rhs.split(/(?:\s+(?:với|khi|tại|trên|và|hoặc|có|đạt|là|bằng|cắt|tìm|xét|khảo|biết|cho|sao|thỏa|thuộc|trong\s+đó|tính)\b|[;!?]|\.(?:\s|$))/i)[0].trim();
  rhs = rhs.replace(/[\s,.:$]+$/g, '').trim();
  let depth = 0;
  let cutAt = rhs.length;
  for (let i = 0; i < rhs.length; i++) {
    if (rhs[i] === '(' || rhs[i] === '{') depth++;
    else if (rhs[i] === ')' || rhs[i] === '}') {
      depth--;
      if (depth < 0) { cutAt = i; break; }
    }
  }
  return rhs.slice(0, cutAt).trim();
}

function findParameterValue(text, param = 'm') {
  const m = String(text || '').match(new RegExp(`(?:khi|với)\\s*\\$?\\s*${param}\\s*=\\s*(-?\\d+(?:[.,]\\d+)?)`, 'i'));
  if (!m) return null;
  const val = Number(m[1].replace(',', '.'));
  return Number.isFinite(val) ? val : null;
}

function substituteParam(expr, param, value) {
  if (value === null || value === undefined) return expr;
  const rep = value < 0 ? `(${value})` : String(value);
  let out = String(expr || '');
  out = out.replace(new RegExp(`(\\d)${param}(?=[xytvXYTV]|[^a-zA-Z]|$)`, 'g'), (match, d, offset, full) => {
    const after = full[offset + match.length] || '';
    return /[xytvXYTV(]/.test(after) ? `${d}*${rep}*` : `${d}*${rep}`;
  });
  out = out.replace(new RegExp(`(?<![a-zA-Z])${param}(?=[xytvXYTV]|[^a-zA-Z]|$)`, 'g'), (match, offset, full) => {
    const after = full[offset + match.length] || '';
    return /[xytvXYTV(]/.test(after) ? `${rep}*` : rep;
  });
  return out;
}

function detectOscillationPeriod(expr, varName = 't') {
  // Match sin(omega * t ...) or cos(omega * t ...) to auto-frame 2 clean periods!
  const norm = normalizeLatexExpression(expr);
  const re = new RegExp(`(?:cos|sin)\\s*\\(\\s*([^()]*?)\\*?\\b${varName}\\b`, 'i');
  const m = norm.match(re);
  if (!m) return null;
  const coefStr = m[1].replace(/[*\s]+$/g, '').trim() || '1';
  try {
    const omega = Math.abs(compileMathExpr(coefStr, [])({}));
    if (Number.isFinite(omega) && omega > 1e-4 && omega < 1e6) {
      return (2 * Math.PI) / omega;
    }
  } catch {
    return null;
  }
  return null;
}

function computeAuto2DRange(fns, expressions, { variable = 'x', positiveDomain = false } = {}) {
  const vKey = variable.toLowerCase();
  const evalAt = (fn, v) => fn({ [vKey]: v });

  // 1) Check oscillation period for time-based waveforms (e.g., cos(100*pi*t) -> T = 0.02s!)
  let xMin = -5;
  let xMax = 5;
  let detectedPeriod = null;
  for (const e of expressions) {
    const T = detectOscillationPeriod(e, vKey);
    if (T !== null && (vKey === 't' || T < 1.5 || T > 15)) {
      detectedPeriod = T;
      break;
    }
  }

  if (detectedPeriod !== null) {
    xMin = vKey === 't' ? 0 : -detectedPeriod;
    xMax = Number((2 * detectedPeriod).toPrecision(4));
  } else if (positiveDomain || vKey === 't' || vKey === 'v') {
    xMin = vKey === 'v' ? 0.2 : 0;
    xMax = 8;
  } else {
    const hasTrig = expressions.some(e => /\b(?:sin|cos|tan|cot)\b/i.test(e));
    xMin = hasTrig ? -6.5 : -5;
    xMax = hasTrig ? 6.5 : 5;

    // Auto-shift to positive domain for ln(x), sqrt(x), log(x) when negative side is mostly NaN
    let negOk = 0, negTotal = 0, posOk = 0, posTotal = 0;
    for (let i = 1; i <= 20; i++) {
      const xv = -0.25 * i;
      negTotal++;
      if (fns.some(fn => Number.isFinite(evalAt(fn, xv)))) negOk++;
      posTotal++;
      if (fns.some(fn => Number.isFinite(evalAt(fn, -xv)))) posOk++;
    }
    if (negOk / negTotal < 0.1 && posOk / posTotal > 0.5) {
      xMin = -0.5;
      xMax = 8;
    }
  }

  // If 2+ curves intersect in a tight bounded region (e.g. y = x^2 and y = x, or y = x^2 and y = 4), frame cleanly!
  if (fns.length >= 2 && detectedPeriod === null) {
    const crossings = [];
    let prevDiff = null, prevX = null;
    const scanLo = positiveDomain ? 0.05 : -10;
    const scanHi = 10;
    for (let i = 0; i <= 400; i++) {
      const x = scanLo + ((scanHi - scanLo) * i) / 400;
      const d = evalAt(fns[0], x) - evalAt(fns[1], x);
      if (Number.isFinite(d)) {
        if (Math.abs(d) < 1e-3) crossings.push(x);
        else if (prevDiff !== null && prevDiff * d < 0) {
          const t = Math.abs(prevDiff) / (Math.abs(prevDiff) + Math.abs(d));
          crossings.push(prevX + t * (x - prevX));
        }
        prevDiff = d;
        prevX = x;
      } else {
        prevDiff = null;
      }
    }
    if (crossings.length >= 2) {
      const lo = Math.min(...crossings);
      const hi = Math.max(...crossings);
      const span = Math.max(1.5, hi - lo);
      xMin = Math.floor((lo - span * 0.75) * 2) / 2;
      xMax = Math.ceil((hi + span * 0.75) * 2) / 2;
      if (positiveDomain && xMin < 0) xMin = 0;
    }
  }

  const ys = [];
  const N = 180;
  for (const fn of fns) {
    for (let i = 0; i <= N; i++) {
      const x = xMin + ((xMax - xMin) * i) / N;
      const y = evalAt(fn, x);
      if (Number.isFinite(y) && Math.abs(y) < 1e6) ys.push(y);
    }
  }
  if (!ys.length) return { xMin, xMax, yMin: -5, yMax: 5 };
  ys.sort((a, b) => a - b);
  const p05 = ys[Math.floor(ys.length * 0.04)];
  const p95 = ys[Math.min(ys.length - 1, Math.floor(ys.length * 0.96))];
  let yLo = Math.min(0, p05);
  let yHi = Math.max(0, p95);
  const spanY = Math.max(1e-3, yHi - yLo);
  const pad = Math.max(spanY * 0.18, spanY < 4 ? 0.8 : 0);
  const yStepRound = spanY > 50 ? niceStep(spanY, 6) / 2 : 0.5;
  yLo = Math.floor((yLo - pad) / yStepRound) * yStepRound;
  yHi = Math.ceil((yHi + pad) / yStepRound) * yStepRound;
  if (yHi - yLo < 1e-6) {
    yLo -= 2;
    yHi += 2;
  }
  return { xMin, xMax, yMin: Number(yLo.toPrecision(5)), yMax: Number(yHi.toPrecision(5)) };
}

function findCriticalPoints3D(fn, xMin, xMax, yMin, yMax) {
  const h = 1e-4;
  const grad = (x, y) => {
    const fx = (fn({ x: x + h, y }) - fn({ x: x - h, y })) / (2 * h);
    const fy = (fn({ x, y: y + h }) - fn({ x, y: y - h })) / (2 * h);
    return [fx, fy];
  };
  const hess = (x, y) => {
    const f0 = fn({ x, y });
    const fxx = (fn({ x: x + h, y }) - 2 * f0 + fn({ x: x - h, y })) / (h * h);
    const fyy = (fn({ x, y: y + h }) - 2 * f0 + fn({ x, y: y - h })) / (h * h);
    const fxy = (
      fn({ x: x + h, y: y + h }) -
      fn({ x: x + h, y: y - h }) -
      fn({ x: x - h, y: y + h }) +
      fn({ x: x - h, y: y - h })
    ) / (4 * h * h);
    return { fxx, fyy, fxy };
  };

  const found = [];
  const steps = 10;
  for (let ix = 0; ix <= steps; ix++) {
    for (let iy = 0; iy <= steps; iy++) {
      let x = xMin + ((xMax - xMin) * ix) / steps;
      let y = yMin + ((yMax - yMin) * iy) / steps;
      for (let it = 0; it < 14; it++) {
        const [gx, gy] = grad(x, y);
        if (!Number.isFinite(gx) || !Number.isFinite(gy)) break;
        if (Math.hypot(gx, gy) < 1e-6) break;
        const { fxx, fyy, fxy } = hess(x, y);
        const det = fxx * fyy - fxy * fxy;
        if (!Number.isFinite(det) || Math.abs(det) < 1e-8) break;
        const dx = (fyy * gx - fxy * gy) / det;
        const dy = (-fxy * gx + fxx * gy) / det;
        x -= Math.max(-0.5, Math.min(0.5, dx));
        y -= Math.max(-0.5, Math.min(0.5, dy));
        if (x < xMin - 0.1 || x > xMax + 0.1 || y < yMin - 0.1 || y > yMax + 0.1) break;
      }
      if (x < xMin || x > xMax || y < yMin || y > yMax) continue;
      const [gx, gy] = grad(x, y);
      const z = fn({ x, y });
      if (!Number.isFinite(gx) || !Number.isFinite(gy) || !Number.isFinite(z)) continue;
      if (Math.hypot(gx, gy) > 1e-3) continue;
      const rx = Math.abs(x - Math.round(x * 10) / 10) < 1e-3 ? Math.round(x * 10) / 10 : Number(x.toFixed(2));
      const ry = Math.abs(y - Math.round(y * 10) / 10) < 1e-3 ? Math.round(y * 10) / 10 : Number(y.toFixed(2));
      const rz = Math.abs(z - Math.round(z * 10) / 10) < 1e-3 ? Math.round(z * 10) / 10 : Number(z.toFixed(2));
      if (found.some(p => Math.hypot(p.x - rx, p.y - ry) < 0.15)) continue;
      const { fxx, fyy, fxy } = hess(rx, ry);
      const disc = fxx * fyy - fxy * fxy;
      let kind = 'dừng';
      if (disc > 1e-3) kind = fxx > 0 ? 'cực tiểu' : 'cực đại';
      else if (disc < -1e-3) kind = 'yên ngựa';
      found.push({ x: rx, y: ry, z: rz, kind });
      if (found.length >= 6) return found;
    }
  }
  return found;
}

function computeAuto3DRange(fn) {
  const xMin = -2.2, xMax = 2.2, yMin = -2.2, yMax = 2.2;
  const zs = [];
  const N = 24;
  for (let i = 0; i <= N; i++) {
    const x = xMin + ((xMax - xMin) * i) / N;
    for (let j = 0; j <= N; j++) {
      const y = yMin + ((yMax - yMin) * j) / N;
      const z = fn({ x, y });
      if (Number.isFinite(z) && Math.abs(z) < 200) zs.push(z);
    }
  }
  if (!zs.length) return { xMin, xMax, yMin, yMax, zMin: -4, zMax: 4 };
  zs.sort((a, b) => a - b);
  const p08 = zs[Math.floor(zs.length * 0.08)];
  const p92 = zs[Math.min(zs.length - 1, Math.floor(zs.length * 0.92))];
  let zLo = Math.min(-1, Math.floor(p08));
  let zHi = Math.max(1, Math.ceil(p92));
  if (zHi - zLo < 2) {
    zLo -= 1.5;
    zHi += 1.5;
  }
  zLo = Math.max(-12, zLo);
  zHi = Math.min(12, zHi);
  return { xMin, xMax, yMin, yMax, zMin: zLo, zMax: zHi };
}

export function buildGraph2DSpec(expressions, opts = {}) {
  const variable = String(opts.variable || 'x').trim() || 'x';
  const vKey = variable.toLowerCase();
  const exprList = (Array.isArray(expressions) ? expressions : [expressions])
    .map(e => String(e || '').trim())
    .filter(Boolean)
    .slice(0, 4);
  if (!exprList.length) throw Error(`Cần ít nhất một biểu thức hàm số theo biến ${variable}.`);
  const fns = exprList.map(e => compileMathExpr(e, [vKey]));
  const auto = computeAuto2DRange(fns, exprList, { variable: vKey, positiveDomain: Boolean(opts.positiveDomain) });
  const xMin = Number.isFinite(Number(opts.xMin)) ? Number(opts.xMin) : auto.xMin;
  const xMax = Number.isFinite(Number(opts.xMax)) ? Number(opts.xMax) : auto.xMax;
  const yMin = Number.isFinite(Number(opts.yMin)) ? Number(opts.yMin) : auto.yMin;
  const yMax = Number.isFinite(Number(opts.yMax)) ? Number(opts.yMax) : auto.yMax;
  const xLabel = String(opts.xLabel || variable).trim() || variable;
  const yLabel = String(opts.yLabel || 'y').trim() || 'y';
  const lhs = yLabel.split(/\s|\(/)[0] || 'y';
  return {
    kind: 'graph2d',
    variable: vKey,
    xLabel,
    yLabel,
    expressions: exprList,
    xMin,
    xMax,
    yMin,
    yMax,
    grid: opts.grid !== false,
    shadeBetween: Boolean(opts.shadeBetween && exprList.length >= 2),
    caption: String(
      opts.caption ||
      (exprList.length === 1
        ? `Đồ thị $${lhs} = ${exprList[0]}$`
        : `Đồ thị ${exprList.map(e => `$${lhs} = ${e}$`).join(' và ')}`)
    ).trim(),
    width: Math.min(700, Math.max(180, Number(opts.width) || 480)),
    align: opts.align || 'center',
  };
}

export function buildGraph3DSpec(expression, opts = {}) {
  const expr = String(expression || '').trim();
  if (!expr) throw Error('Cần nhập biểu thức hàm hai biến f(x, y).');
  const fn = compileMathExpr(expr, ['x', 'y']);
  const auto = computeAuto3DRange(fn);
  return {
    kind: 'graph3d',
    expression: expr,
    style: opts.style === 'contour' ? 'contour' : 'surface',
    xMin: Number.isFinite(Number(opts.xMin)) ? Number(opts.xMin) : auto.xMin,
    xMax: Number.isFinite(Number(opts.xMax)) ? Number(opts.xMax) : auto.xMax,
    yMin: Number.isFinite(Number(opts.yMin)) ? Number(opts.yMin) : auto.yMin,
    yMax: Number.isFinite(Number(opts.yMax)) ? Number(opts.yMax) : auto.yMax,
    zMin: Number.isFinite(Number(opts.zMin)) ? Number(opts.zMin) : auto.zMin,
    zMax: Number.isFinite(Number(opts.zMax)) ? Number(opts.zMax) : auto.zMax,
    yaw: Number.isFinite(Number(opts.yaw)) ? Number(opts.yaw) : 36,
    pitch: Number.isFinite(Number(opts.pitch)) ? Number(opts.pitch) : 26,
    showCritical: opts.showCritical !== false,
    caption: String(
      opts.caption ||
      (opts.style === 'contour'
        ? `Đường đồng mức của hàm số $f(x, y) = ${expr}$`
        : `Đồ thị mặt $z = ${expr}$`)
    ).trim(),
    width: Math.min(700, Math.max(180, Number(opts.width) || 480)),
    align: opts.align || 'center',
  };
}

export function buildChartSpec(items, opts = {}) {
  const cleanItems = (Array.isArray(items) ? items : [])
    .map(it => ({
      label: String(it?.label ?? '').trim(),
      value: Number(String(it?.value ?? '').replace(',', '.')),
    }))
    .filter(it => it.label && Number.isFinite(it.value))
    .slice(0, 12);
  if (cleanItems.length < 2) throw Error('Biểu đồ số liệu cần ít nhất 2 mục có giá trị số hợp lệ.');
  const chartType = ['bar', 'line', 'pie'].includes(opts.chartType) ? opts.chartType : 'bar';
  return {
    kind: 'chart',
    chartType,
    items: cleanItems,
    unit: String(opts.unit || '').trim(),
    caption: String(
      opts.caption ||
      (chartType === 'line' ? 'Biểu đồ đường theo số liệu' : chartType === 'pie' ? 'Biểu đồ tròn cơ cấu tỉ trọng' : 'Biểu đồ cột số liệu')
    ).trim(),
    width: Math.min(700, Math.max(180, Number(opts.width) || 480)),
    align: opts.align || 'center',
  };
}

export function getSubjectQuickTemplates(subject = '') {
  const family = classifySubjectFamily(subject);
  if (family === 'physics') {
    return [
      { id: 'tpl-phys-osc', label: 'Dao động điều hòa', spec: buildGraph2DSpec(['4*cos(2*pi*t + pi/3)'], { variable: 't', xLabel: 't (s)', yLabel: 'x (cm)', caption: 'Đồ thị dao động điều hòa x = 4cos(2πt + π/3)' }) },
      { id: 'tpl-phys-ac', label: 'Điện xoay chiều', spec: buildGraph2DSpec(['220*sqrt(2)*cos(100*pi*t)'], { variable: 't', xLabel: 't (s)', yLabel: 'u (V)', caption: 'Đồ thị điện áp xoay chiều u = 220√2cos(100πt)' }) },
      { id: 'tpl-phys-pv', label: 'Đẳng nhiệt (p–V)', spec: buildGraph2DSpec(['12/v'], { variable: 'v', xLabel: 'V (lít)', yLabel: 'p (atm)', positiveDomain: true, xMin: 0.5, xMax: 10, yMin: 0, yMax: 25, caption: 'Đường đẳng nhiệt p = 12/V trong hệ tọa độ (p, V)' }) },
    ];
  }
  if (family === 'chemistry') {
    return [
      { id: 'tpl-chem-titration', label: 'Chuẩn độ pH', spec: buildGraph2DSpec(['1 + 12/(1 + exp(-0.9*(x - 10)))'], { variable: 'x', xLabel: 'V (mL)', yLabel: 'pH', xMin: 0, xMax: 20, yMin: 0, yMax: 14, caption: 'Đường cong chuẩn độ axit mạnh bằng bazơ mạnh' }) },
      { id: 'tpl-chem-energy', label: 'Năng lượng hoạt hóa', spec: buildGraph2DSpec(['3 + 4.5*exp(-((x - 3)^2)/1.2) - 1.8/(1 + exp(-3*(x - 3)))'], { variable: 'x', xLabel: 'Tiến trình phản ứng', yLabel: 'Năng lượng', xMin: 0, xMax: 7, yMin: 0, yMax: 8.5, caption: 'Giản đồ năng lượng phản ứng tỏa nhiệt' }) },
    ];
  }
  if (family === 'biology') {
    return [
      { id: 'tpl-bio-logistic', label: 'Tăng trưởng chữ S', spec: buildGraph2DSpec(['100/(1 + exp(-0.8*(t - 5)))'], { variable: 't', xLabel: 'Thời gian t', yLabel: 'Kích thước N', xMin: 0, xMax: 12, yMin: 0, yMax: 115, caption: 'Đường cong tăng trưởng quần thể hình chữ S (Logistic)' }) },
      { id: 'tpl-bio-enzyme', label: 'Hoạt tính enzyme', spec: buildGraph2DSpec(['100*exp(-((x - 37)/11)^2)'], { variable: 'x', xLabel: 'Nhiệt độ (°C)', yLabel: 'Hoạt tính (%)', xMin: 0, xMax: 75, yMin: 0, yMax: 115, caption: 'Ảnh hưởng của nhiệt độ đến hoạt tính enzyme' }) },
    ];
  }
  if (family === 'geography' || family === 'economics') {
    return [
      { id: 'tpl-chart-bar', label: 'Biểu đồ cột', spec: buildChartSpec([{ label: '2020', value: 42 }, { label: '2021', value: 48 }, { label: '2022', value: 55 }, { label: '2023', value: 63 }], { chartType: 'bar', caption: 'Biểu đồ cột số liệu qua các năm' }) },
      { id: 'tpl-chart-line', label: 'Biểu đồ đường', spec: buildChartSpec([{ label: '2020', value: 100 }, { label: '2021', value: 108 }, { label: '2022', value: 117 }, { label: '2023', value: 129 }], { chartType: 'line', unit: '%', caption: 'Biểu đồ tốc độ tăng trưởng (%)' }) },
      { id: 'tpl-chart-pie', label: 'Biểu đồ tròn', spec: buildChartSpec([{ label: 'Nông nghiệp', value: 12 }, { label: 'Công nghiệp', value: 38 }, { label: 'Dịch vụ', value: 50 }], { chartType: 'pie', unit: '%', caption: 'Biểu đồ tròn cơ cấu ngành (%)' }) },
    ];
  }
  return [];
}

function parseNumericCell(cell) {
  const raw = typeof cell === 'object' && cell ? String(cell.text ?? '') : String(cell ?? '');
  const clean = raw.replace(/\$/g, '').replace(/\s+/g, '').replace(',', '.').replace(/%$/, '');
  if (!/^-?\d+(?:\.\d+)?$/.test(clean)) return NaN;
  const num = Number(clean);
  return Number.isFinite(num) ? num : NaN;
}

function extractChartDataFromTables(tables) {
  if (!Array.isArray(tables)) return null;
  for (const tbl of tables) {
    const rows = Array.isArray(tbl?.rows) ? tbl.rows : [];
    if (rows.length < 2) continue;
    // Try vertical table (row 0 = headers, rows 1..n = label | value)
    const vertical = [];
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (!Array.isArray(row) || row.length < 2) continue;
      const lbl = (typeof row[0] === 'object' && row[0] ? String(row[0].text ?? '') : String(row[0] ?? '')).trim();
      const val = parseNumericCell(row[1]);
      if (lbl && Number.isFinite(val)) vertical.push({ label: lbl, value: val });
    }
    if (vertical.length >= 2) {
      const unitHeader = typeof rows[0]?.[1] === 'object' ? String(rows[0][1].text ?? '') : String(rows[0]?.[1] ?? '');
      return { items: vertical.slice(0, 10), title: String(tbl?.title || tbl?.caption || '').trim(), unit: unitHeader.includes('%') ? '%' : '' };
    }
    // Try horizontal table (row 0 = labels in cols 1..k, row 1 = values in cols 1..k)
    if (rows.length >= 2 && Array.isArray(rows[0]) && rows[0].length >= 3 && Array.isArray(rows[1])) {
      const horiz = [];
      for (let c = 1; c < rows[0].length; c++) {
        const lbl = (typeof rows[0][c] === 'object' && rows[0][c] ? String(rows[0][c].text ?? '') : String(rows[0][c] ?? '')).trim();
        const val = parseNumericCell(rows[1][c]);
        if (lbl && Number.isFinite(val)) horiz.push({ label: lbl, value: val });
      }
      if (horiz.length >= 2) {
        return { items: horiz.slice(0, 10), title: String(tbl?.title || tbl?.caption || '').trim(), unit: '' };
      }
    }
  }
  return null;
}

function extractChartDataFromText(text) {
  // Match explicit >= 3 pairs like "Khu vực A: 120, Khu vực B: 240, Khu vực C: 180" or "2020: 12,5; 2021: 14,2; 2022: 16,8"
  const pairs = [];
  const re = /(?:^|[;,\n])\s*([^:;,\n$]{2,28}?)\s*:\s*(-?\d+(?:[.,]\d+)?)\s*(%|triệu|tỉ|tỷ|nghìn|tấn|người)?(?=\s*(?:[;,\n.]|$))/gi;
  let m;
  let unit = '';
  while ((m = re.exec(text)) !== null) {
    const label = m[1].trim().replace(/^(?:và|gồm|như|là)\s+/i, '');
    const val = Number(m[2].replace(',', '.'));
    if (!label || !Number.isFinite(val)) continue;
    // Skip question headings like "Bài 1: ..." or "Câu 2: ..."
    if (/^(?:bài|câu|phần|mục|ý|điểm)\s*\d*$/i.test(label)) continue;
    if (m[3] && !unit) unit = m[3];
    pairs.push({ label, value: val });
  }
  return pairs.length >= 3 ? { items: pairs.slice(0, 10), unit } : null;
}

function isYearSeries(items) {
  return items.length >= 2 && items.every(it => /^(?:năm\s*)?(?:19|20)\d{2}$/i.test(it.label.trim()));
}

export function detectGraphSuggestionsFromText(rawText, context = {}) {
  const text = String(rawText || '').trim();
  const subject = String(context?.subject || '');
  const family = classifySubjectFamily(subject);
  const suggestions = [];
  const seen = new Set();
  const paramM = findParameterValue(text, 'm');

  const isChemicalFormulaContext =
    family === 'chemistry' &&
    !/đồ\s*thị|hàm\s*số|biểu\s*diễn/i.test(text) &&
    /C_?xH_?y|Fe_?xO_?y|mol|nguyên\s*tử|phân\s*tử/i.test(text);

  const allowMathDetection = family !== 'humanities' && !isChemicalFormulaContext;

  if (allowMathDetection && text) {
    // 1) Detect 2-variable functions: f(x, y) = ..., f(x; y) = ..., g(x, y) = ..., z = ...
    const twoVarRe = /(?:[fghFGH]\s*\(\s*x\s*[,;]\s*y\s*\)|z)\s*=\s*([^$\n]+)/g;
    let m;
    while ((m = twoVarRe.exec(text)) !== null) {
      if (!hasCleanEquationLHS(text, m.index)) continue;
      let rhs = cleanDetectedRHS(m[1]);
      if (!rhs) continue;
      if (paramM !== null && /\bm\b|\dm/.test(rhs)) rhs = substituteParam(rhs, 'm', paramM);
      const norm = normalizeLatexExpression(rhs);
      if (!norm || (!/[xX]/.test(norm) && !/[yY]/.test(norm))) continue;
      try {
        compileMathExpr(norm, ['x', 'y']);
      } catch {
        continue;
      }
      const key = `3d:${norm}`;
      if (seen.has(key)) continue;
      seen.add(key);
      suggestions.push({
        id: `suggest-3d-surface-${suggestions.length}`,
        label: `Mặt 3D: z = ${norm}`,
        shortLabel: `Đồ thị 3D: f(x,y) = ${norm}`,
        kind: 'graph3d',
        spec: buildGraph3DSpec(norm, { style: 'surface', caption: `Đồ thị mặt $z = ${norm}$` }),
      });
      suggestions.push({
        id: `suggest-3d-contour-${suggestions.length}`,
        label: `Đường đồng mức: f(x, y) = ${norm}`,
        shortLabel: `Đường đồng mức f(x,y)`,
        kind: 'graph3d',
        spec: buildGraph3DSpec(norm, { style: 'contour', caption: `Đường đồng mức hàm số $f(x, y) = ${norm}$` }),
      });
    }

    // 2) Detect Physics / Science time-based or p-V equations: x(t) = ..., u = ...cos(...t...), i = ..., v = ...t..., N(t) = ..., p = .../V
    const physTimeMeta = {
      x: { yLabel: 'x (cm)', xLabel: 't (s)', prefix: 'Dao động' },
      u: { yLabel: 'u (V)', xLabel: 't (s)', prefix: 'Điện áp' },
      i: { yLabel: 'i (A)', xLabel: 't (s)', prefix: 'Dòng điện' },
      v: { yLabel: 'v (m/s)', xLabel: 't (s)', prefix: 'Vận tốc' },
      a: { yLabel: 'a (m/s²)', xLabel: 't (s)', prefix: 'Gia tốc' },
      s: { yLabel: 's (m)', xLabel: 't (s)', prefix: 'Quãng đường' },
      q: { yLabel: 'q (C)', xLabel: 't (s)', prefix: 'Điện tích' },
      n: { yLabel: 'N(t)', xLabel: 't', prefix: 'Số lượng' },
    };
    const timeRe = /([xuiavsqN])\s*(?:\(\s*t\s*\))?\s*=\s*([^$\n]+)/g;
    while ((m = timeRe.exec(text)) !== null) {
      if (!hasCleanEquationLHS(text, m.index)) continue;
      const lhsVar = m[1];
      let rhs = cleanDetectedRHS(m[2]);
      if (!rhs) continue;
      const norm = normalizeLatexExpression(rhs);
      // Must genuinely depend on time variable 't' (not e.g. x = 3 or s = 5)
      if (!norm || !/(?<![a-zA-Z])t(?![a-zA-Z])|\d(?:pi)?t\b/.test(norm)) continue;
      try {
        compileMathExpr(norm, ['t']);
      } catch {
        continue;
      }
      const meta = physTimeMeta[lhsVar.toLowerCase()] || { yLabel: lhsVar, xLabel: 't (s)', prefix: 'Đồ thị' };
      const key = `phys-t:${lhsVar}:${norm}`;
      if (seen.has(key)) continue;
      seen.add(key);
      suggestions.push({
        id: `suggest-phys-t-${suggestions.length}`,
        label: `${meta.prefix}: ${lhsVar}(t) = ${norm}`,
        shortLabel: `${lhsVar}(t) = ${norm}`,
        kind: 'graph2d',
        spec: buildGraph2DSpec([norm], {
          variable: 't',
          xLabel: meta.xLabel,
          yLabel: meta.yLabel,
          positiveDomain: true,
          caption: `Đồ thị $${lhsVar}(t) = ${norm}$`,
        }),
      });
    }

    // 2b) Physics Boyle/Thermodynamics p = f(V)
    const pvRe = /p\s*(?:\(\s*V\s*\))?\s*=\s*([^$\n]+)/g;
    while ((m = pvRe.exec(text)) !== null) {
      if (!hasCleanEquationLHS(text, m.index)) continue;
      const rhs = cleanDetectedRHS(m[1]);
      if (!rhs) continue;
      const norm = normalizeLatexExpression(rhs);
      if (!norm || !/\bV\b/.test(rhs)) continue;
      try {
        compileMathExpr(norm, ['v']);
      } catch {
        continue;
      }
      const key = `phys-pv:${norm}`;
      if (seen.has(key)) continue;
      seen.add(key);
      suggestions.push({
        id: `suggest-phys-pv-${suggestions.length}`,
        label: `Đồ thị p–V: p = ${norm}`,
        shortLabel: `p = ${norm}`,
        kind: 'graph2d',
        spec: buildGraph2DSpec([norm], {
          variable: 'v',
          xLabel: 'V',
          yLabel: 'p',
          positiveDomain: true,
          caption: `Đồ thị quá trình p = ${norm}`,
        }),
      });
    }

    // 3) Detect 1-variable Math functions: y = ..., f(x) = ..., g(x) = ..., P(x) = ...
    const oneVarExprs = [];
    const constantLines = [];
    const oneVarRe = /(?:[fghPFG]\s*\(\s*x\s*\)|y)\s*=\s*([^$\n]+)/g;
    while ((m = oneVarRe.exec(text)) !== null) {
      if (!hasCleanEquationLHS(text, m.index)) continue;
      let rhs = cleanDetectedRHS(m[1]);
      if (!rhs) continue;
      if (paramM !== null && /\bm\b|\dm/.test(rhs)) rhs = substituteParam(rhs, 'm', paramM);
      const norm = normalizeLatexExpression(rhs);
      if (!norm || /[yY]/.test(norm)) continue;
      try {
        compileMathExpr(norm, ['x']);
      } catch {
        continue;
      }
      if (/[xX]/.test(norm)) {
        if (!oneVarExprs.includes(norm)) oneVarExprs.push(norm);
      } else if (/^-?\d+(?:\.\d+)?$/.test(norm)) {
        // Keep horizontal lines like y = 4 or y = 0 when paired with an x-curve!
        if (!constantLines.includes(norm)) constantLines.push(norm);
      }
    }

    const wantsShade = /miền\s+phẳng|diện\s+tích|giới\s+hạn\s+bởi|tích\s+phân/i.test(text);
    const mentionsXAxis = /trục\s+hoành|trục\s+Ox/i.test(text);
    const combinedCurves = [...oneVarExprs];
    if (oneVarExprs.length >= 1) {
      for (const cLine of constantLines) {
        if (combinedCurves.length < 3 && !combinedCurves.includes(cLine)) combinedCurves.push(cLine);
      }
      if (wantsShade && mentionsXAxis && combinedCurves.length === 1 && !combinedCurves.includes('0')) {
        combinedCurves.push('0');
      }
    }

    if (combinedCurves.length >= 2) {
      const pair = combinedCurves.slice(0, 3);
      const key = `2d:${pair.join('|')}`;
      if (!seen.has(key)) {
        seen.add(key);
        suggestions.push({
          id: `suggest-2d-multi-${suggestions.length}`,
          label: wantsShade
            ? `Miền giới hạn: ${pair.map(e => `y = ${e}`).join(' và ')}`
            : `Đồ thị: ${pair.map(e => `y = ${e}`).join(' và ')}`,
          shortLabel: `${pair.map(e => `y = ${e}`).join(' & ')}`,
          kind: 'graph2d',
          spec: buildGraph2DSpec(pair, {
            shadeBetween: wantsShade,
            caption: wantsShade
              ? `Miền phẳng giới hạn bởi ${pair.map(e => `y = ${e}`).join(' và ')}`
              : `Đồ thị ${pair.map(e => `y = ${e}`).join(' và ')}`,
          }),
        });
      }
    }
    for (const expr of oneVarExprs.slice(0, 3)) {
      const key = `2d:${expr}`;
      if (seen.has(key)) continue;
      seen.add(key);
      suggestions.push({
        id: `suggest-2d-${suggestions.length}`,
        label: `Đồ thị 2D: y = ${expr}`,
        shortLabel: `y = ${expr}`,
        kind: 'graph2d',
        spec: buildGraph2DSpec([expr], { caption: `Đồ thị hàm số $y = ${expr}$` }),
      });
    }
  }

  // 4) Detect tabular / statistical / Geography / Economics / Science chart data
  let chartSource = extractChartDataFromTables(context?.tables);
  if (!chartSource && Array.isArray(context?.data) && context.data.length >= 2) {
    const linked = Boolean(context?.dataLinked || /bảng\s*số\s*liệu|bảng\s*1|biểu\s*đồ|thống\s*kê/i.test(text));
    if (linked) {
      const items = context.data
        .map(d => ({ label: String(d?.label ?? '').trim(), value: Number(d?.value) }))
        .filter(d => d.label && Number.isFinite(d.value));
      if (items.length >= 2) {
        chartSource = { items: items.slice(0, 10), title: String(context?.dataChartTitle || 'Biểu đồ theo bảng số liệu'), unit: '' };
      }
    }
  }
  if (!chartSource && family !== 'humanities' && text) {
    chartSource = extractChartDataFromText(text);
  }

  if (chartSource && chartSource.items.length >= 2) {
    const years = isYearSeries(chartSource.items);
    const allPositive = chartSource.items.every(it => it.value > 0);
    const orderedTypes = years
      ? [['line', 'Biểu đồ đường (theo năm)'], ['bar', 'Biểu đồ cột']]
      : [['bar', 'Biểu đồ cột'], ['line', 'Biểu đồ đường'], ...(allPositive && chartSource.items.length <= 6 ? [['pie', 'Biểu đồ tròn']] : [])];
    for (const [ct, lbl] of orderedTypes) {
      const key = `chart:${ct}:${chartSource.items.map(i => i.label).join('|')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      suggestions.push({
        id: `suggest-chart-${ct}-${suggestions.length}`,
        label: `${lbl} (${chartSource.items.length} mục)`,
        shortLabel: lbl,
        kind: 'chart',
        spec: buildChartSpec(chartSource.items, {
          chartType: ct,
          unit: chartSource.unit || '',
          caption: chartSource.title || `${lbl} theo số liệu đề bài`,
        }),
      });
    }
  }

  return suggestions;
}

export function validateGraphSpec(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw Error('Mô tả đồ thị không hợp lệ.');
  }
  const MAX_COORD = 1e6;
  const checkRange = (lo, hi, label) => {
    const a = Number(lo), b = Number(hi);
    if (!Number.isFinite(a) || !Number.isFinite(b)) throw Error(`Miền tọa độ ${label} phải là số hữu hạn.`);
    if (Math.abs(a) > MAX_COORD || Math.abs(b) > MAX_COORD) throw Error(`Miền tọa độ ${label} phải nằm trong khoảng [-1.000.000, 1.000.000].`);
    if (a >= b || !Number.isFinite(b - a) || (b - a) < 1e-6) throw Error(`Cần có cận dưới nhỏ hơn cận trên hợp lệ cho ${label}.`);
  };
  if (spec.kind === 'graph2d') {
    const vKey = String(spec.variable || 'x').toLowerCase() || 'x';
    const exprs = Array.isArray(spec.expressions) ? spec.expressions.map(e => String(e || '').trim()).filter(Boolean) : [];
    if (!exprs.length || exprs.length > 4) throw Error('Đồ thị 2D cần từ 1 đến 4 biểu thức hàm số.');
    const fns = exprs.map(e => compileMathExpr(e, [vKey]));
    const { xMin, xMax, yMin, yMax } = spec;
    checkRange(xMin, xMax, 'x');
    checkRange(yMin, yMax, 'y');
    return { kind: 'graph2d', variable: vKey, exprs, fns };
  }
  if (spec.kind === 'graph3d') {
    const expr = String(spec.expression || '').trim();
    if (!expr) throw Error('Đồ thị 3D cần biểu thức hàm hai biến f(x, y).');
    const fn = compileMathExpr(expr, ['x', 'y']);
    const { xMin, xMax, yMin, yMax, zMin, zMax } = spec;
    checkRange(xMin, xMax, 'x');
    checkRange(yMin, yMax, 'y');
    checkRange(zMin, zMax, 'z');
    return { kind: 'graph3d', expr, fn };
  }
  if (spec.kind === 'chart') {
    const items = Array.isArray(spec.items)
      ? spec.items.filter(it => it && String(it.label ?? '').trim() && Number.isFinite(Number(it.value)))
      : [];
    if (items.length < 2 || items.length > 12) {
      throw Error('Biểu đồ số liệu cần từ 2 đến 12 mục hợp lệ.');
    }
    const ct = spec.chartType || 'bar';
    if (!['bar', 'line', 'pie'].includes(ct)) throw Error('Loại biểu đồ phải là cột, đường hoặc tròn.');
    if (ct === 'pie' && items.some(it => Number(it.value) <= 0)) {
      throw Error('Biểu đồ tròn yêu cầu tất cả giá trị phải lớn hơn 0.');
    }
    return { kind: 'chart', chartType: ct, items };
  }
  throw Error('Loại đồ thị chưa hỗ trợ.');
}

function niceStep(span, targetTicks = 6) {
  const rough = span / Math.max(2, targetTicks);
  const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1e-9, rough))));
  const norm = rough / mag;
  const nice = norm <= 1.5 ? 1 : norm <= 3.5 ? 2 : norm <= 7.5 ? 5 : 10;
  return nice * mag;
}

function fmtTick(v) {
  if (Math.abs(v) < 1e-9) return '0';
  const absV = Math.abs(v);
  const r = absV < 0.1 ? Number(v.toPrecision(2)) : Number(v.toFixed(2));
  return String(r).replace('.', ',');
}

function cleanExprForMathDisplay(raw) {
  return String(raw || '')
    .replace(/\\pi\b|\bpi\b/gi, 'π')
    .replace(/\\sqrt\s*\{([^}]+)\}/g, '√($1)')
    .replace(/\bsqrt\s*\(([^)]+)\)/gi, '√($1)')
    .replace(/\\cdot/g, '·')
    .replace(/\s*\*\s*(?=[a-zA-Zπ(])/g, '')
    .replace(/\s*\*\s*/g, '·')
    .replace(/\\le\b/g, '≤')
    .replace(/\\ge\b/g, '≥')
    .replace(/\s*-\s*/g, ' − ')
    .replace(/^\s*−\s*/, '−')
    .replace(/\(\s*−\s*/g, '(−')
    .replace(/=\s*−\s*/g, '= −')
    .replace(/\s*\+\s*/g, ' + ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatMathSVGMarkup(raw) {
  const s = cleanExprForMathDisplay(raw);
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (s[i] === '^') {
      let sup = '';
      if (s[i + 1] === '{') {
        const close = s.indexOf('}', i + 2);
        if (close > i + 2) {
          sup = s.slice(i + 2, close);
          i = close + 1;
        } else {
          out += '^';
          i += 1;
          continue;
        }
      } else {
        const m = s.slice(i + 1).match(/^[−\-+]?[0-9a-zA-Zπ]+/);
        if (m) {
          sup = m[0];
          i += 1 + sup.length;
        } else {
          out += '^';
          i += 1;
          continue;
        }
      }
      out += `<tspan baseline-shift="super" font-size="74%" font-style="normal">${esc(sup.trim())}</tspan>`;
      continue;
    }
    out += esc(s[i]);
    i += 1;
  }
  return out;
}

// Bố cục công thức SVG gốc: không dùng foreignObject nên giữ được khi xuất ảnh/PDF.
function graphFormulaLayout(expression, fontSize = 13) {
  let text = String(expression).trim();
  const encloses = value => {
    if (!value.startsWith('(') || !value.endsWith(')')) return false;
    let depth = 0;
    for (let i=0;i<value.length;i++) { if(value[i]==='(')depth++; if(value[i]===')')depth--; if(!depth&&i<value.length-1)return false; }
    return depth===0;
  };
  while (encloses(text)) text = text.slice(1,-1).trim();
  let depth=0, division=-1, sum=false;
  for(let i=0;i<text.length;i++) {
    if(text[i]==='('||text[i]==='{')depth++;
    else if(text[i]===')'||text[i]==='}')depth--;
    else if(!depth) { if(text[i]==='/')division=i; if(i>0&&/[+−-]/.test(text[i])&&!/[eE^*/(+−-]/.test(text[i-1]))sum=true; }
  }
  if (division>0&&!sum) {
    const numerator=graphFormulaLayout(text.slice(0,division),fontSize*.9), denominator=graphFormulaLayout(text.slice(division+1),fontSize*.9);
    const width=Math.max(numerator.width,denominator.width)+10, height=numerator.height+denominator.height+8;
    return {width,height,markup:`<g class="graph-math-fraction"><g transform="translate(${(width-numerator.width)/2},0)">${numerator.markup}</g><line x1="1" y1="${numerator.height+4}" x2="${width-1}" y2="${numerator.height+4}" stroke="#0f172a" stroke-width=".8"/><g transform="translate(${(width-denominator.width)/2},${numerator.height+8})">${denominator.markup}</g></g>`};
  }
  const display=cleanExprForMathDisplay(text),width=Math.max(fontSize,display.length*fontSize*.56),height=fontSize*1.5;
  return {width,height,markup:`<text y="${fontSize*1.15}" font-family="Times New Roman,serif" font-style="italic" font-size="${fontSize}" fill="#0f172a">${formatMathSVGMarkup(text)}</text>`};
}

export function formatFigureCaptionForKatex(caption) {
  const text = String(caption || '').trim();
  if (!text || text.includes('$')) return text;
  // Tự bọc các phương trình hàm số thuần (VD: "Đồ thị hàm số y = x^2 - 2x - 3") trong $...$ để KaTeX dựng đẹp
  return text.replace(
    /(?:^|(?<=[\s:(]))((?:[fghFGH]\s*\(\s*x(?:\s*[,;]\s*y)?\s*\)|[xuiavsqNpz]\s*\(\s*[txV]\s*\)|[yzxuip])\s*=\s*[^,.;\n]+?)(?=(?:\s+(?:và|trong|trên|với|tại|theo)\b|[.;,\n]|$))/g,
    (match, eq) => {
      const trimmed = eq.trim();
      if (!/[0-9^/\\*+\-()]/.test(trimmed)) return match;
      const latex = trimmed
        .replace(/π/g, '\\pi ')
        .replace(/√(\d+)/g, '\\sqrt{$1}')
        .replace(/√\(([^)]+)\)/g, '\\sqrt{$1}')
        .replace(/\*/g, ' ');
      return `$${latex}$`;
    }
  );
}

export function renderGraph2DSVG(spec) {
  const { variable, exprs, fns } = validateGraphSpec(spec);
  const evalAt = (fn, v) => fn({ [variable]: v });
  const xMin = Number(spec.xMin), xMax = Number(spec.xMax);
  const yMin = Number(spec.yMin), yMax = Number(spec.yMax);
  const xLabel = String(spec.xLabel || variable || 'x');
  const yLabel = String(spec.yLabel || 'y');
  const lhsName = yLabel.split(/\s|\(/)[0] || 'y';
  const W = 520, H = 340;
  const padL = 46, padR = 26, padT = 28, padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const clipId = `g2d-clip-${Math.abs(exprs.join('').split('').reduce((a, c) => ((a << 5) - a + c.charCodeAt(0)) | 0, 7)) % 99991}`;

  const sx = x => padL + ((x - xMin) / (xMax - xMin)) * plotW;
  const sy = y => padT + ((yMax - y) / (yMax - yMin)) * plotH;
  const f = n => Number(n.toFixed(2));

  const xStep = niceStep(xMax - xMin, 6);
  const yStep = niceStep(yMax - yMin, 6);
  const parts = [];

  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>`);
  parts.push(`<rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#cbd5e1" stroke-width="0.9"/>`);

  if (spec.grid !== false) {
    const gridLines = [];
    for (let x = Math.ceil(xMin / xStep) * xStep, guard = 0; x <= xMax + xStep * 1e-6 && guard < 120; x += xStep, guard++) {
      const px = f(sx(x));
      gridLines.push(`<line x1="${px}" y1="${padT}" x2="${px}" y2="${padT + plotH}" stroke="#e2e8f0" stroke-width="0.75"/>`);
    }
    for (let y = Math.ceil(yMin / yStep) * yStep, guard = 0; y <= yMax + yStep * 1e-6 && guard < 120; y += yStep, guard++) {
      const py = f(sy(y));
      gridLines.push(`<line x1="${padL}" y1="${py}" x2="${padL + plotW}" y2="${py}" stroke="#e2e8f0" stroke-width="0.75"/>`);
    }
    parts.push(`<g class="graph-grid">${gridLines.join('')}</g>`);
  }

  const clippedContent = [];
  if (spec.shadeBetween && fns.length >= 2) {
    const samples = 240;
    const bands = [];
    let curUp = [], curLo = [], inBand = false;
    const crossings = [];
    let prevD = null, prevX = null;
    for (let i = 0; i <= 300; i++) {
      const x = xMin + ((xMax - xMin) * i) / 300;
      const d = evalAt(fns[0], x) - evalAt(fns[1], x);
      if (Number.isFinite(d)) {
        if (Math.abs(d) < 1e-3) crossings.push(x);
        else if (prevD !== null && prevD * d < 0) {
          crossings.push(prevX + (Math.abs(prevD) / (Math.abs(prevD) + Math.abs(d))) * (x - prevX));
        }
        prevD = d; prevX = x;
      } else prevD = null;
    }
    const bandLo = crossings.length >= 2 ? Math.min(...crossings) : xMin;
    const bandHi = crossings.length >= 2 ? Math.max(...crossings) : xMax;
    for (let i = 0; i <= samples; i++) {
      const x = bandLo + ((bandHi - bandLo) * i) / samples;
      const y1 = evalAt(fns[0], x);
      const y2 = evalAt(fns[1], x);
      if (Number.isFinite(y1) && Number.isFinite(y2) && Math.abs(y1) < 1e6 && Math.abs(y2) < 1e6) {
        curUp.push(`${f(sx(x))},${f(sy(y1))}`);
        curLo.push(`${f(sx(x))},${f(sy(y2))}`);
        inBand = true;
      } else if (inBand) {
        if (curUp.length > 2) bands.push([...curUp, ...curLo.reverse()]);
        curUp = []; curLo = []; inBand = false;
      }
    }
    if (curUp.length > 2) bands.push([...curUp, ...curLo.reverse()]);
    for (const poly of bands) {
      clippedContent.push(`<polygon points="${poly.join(' ')}" fill="#3b82f6" fill-opacity="0.18" stroke="none"/>`);
    }
  }

  const N = 360;
  const ySpan = yMax - yMin;
  fns.forEach((fn, ci) => {
    const color = CURVE_COLORS[ci % CURVE_COLORS.length];
    const segments = [];
    let cur = [];
    let prevY = null;
    const asymptotes = [];
    for (let i = 0; i <= N; i++) {
      const x = xMin + ((xMax - xMin) * i) / N;
      const y = evalAt(fn, x);
      const valid = Number.isFinite(y) && Math.abs(y) <= Math.max(200, ySpan * 12);
      if (valid) {
        if ((prevY !== null && Math.abs(y - prevY) > ySpan * 1.4 && (y - yMin) * (prevY - yMin) <= 0) || (prevY !== null && Math.abs(y - prevY) > ySpan * 2.5)) {
          if (cur.length >= 2) segments.push(cur);
          cur = [];
          const ax = x - (xMax - xMin) / (2 * N);
          if (!asymptotes.some(a => Math.abs(a - ax) < (xMax - xMin) / 20)) asymptotes.push(ax);
        }
        cur.push(`${cur.length ? 'L' : 'M'}${f(sx(x))} ${f(sy(y))}`);
        prevY = y;
      } else {
        if (cur.length >= 2) segments.push(cur);
        cur = [];
        prevY = null;
      }
    }
    if (cur.length >= 2) segments.push(cur);
    for (const ax of asymptotes) {
      const px = f(sx(ax));
      clippedContent.push(`<line x1="${px}" y1="${padT}" x2="${px}" y2="${padT + plotH}" stroke="#94a3b8" stroke-width="1" stroke-dasharray="4 4"/>`);
    }
    for (const seg of segments) {
      clippedContent.push(`<path d="${seg.join('')}" fill="none" stroke="${color}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
  });

  parts.push(`<defs><clipPath id="${clipId}"><rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}"/></clipPath></defs>`);
  parts.push(`<g clip-path="url(#${clipId})">${clippedContent.join('')}</g>`);

  // Axes
  const axisX = (yMin <= 0 && yMax >= 0) ? sy(0) : (yMin > 0 ? padT + plotH : padT);
  const axisY = (xMin <= 0 && xMax >= 0) ? sx(0) : (xMin > 0 ? padL : padL + plotW);
  const axF = f(axisX), ayF = f(axisY);
  parts.push(`<line x1="${padL}" y1="${axF}" x2="${padL + plotW + 10}" y2="${axF}" stroke="#1e293b" stroke-width="1.35"/>`);
  parts.push(`<polygon points="${padL + plotW + 13},${axF} ${padL + plotW + 5},${f(axisX - 3.5)} ${padL + plotW + 5},${f(axisX + 3.5)}" fill="#1e293b"/>`);
  parts.push(`<text x="${padL + plotW + 10}" y="${f(axisX - 7)}" text-anchor="end" font-family="Times New Roman,serif" font-style="italic" font-size="12.5" fill="#0f172a">${esc(xLabel)}</text>`);

  parts.push(`<line x1="${ayF}" y1="${padT + plotH}" x2="${ayF}" y2="${padT - 10}" stroke="#1e293b" stroke-width="1.35"/>`);
  parts.push(`<polygon points="${ayF},${padT - 13} ${f(axisY - 3.5)},${padT - 5} ${f(axisY + 3.5)},${padT - 5}" fill="#1e293b"/>`);
  parts.push(`<text x="${f(axisY + 6)}" y="${padT - 7}" font-family="Times New Roman,serif" font-style="italic" font-size="12.5" fill="#0f172a">${esc(yLabel)}</text>`);

  const ticks = [];
  for (let x = Math.ceil(xMin / xStep) * xStep, guard = 0; x <= xMax + xStep * 1e-6 && guard < 120; x += xStep, guard++) {
    if (Math.abs(x) < xStep * 1e-6 && xMin <= 0 && xMax >= 0 && yMin <= 0 && yMax >= 0) continue;
    const px = f(sx(x));
    const ty = Math.min(padT + plotH + 14, Math.max(padT + 14, axisX + 14));
    ticks.push(`<line x1="${px}" y1="${f(axisX - 3)}" x2="${px}" y2="${f(axisX + 3)}" stroke="#334155" stroke-width="1"/>`);
    ticks.push(`<text x="${px}" y="${f(ty)}" text-anchor="middle" font-family="Times New Roman,serif" font-size="10.5" fill="#334155">${esc(fmtTick(x))}</text>`);
  }
  for (let y = Math.ceil(yMin / yStep) * yStep, guard = 0; y <= yMax + yStep * 1e-6 && guard < 120; y += yStep, guard++) {
    if (Math.abs(y) < yStep * 1e-6 && xMin <= 0 && xMax >= 0 && yMin <= 0 && yMax >= 0) continue;
    const py = f(sy(y));
    const tx = Math.max(padL - 5, axisY - 6);
    ticks.push(`<line x1="${f(axisY - 3)}" y1="${py}" x2="${f(axisY + 3)}" y2="${py}" stroke="#334155" stroke-width="1"/>`);
    ticks.push(`<text x="${f(tx)}" y="${f(py + 3.5)}" text-anchor="end" font-family="Times New Roman,serif" font-size="10.5" fill="#334155">${esc(fmtTick(y))}</text>`);
  }
  if (xMin <= 0 && xMax >= 0 && yMin <= 0 && yMax >= 0) {
    ticks.push(`<text x="${f(axisY - 6)}" y="${f(axisX + 13)}" text-anchor="end" font-family="Times New Roman,serif" font-style="italic" font-size="11.5" fill="#0f172a">O</text>`);
  }
  parts.push(`<g class="graph-ticks">${ticks.join('')}</g>`);

  // Đặt khung chú thích (gạch màu + công thức định dạng toán) gọn BÊN TRONG vùng đồ thị, tự chọn góc ít đè đường cong nhất
  const legendEntries = exprs.map((e, ci) => {
    const layout = graphFormulaLayout(normalizeLatexExpression(e));
    return {
      color: CURVE_COLORS[ci % CURVE_COLORS.length],
      layout,
      estW: Math.min(plotW - 24, Math.max(96, 68 + layout.width)),
    };
  });
  const legW = Math.min(plotW - 18, Math.max(...legendEntries.map(it => it.estW)));
  const rowH = Math.max(24, ...legendEntries.map(item => item.layout.height + 8));
  const legH = 12 + legendEntries.length * rowH;
  const cornerCandidates = [
    { x: padL + plotW - legW - 10, y: padT + 10 },
    { x: padL + 10, y: padT + 10 },
    { x: padL + plotW - legW - 10, y: padT + plotH - legH - 10 },
    { x: padL + 10, y: padT + plotH - legH - 10 },
  ];
  let bestCorner = cornerCandidates[0];
  let bestScore = Infinity;
  for (const cand of cornerCandidates) {
    let score = 0;
    // Phạt nhẹ nếu đè lên trục tung/hoành
    if (axisY >= cand.x - 4 && axisY <= cand.x + legW + 4) score += 6;
    if (axisX >= cand.y - 4 && axisX <= cand.y + legH + 4) score += 6;
    for (const fn of fns) {
      for (let i = 0; i <= 80; i++) {
        const xv = xMin + ((xMax - xMin) * i) / 80;
        const yv = evalAt(fn, xv);
        if (!Number.isFinite(yv)) continue;
        const px = sx(xv), py = sy(yv);
        if (px >= cand.x - 6 && px <= cand.x + legW + 6 && py >= cand.y - 6 && py <= cand.y + legH + 6) {
          score += 2;
        }
      }
    }
    if (score < bestScore) {
      bestScore = score;
      bestCorner = cand;
    }
  }
  const lx0 = f(bestCorner.x), ly0 = f(bestCorner.y);
  const legendRows = legendEntries.map((item, idx) => {
    const ry = f(ly0 + 6 + idx * rowH + rowH/2);
    const scale = Math.min(1, (legW-68)/item.layout.width);
    return `<line x1="${f(lx0 + 10)}" y1="${ry}" x2="${f(lx0 + 25)}" y2="${ry}" stroke="${item.color}" stroke-width="2.3" stroke-linecap="round"/><text x="${f(lx0 + 31)}" y="${f(ry+4)}" font-family="Times New Roman,serif" font-style="italic" font-size="13" fill="#0f172a">${esc(lhsName)} =</text><g transform="translate(${f(lx0+58)},${f(ry-item.layout.height*scale/2)}) scale(${scale})">${item.layout.markup}</g>`;
  });
  parts.push(
    `<g class="graph-legend"><rect x="${lx0}" y="${ly0}" width="${f(legW)}" height="${f(legH)}" rx="6" fill="#ffffff" fill-opacity="0.93" stroke="#cbd5e1" stroke-width="0.9"/>${legendRows.join('')}</g>`
  );

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(spec.caption || `Đồ thị ${lhsName} = ${exprs[0]}`)}">${parts.join('')}</svg>`;
}

function heightColorRGB(t) {
  const u = Math.max(0, Math.min(1, t));
  const stops = [
    [16, 68, 124],
    [25, 118, 168],
    [56, 166, 198],
    [142, 202, 206],
    [232, 212, 138],
    [229, 152, 86],
    [198, 86, 48],
  ];
  const scaled = u * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const a = stops[idx], b = stops[idx + 1];
  return [
    a[0] + (b[0] - a[0]) * frac,
    a[1] + (b[1] - a[1]) * frac,
    a[2] + (b[2] - a[2]) * frac,
  ];
}

function heightColor(t) {
  const [r, g, b] = heightColorRGB(t);
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}

function shadedHeightColor(t, nx, ny, nz) {
  const safeT = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 0.5;
  const [r0, g0, b0] = heightColorRGB(safeT);
  const snx = Number.isFinite(nx) ? nx : 0;
  const sny = Number.isFinite(ny) ? ny : 0;
  const snz = Number.isFinite(nz) ? nz : 1;
  // Chiếu sáng Blinn-Phong hai mặt cho bề mặt 3D mềm mịn và có chiều sâu
  const flip = snz < 0 ? -1 : 1;
  const cx = snx * flip, cy = sny * flip, cz = snz * flip;
  // Đèn chính trên-trái-trước & đèn viền nhẹ
  const dotKey = Math.max(0, cx * -0.44 + cy * -0.36 + cz * 0.82);
  const dotRim = Math.max(0, cx * 0.58 + cy * 0.34 + cz * 0.32);
  // Half-vector cho ánh sáng phản chiếu dịu
  const hx = -0.24, hy = -0.20, hz = 0.95;
  const spec = Math.pow(Math.max(0, cx * hx + cy * hy + cz * hz), 16);
  const shade = 0.64 + 0.38 * dotKey + 0.10 * dotRim;
  const sheen = 28 * spec;
  const clamp = v => (Number.isFinite(v) ? Math.max(0, Math.min(255, Math.round(v))) : 128);
  return `rgb(${clamp(r0 * shade + sheen)},${clamp(g0 * shade + sheen)},${clamp(b0 * shade + sheen)})`;
}

function renderGraph3DContourSVG(spec, fn) {
  const xMin = Number(spec.xMin), xMax = Number(spec.xMax);
  const yMin = Number(spec.yMin), yMax = Number(spec.yMax);
  const zMin = Number(spec.zMin), zMax = Number(spec.zMax);
  const W = 480, H = 350;
  const padL = 44, padR = 54, padT = 26, padB = 38;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const sx = x => padL + ((x - xMin) / (xMax - xMin)) * plotW;
  const sy = y => padT + ((yMax - y) / (yMax - yMin)) * plotH;
  const f = n => Number(n.toFixed(2));

  const G = 42;
  const grid = Array.from({ length: G + 1 }, (_, iy) => {
    const y = yMin + ((yMax - yMin) * iy) / G;
    return Array.from({ length: G + 1 }, (__, ix) => {
      const x = xMin + ((xMax - xMin) * ix) / G;
      const z = fn({ x, y });
      return Number.isFinite(z) ? z : NaN;
    });
  });

  const parts = [`<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>`];
  parts.push(`<rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1"/>`);

  const cellW = plotW / G;
  const cellH = plotH / G;
  const tiles = [];
  for (let iy = 0; iy < G; iy++) {
    for (let ix = 0; ix < G; ix++) {
      const avg = (grid[iy][ix] + grid[iy][ix + 1] + grid[iy + 1][ix] + grid[iy + 1][ix + 1]) / 4;
      if (!Number.isFinite(avg)) continue;
      const t = (avg - zMin) / (zMax - zMin || 1);
      const px = f(padL + ix * cellW);
      const py = f(padT + (G - 1 - iy) * cellH);
      tiles.push(`<rect x="${px}" y="${py}" width="${f(cellW + 0.5)}" height="${f(cellH + 0.5)}" fill="${heightColor(t)}" fill-opacity="0.28"/>`);
    }
  }
  parts.push(`<g>${tiles.join('')}</g>`);

  const levels = 11;
  const segs = [];
  for (let li = 1; li < levels; li++) {
    const lv = zMin + ((zMax - zMin) * li) / levels;
    const isZero = Math.abs(lv) < (zMax - zMin) / (levels * 2);
    const stroke = isZero ? '#0f172a' : '#1e3a5f';
    const sw = isZero ? '1.35' : '0.85';
    const pathD = [];
    for (let iy = 0; iy < G; iy++) {
      for (let ix = 0; ix < G; ix++) {
        const z00 = grid[iy][ix], z10 = grid[iy][ix + 1], z11 = grid[iy + 1][ix + 1], z01 = grid[iy + 1][ix];
        if (![z00, z10, z11, z01].every(Number.isFinite)) continue;
        const x0 = xMin + ((xMax - xMin) * ix) / G, x1 = xMin + ((xMax - xMin) * (ix + 1)) / G;
        const y0 = yMin + ((yMax - yMin) * iy) / G, y1 = yMin + ((yMax - yMin) * (iy + 1)) / G;
        const pts = [];
        const interp = (a, b, za, zb) => a + ((lv - za) / (zb - za || 1e-9)) * (b - a);
        if ((z00 - lv) * (z10 - lv) < 0) pts.push([interp(x0, x1, z00, z10), y0]);
        if ((z10 - lv) * (z11 - lv) < 0) pts.push([x1, interp(y0, y1, z10, z11)]);
        if ((z11 - lv) * (z01 - lv) < 0) pts.push([interp(x1, x0, z11, z01), y1]);
        if ((z01 - lv) * (z00 - lv) < 0) pts.push([x0, interp(y1, y0, z01, z00)]);
        if (pts.length >= 2) {
          pathD.push(`M${f(sx(pts[0][0]))} ${f(sy(pts[0][1]))}L${f(sx(pts[1][0]))} ${f(sy(pts[1][1]))}`);
        }
      }
    }
    if (pathD.length) {
      segs.push(`<path d="${pathD.join('')}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-opacity="0.82"/>`);
    }
  }
  parts.push(`<g>${segs.join('')}</g>`);

  if (yMin <= 0 && yMax >= 0) {
    parts.push(`<line x1="${padL}" y1="${f(sy(0))}" x2="${padL + plotW}" y2="${f(sy(0))}" stroke="#334155" stroke-width="1" stroke-dasharray="3 3"/>`);
  }
  if (xMin <= 0 && xMax >= 0) {
    parts.push(`<line x1="${f(sx(0))}" y1="${padT}" x2="${f(sx(0))}" y2="${padT + plotH}" stroke="#334155" stroke-width="1" stroke-dasharray="3 3"/>`);
  }

  const xStep = niceStep(xMax - xMin, 5);
  const yStep = niceStep(yMax - yMin, 5);
  for (let x = Math.ceil(xMin / xStep) * xStep, guard = 0; x <= xMax + 1e-9 && guard < 120; x += xStep, guard++) {
    parts.push(`<text x="${f(sx(x))}" y="${padT + plotH + 15}" text-anchor="middle" font-family="Times New Roman,serif" font-size="11" fill="#334155">${esc(fmtTick(x))}</text>`);
  }
  for (let y = Math.ceil(yMin / yStep) * yStep, guard = 0; y <= yMax + 1e-9 && guard < 120; y += yStep, guard++) {
    parts.push(`<text x="${padL - 6}" y="${f(sy(y) + 3.5)}" text-anchor="end" font-family="Times New Roman,serif" font-size="11" fill="#334155">${esc(fmtTick(y))}</text>`);
  }
  parts.push(`<text x="${padL + plotW / 2}" y="${H - 6}" text-anchor="middle" font-family="Times New Roman,serif" font-style="italic" font-size="13" fill="#0f172a">x</text>`);
  parts.push(`<text x="14" y="${padT + plotH / 2}" text-anchor="middle" font-family="Times New Roman,serif" font-style="italic" font-size="13" fill="#0f172a">y</text>`);

  const barX = padL + plotW + 12, barW = 10;
  for (let i = 0; i < 20; i++) {
    const t = 1 - i / 19;
    const bh = plotH / 20;
    parts.push(`<rect x="${barX}" y="${f(padT + i * bh)}" width="${barW}" height="${f(bh + 0.6)}" fill="${heightColor(t)}"/>`);
  }
  parts.push(`<rect x="${barX}" y="${padT}" width="${barW}" height="${plotH}" fill="none" stroke="#94a3b8" stroke-width="0.7"/>`);
  parts.push(`<text x="${barX + barW + 4}" y="${padT + 9}" font-family="Times New Roman,serif" font-size="10" fill="#334155">${esc(fmtTick(zMax))}</text>`);
  parts.push(`<text x="${barX + barW + 4}" y="${padT + plotH}" font-family="Times New Roman,serif" font-size="10" fill="#334155">${esc(fmtTick(zMin))}</text>`);

  if (spec.showCritical !== false) {
    const crit = findCriticalPoints3D(fn, xMin, xMax, yMin, yMax);
    for (const cp of crit) {
      const cx = f(sx(cp.x)), cy = f(sy(cp.y));
      parts.push(`<circle cx="${cx}" cy="${cy}" r="4.2" fill="#dc2626" stroke="#ffffff" stroke-width="1.3"/>`);
      parts.push(`<text x="${f(cx + 6)}" y="${f(cy - 6)}" font-family="Segoe UI,sans-serif" font-size="10.5" font-weight="600" fill="#991b1b">(${fmtTick(cp.x)}; ${fmtTick(cp.y)}) ${cp.kind}</text>`);
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(spec.caption || `Đường đồng mức f(x, y) = ${spec.expression}`)}">${parts.join('')}</svg>`;
}

export function renderGraph3DSVG(spec, opts = {}) {
  const { expr, fn } = validateGraphSpec(spec);
  if (spec.style === 'contour') return renderGraph3DContourSVG(spec, fn);

  const xMin = Number(spec.xMin), xMax = Number(spec.xMax);
  const yMin = Number(spec.yMin), yMax = Number(spec.yMax);
  const zMin = Number(spec.zMin), zMax = Number(spec.zMax);
  const yawDeg = Number.isFinite(Number(spec.yaw)) ? Number(spec.yaw) : 36;
  const pitchDeg = Number.isFinite(Number(spec.pitch)) ? Number(spec.pitch) : 26;
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  const W = 500, H = 370;
  const f = n => Number(n.toFixed(2));

  const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
  const cosP = Math.cos(pitch), sinP = Math.sin(pitch);

  // Tự động đóng khung 8 đỉnh hộp tọa độ để không bao giờ bị cắt nhãn ở mọi góc xoay 360°
  function rawProject(nx, ny, nz) {
    const rx = nx * cosY - ny * sinY;
    const ry = nx * sinY + ny * cosY;
    const px = rx;
    const py = -(nz * cosP - ry * sinP);
    const camZ = -(ry * cosP + nz * sinP);
    return { px, py, rx, ry, nz, depth: -camZ, camZ };
  }

  let minPx = Infinity, maxPx = -Infinity, minPy = Infinity, maxPy = -Infinity;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const rp = rawProject(sx, sy, sz);
        if (rp.px < minPx) minPx = rp.px;
        if (rp.px > maxPx) maxPx = rp.px;
        if (rp.py < minPy) minPy = rp.py;
        if (rp.py > maxPy) maxPy = rp.py;
      }
    }
  }
  const padL = 56, padR = 46, padT = 38, padB = 40;
  const availW = W - padL - padR;
  const availH = H - padT - padB;
  const scale = Math.min(availW / (maxPx - minPx || 1), availH / (maxPy - minPy || 1));
  const cx = padL + availW / 2 - ((minPx + maxPx) / 2) * scale;
  const cy = padT + availH / 2 - ((minPy + maxPy) / 2) * scale;

  function project(x, y, z) {
    const nx = ((x - xMin) / (xMax - xMin)) * 2 - 1;
    const ny = ((y - yMin) / (yMax - yMin)) * 2 - 1;
    const clampedZ = Math.max(zMin, Math.min(zMax, z));
    const nz = ((clampedZ - zMin) / (zMax - zMin)) * 2 - 1;
    const rp = rawProject(nx, ny, nz);
    return {
      x: cx + rp.px * scale,
      y: cy + rp.py * scale,
      cx3: rp.px,
      cy3: rp.py,
      cz3: rp.camZ,
      depth: rp.depth,
      t: (clampedZ - zMin) / (zMax - zMin || 1),
    };
  }

  const parts = [];
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>`);

  const floorCorners = [
    { key: '00', x: xMin, y: yMin, p: project(xMin, yMin, zMin), top: project(xMin, yMin, zMax) },
    { key: '10', x: xMax, y: yMin, p: project(xMax, yMin, zMin), top: project(xMax, yMin, zMax) },
    { key: '11', x: xMax, y: yMax, p: project(xMax, yMax, zMin), top: project(xMax, yMax, zMax) },
    { key: '01', x: xMin, y: yMax, p: project(xMin, yMax, zMin), top: project(xMin, yMax, zMax) },
  ];
  const [fc00, fc10, fc11, fc01] = floorCorners;

  // Đáy hộp tọa độ bán trong suốt + lưới đáy mảnh (nhìn từ dưới lên vẫn thấy rõ mặt dưới)
  parts.push(`<polygon points="${f(fc00.p.x)},${f(fc00.p.y)} ${f(fc10.p.x)},${f(fc10.p.y)} ${f(fc11.p.x)},${f(fc11.p.y)} ${f(fc01.p.x)},${f(fc01.p.y)}" fill="#f8fafc" fill-opacity="0.48" stroke="#cbd5e1" stroke-width="0.9"/>`);
  const floorGrid = [];
  for (let k = 1; k < 4; k++) {
    const xv = xMin + ((xMax - xMin) * k) / 4;
    const yv = yMin + ((yMax - yMin) * k) / 4;
    const a = project(xv, yMin, zMin), b = project(xv, yMax, zMin);
    const c = project(xMin, yv, zMin), d = project(xMax, yv, zMin);
    floorGrid.push(`<line x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(b.x)}" y2="${f(b.y)}" stroke="#e2e8f0" stroke-width="0.7"/>`);
    floorGrid.push(`<line x1="${f(c.x)}" y1="${f(c.y)}" x2="${f(d.x)}" y2="${f(d.y)}" stroke="#e2e8f0" stroke-width="0.7"/>`);
  }
  parts.push(`<g>${floorGrid.join('')}</g>`);

  // Chọn 3 cạnh đứng phía sau để vẽ nét đứt và cạnh đứng ngoài cùng bên trái cho trục z
  const byDepthDesc = [...floorCorners].sort((a, b) => b.p.depth - a.p.depth);
  const backCorner = byDepthDesc[0];
  const zAxisCorner = [...floorCorners].sort((a, b) => a.p.x - b.p.x)[0];
  for (const fc of byDepthDesc.slice(0, 3)) {
    const isZ = fc === zAxisCorner;
    parts.push(`<line x1="${f(fc.p.x)}" y1="${f(fc.p.y)}" x2="${f(fc.top.x)}" y2="${f(fc.top.y)}" stroke="${isZ ? '#475569' : '#cbd5e1'}" stroke-width="${isZ ? '1.15' : '0.85'}"${isZ ? '' : ' stroke-dasharray="3 3"'}/>`);
  }
  if (!byDepthDesc.slice(0, 3).includes(zAxisCorner)) {
    parts.push(`<line x1="${f(zAxisCorner.p.x)}" y1="${f(zAxisCorner.p.y)}" x2="${f(zAxisCorner.top.x)}" y2="${f(zAxisCorner.top.y)}" stroke="#475569" stroke-width="1.15"/>`);
  }
  // Nét trên nối từ góc sau cùng tới 2 góc kề sau (tạo khung hộp không gian rõ ràng)
  const backIdx = floorCorners.indexOf(backCorner);
  const backPrev = floorCorners[(backIdx + 3) % 4];
  const backNext = floorCorners[(backIdx + 1) % 4];
  parts.push(`<line x1="${f(backCorner.top.x)}" y1="${f(backCorner.top.y)}" x2="${f(backPrev.top.x)}" y2="${f(backPrev.top.y)}" stroke="#e2e8f0" stroke-width="0.8" stroke-dasharray="3 3"/>`);
  parts.push(`<line x1="${f(backCorner.top.x)}" y1="${f(backCorner.top.y)}" x2="${f(backNext.top.x)}" y2="${f(backNext.top.y)}" stroke="#e2e8f0" stroke-width="0.8" stroke-dasharray="3 3"/>`);

  // Chọn 2 cạnh đáy phía trước (lưu nhãn để vẽ nổi sau bề mặt, có viền trắng chống chìm)
  const frontCorner = byDepthDesc[3];
  const frontIdx = floorCorners.indexOf(frontCorner);
  const frontNeighbors = [floorCorners[(frontIdx + 3) % 4], floorCorners[(frontIdx + 1) % 4]];
  const floorCenterX = (fc00.p.x + fc10.p.x + fc11.p.x + fc01.p.x) / 4;
  const floorCenterY = (fc00.p.y + fc10.p.y + fc11.p.y + fc01.p.y) / 4;
  const axisOverlay = [];
  for (const nb of frontNeighbors) {
    const isXEdge = Math.abs(nb.x - frontCorner.x) > Math.abs(nb.y - frontCorner.y);
    const labelText = isXEdge ? `x (${fmtTick(xMin)}..${fmtTick(xMax)})` : `y (${fmtTick(yMin)}..${fmtTick(yMax)})`;
    parts.push(`<line x1="${f(frontCorner.p.x)}" y1="${f(frontCorner.p.y)}" x2="${f(nb.p.x)}" y2="${f(nb.p.y)}" stroke="#1e293b" stroke-width="1.25"/>`);
    const mx = (frontCorner.p.x + nb.p.x) / 2;
    const my = (frontCorner.p.y + nb.p.y) / 2;
    const ox = mx - floorCenterX, oy = my - floorCenterY;
    const olen = Math.hypot(ox, oy) || 1;
    let lx = mx + (ox / olen) * 20;
    let ly = my + (oy / olen) * 16 + 5;
    // Tránh chồng lên cụm nhãn trục z ở góc trái nhất
    if (Math.abs(lx - zAxisCorner.top.x) < 58 && Math.abs(ly - zAxisCorner.top.y) < 28) {
      ly = Math.max(ly, zAxisCorner.p.y + 18);
    }
    lx = Math.max(36, Math.min(W - 36, lx));
    ly = Math.max(26, Math.min(H - 8, ly));
    const anchor = ox < -14 ? 'end' : ox > 14 ? 'start' : 'middle';
    axisOverlay.push(`<text x="${f(lx)}" y="${f(ly)}" text-anchor="${anchor}" font-family="Times New Roman,serif" font-style="italic" font-size="13" fill="#0f172a" paint-order="stroke" stroke="#ffffff" stroke-width="3.6" stroke-linejoin="round">${esc(labelText)}</text>`);
  }
  const zTipDir = zAxisCorner.top.y <= zAxisCorner.p.y ? -1 : 1;
  const zLabelY = Math.max(20, Math.min(H - 10, zAxisCorner.top.y + zTipDir * 11));
  axisOverlay.push(`<text x="${f(zAxisCorner.top.x)}" y="${f(zLabelY)}" text-anchor="middle" font-family="Times New Roman,serif" font-style="italic" font-size="13.5" fill="#0f172a" paint-order="stroke" stroke="#ffffff" stroke-width="3.4" stroke-linejoin="round">z</text>`);
  axisOverlay.push(`<text x="${f(zAxisCorner.top.x - 8)}" y="${f(zAxisCorner.top.y + 4)}" text-anchor="end" font-family="Times New Roman,serif" font-size="10" fill="#475569" paint-order="stroke" stroke="#ffffff" stroke-width="3" stroke-linejoin="round">${esc(fmtTick(zMax))}</text>`);
  axisOverlay.push(`<text x="${f(zAxisCorner.p.x - 8)}" y="${f(zAxisCorner.p.y + 4)}" text-anchor="end" font-family="Times New Roman,serif" font-size="10" fill="#475569" paint-order="stroke" stroke="#ffffff" stroke-width="3" stroke-linejoin="round">${esc(fmtTick(zMin))}</text>`);

  // Lưới bề mặt độ phân giải cao & cắt biên z mượt theo giao tuyến thực (không còn bậc thang răng cưa)
  const interactive = Boolean(opts?.interactive);
  const N = interactive ? 26 : 48;
  const gridStride = interactive ? 5 : 8;
  const rawGrid = Array.from({ length: N + 1 }, (_, i) => {
    const x = xMin + ((xMax - xMin) * i) / N;
    return Array.from({ length: N + 1 }, (__, j) => {
      const y = yMin + ((yMax - yMin) * j) / N;
      const z = fn({ x, y });
      return Number.isFinite(z) ? { x, y, z } : null;
    });
  });

  function clipPolyByZ(poly, bound, keepAbove) {
    if (!poly.length) return [];
    const inside = v => (keepAbove ? v.z >= bound : v.z <= bound);
    const out = [];
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k];
      const b = poly[(k + 1) % poly.length];
      const inA = inside(a), inB = inside(b);
      if (inA && inB) {
        out.push(b);
      } else if (inA && !inB) {
        const ratio = (bound - a.z) / (b.z - a.z || 1e-12);
        out.push({ x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio, z: bound });
      } else if (!inA && inB) {
        const ratio = (bound - a.z) / (b.z - a.z || 1e-12);
        out.push({ x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio, z: bound });
        out.push(b);
      }
    }
    return out;
  }

  function projectRaw(v) {
    const nx = ((v.x - xMin) / (xMax - xMin)) * 2 - 1;
    const ny = ((v.y - yMin) / (yMax - yMin)) * 2 - 1;
    const nz = ((v.z - zMin) / (zMax - zMin)) * 2 - 1;
    const rp = rawProject(nx, ny, nz);
    return {
      x: cx + rp.px * scale,
      y: cy + rp.py * scale,
      cx3: rp.px,
      cy3: rp.py,
      cz3: rp.camZ,
      depth: rp.depth,
      t: (v.z - zMin) / (zMax - zMin || 1),
    };
  }

  const quads = [];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const r00 = rawGrid[i][j], r10 = rawGrid[i + 1][j], r11 = rawGrid[i + 1][j + 1], r01 = rawGrid[i][j + 1];
      if (!r00 || !r10 || !r11 || !r01) continue;
      // Bỏ qua các ô nằm hoàn toàn ngoài hộp [zMin, zMax] để không tạo mảng phẳng giả
      if (Math.min(r00.z, r10.z, r11.z, r01.z) > zMax || Math.max(r00.z, r10.z, r11.z, r01.z) < zMin) continue;
      let poly = clipPolyByZ([r00, r10, r11, r01], zMin, true);
      poly = clipPolyByZ(poly, zMax, false);
      if (poly.length < 3) continue;

      const projVerts = poly.map(projectRaw);
      let sumDepth = 0, sumT = 0;
      for (const pv of projVerts) { sumDepth += pv.depth; sumT += pv.t; }
      const depth = sumDepth / projVerts.length;
      const avgT = sumT / projVerts.length;

      // Pháp tuyến mượt tính trực tiếp từ bề mặt thực chưa bị kẹp (smooth analytic-like shading)
      const u0 = projectRaw(r00), u1 = projectRaw(r10), u2 = projectRaw(r01);
      const ux = u1.cx3 - u0.cx3, uy = u1.cy3 - u0.cy3, uz = u1.cz3 - u0.cz3;
      const vx = u2.cx3 - u0.cx3, vy = u2.cy3 - u0.cy3, vz = u2.cz3 - u0.cz3;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const nlen = Math.hypot(nx, ny, nz);
      if (Number.isFinite(nlen) && nlen > 1e-12) {
        nx /= nlen; ny /= nlen; nz /= nlen;
      } else {
        nx = 0; ny = 0; nz = 1;
      }

      const fill = shadedHeightColor(avgT, nx, ny, nz);
      const fullInside = poly.length === 4
        && r00.z >= zMin && r00.z <= zMax
        && r10.z >= zMin && r10.z <= zMax
        && r11.z >= zMin && r11.z <= zMax
        && r01.z >= zMin && r01.z <= zMax;
      quads.push({
        verts: projVerts,
        depth,
        fill,
        fullInside,
        lineI: fullInside && i % gridStride === 0,
        lineIEnd: fullInside && i === N - 1,
        lineJ: fullInside && j % gridStride === 0,
        lineJEnd: fullInside && j === N - 1,
      });
    }
  }
  quads.sort((a, b) => b.depth - a.depth);

  // Vẽ mặt liền khối siêu mịn + đường lưới đồng mức thưa tôn trọng chiều sâu
  const meshHtml = quads.map(q => {
    const ptsStr = q.verts.map(v => `${f(v.x)},${f(v.y)}`).join(' ');
    let out = `<polygon points="${ptsStr}" fill="${q.fill}" stroke="${q.fill}" stroke-width="0.55" stroke-linejoin="round"/>`;
    if (q.fullInside) {
      const [p00, p10, p11, p01] = q.verts;
      if (q.lineI) out += `<line x1="${f(p00.x)}" y1="${f(p00.y)}" x2="${f(p01.x)}" y2="${f(p01.y)}" stroke="#0f172a" stroke-opacity="0.11" stroke-width="0.55"/>`;
      if (q.lineIEnd) out += `<line x1="${f(p10.x)}" y1="${f(p10.y)}" x2="${f(p11.x)}" y2="${f(p11.y)}" stroke="#0f172a" stroke-opacity="0.14" stroke-width="0.6"/>`;
      if (q.lineJ) out += `<line x1="${f(p00.x)}" y1="${f(p00.y)}" x2="${f(p10.x)}" y2="${f(p10.y)}" stroke="#0f172a" stroke-opacity="0.11" stroke-width="0.55"/>`;
      if (q.lineJEnd) out += `<line x1="${f(p01.x)}" y1="${f(p01.y)}" x2="${f(p11.x)}" y2="${f(p11.y)}" stroke="#0f172a" stroke-opacity="0.14" stroke-width="0.6"/>`;
    }
    return out;
  });
  parts.push(`<g class="graph-3d-mesh">${meshHtml.join('')}</g>`);
  parts.push(`<g class="graph-3d-axis-labels">${axisOverlay.join('')}</g>`);

  const critList = spec.showCritical !== false ? findCriticalPoints3D(fn, xMin, xMax, yMin, yMax) : [];
  for (const cp of critList) {
    if (cp.z < zMin - 0.5 || cp.z > zMax + 0.5) continue;
    const pt = project(cp.x, cp.y, cp.z);
    const fl = project(cp.x, cp.y, zMin);
    parts.push(`<line x1="${f(fl.x)}" y1="${f(fl.y)}" x2="${f(pt.x)}" y2="${f(pt.y)}" stroke="#dc2626" stroke-width="1" stroke-dasharray="2.5 2.5" stroke-opacity="0.78"/>`);
    parts.push(`<circle cx="${f(pt.x)}" cy="${f(pt.y)}" r="4.3" fill="#dc2626" stroke="#ffffff" stroke-width="1.5"/>`);
    parts.push(`<text x="${f(pt.x + 8)}" y="${f(pt.y - 6)}" font-family="Segoe UI,sans-serif" font-size="10.8" font-weight="700" fill="#991b1b" paint-order="stroke" stroke="#ffffff" stroke-width="3.2" stroke-linejoin="round">(${fmtTick(cp.x)}; ${fmtTick(cp.y)}; ${fmtTick(cp.z)}) ${cp.kind}</text>`);
  }

  const titleTxt = `z = ${expr.length > 34 ? expr.slice(0, 33) + '…' : expr}`;
  parts.push(`<text x="16" y="23" font-family="Times New Roman,serif" font-style="italic" font-size="13.5" fill="#0f4c81">${formatMathSVGMarkup(titleTxt)}</text>`);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(spec.caption || `Đồ thị mặt z = ${expr}`)}">${parts.join('')}</svg>`;
}

export function renderChartSVG(spec) {
  const { chartType, items } = validateGraphSpec(spec);
  const unit = String(spec.unit || '').trim();
  const W = 480, H = 320;
  const f = n => Number(n.toFixed(2));

  if (chartType === 'pie') {
    const total = items.reduce((s, it) => s + Number(it.value), 0) || 1;
    const cx = 160, cy = 162, r = 108;
    const parts = [`<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>`];
    let angle = -Math.PI / 2;
    items.forEach((it, idx) => {
      const val = Number(it.value);
      const frac = val / total;
      const nextAngle = angle + frac * Math.PI * 2;
      const x1 = cx + r * Math.cos(angle), y1 = cy + r * Math.sin(angle);
      const x2 = cx + r * Math.cos(nextAngle), y2 = cy + r * Math.sin(nextAngle);
      const largeArc = frac > 0.5 ? 1 : 0;
      const color = CHART_COLORS[idx % CHART_COLORS.length];
      parts.push(`<path d="M${cx} ${cy}L${f(x1)} ${f(y1)}A${r} ${r} 0 ${largeArc} 1 ${f(x2)} ${f(y2)}Z" fill="${color}" stroke="#ffffff" stroke-width="1.5"/>`);
      if (frac >= 0.06) {
        const mid = (angle + nextAngle) / 2;
        const lx = cx + r * 0.64 * Math.cos(mid);
        const ly = cy + r * 0.64 * Math.sin(mid);
        parts.push(`<text x="${f(lx)}" y="${f(ly + 4)}" text-anchor="middle" font-family="Segoe UI,sans-serif" font-size="11" font-weight="700" fill="#ffffff">${fmtTick(frac * 100)}%</text>`);
      }
      // Right legend
      const ly = 56 + idx * 24;
      const shortLbl = it.label.length > 18 ? it.label.slice(0, 17) + '…' : it.label;
      parts.push(`<rect x="294" y="${ly - 10}" width="11" height="11" rx="2" fill="${color}"/>`);
      parts.push(`<text x="311" y="${ly}" font-family="Times New Roman,serif" font-size="12" fill="#1e293b">${esc(shortLbl)} (${fmtTick(val)}${unit ? ' ' + esc(unit) : ''})</text>`);
      angle = nextAngle;
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" class="graph-chart-svg is-pie" role="img" aria-label="${esc(spec.caption || 'Biểu đồ tròn')}">${parts.join('')}</svg>`;
  }

  const padL = 52, padR = 24, padT = 30, padB = 56;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const vals = items.map(it => Number(it.value));
  const minVal = Math.min(0, ...vals);
  const maxVal = Math.max(0, ...vals);
  const span = Math.max(1e-3, maxVal - minVal);
  const yStep = niceStep(span, 5);
  const yLo = Math.floor(minVal / yStep) * yStep;
  const yHi = Math.ceil((maxVal + span * 0.12) / yStep) * yStep || yStep;
  const sy = v => padT + ((yHi - v) / (yHi - yLo)) * plotH;
  const zeroY = sy(0);

  const parts = [`<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>`];
  for (let y = yLo, guard = 0; y <= yHi + yStep * 1e-6 && guard < 120; y += yStep, guard++) {
    const py = f(sy(y));
    parts.push(`<line x1="${padL}" y1="${py}" x2="${padL + plotW}" y2="${py}" stroke="#e2e8f0" stroke-width="0.8"/>`);
    parts.push(`<text x="${padL - 7}" y="${f(py + 3.5)}" text-anchor="end" font-family="Times New Roman,serif" font-size="11" fill="#334155">${esc(fmtTick(y))}</text>`);
  }
  parts.push(`<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#1e293b" stroke-width="1.2"/>`);
  parts.push(`<line x1="${padL}" y1="${f(zeroY)}" x2="${padL + plotW}" y2="${f(zeroY)}" stroke="#1e293b" stroke-width="1.2"/>`);
  if (unit) {
    parts.push(`<text x="${padL}" y="${padT - 10}" font-family="Times New Roman,serif" font-style="italic" font-size="11.5" fill="#334155">Đơn vị: ${esc(unit)}</text>`);
  }

  const slotW = plotW / items.length;
  if (chartType === 'bar') {
    const barW = Math.min(46, Math.max(16, slotW * 0.58));
    items.forEach((it, idx) => {
      const val = Number(it.value);
      const cx = padL + slotW * (idx + 0.5);
      const bx = cx - barW / 2;
      const yTop = val >= 0 ? sy(val) : zeroY;
      const bh = Math.max(1.5, Math.abs(sy(val) - zeroY));
      const color = CHART_COLORS[idx % CHART_COLORS.length];
      parts.push(`<rect x="${f(bx)}" y="${f(yTop)}" width="${f(barW)}" height="${f(bh)}" rx="3" fill="${color}" fill-opacity="0.88"/>`);
      parts.push(`<text x="${f(cx)}" y="${f(val >= 0 ? yTop - 5 : yTop + bh + 12)}" text-anchor="middle" font-family="Segoe UI,sans-serif" font-size="11" font-weight="700" fill="#0f172a">${esc(fmtTick(val))}</text>`);
      const lbl = it.label.length > 14 ? it.label.slice(0, 13) + '…' : it.label;
      parts.push(`<text x="${f(cx)}" y="${padT + plotH + 18}" text-anchor="middle" font-family="Times New Roman,serif" font-size="11" fill="#1e293b">${esc(lbl)}</text>`);
    });
  } else {
    const pts = items.map((it, idx) => ({
      x: padL + slotW * (idx + 0.5),
      y: sy(Number(it.value)),
      val: Number(it.value),
      label: it.label,
    }));
    const polyPts = pts.map(p => `${f(p.x)},${f(p.y)}`).join(' ');
    const areaPts = `${f(pts[0].x)},${f(zeroY)} ${polyPts} ${f(pts[pts.length - 1].x)},${f(zeroY)}`;
    parts.push(`<polygon points="${areaPts}" fill="#0f4c81" fill-opacity="0.1"/>`);
    parts.push(`<polyline points="${polyPts}" fill="none" stroke="#0f4c81" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`);
    pts.forEach(p => {
      parts.push(`<circle cx="${f(p.x)}" cy="${f(p.y)}" r="4" fill="#0f4c81" stroke="#ffffff" stroke-width="1.5"/>`);
      parts.push(`<text x="${f(p.x)}" y="${f(p.y - 9)}" text-anchor="middle" font-family="Segoe UI,sans-serif" font-size="11" font-weight="700" fill="#0f172a">${esc(fmtTick(p.val))}</text>`);
      const lbl = p.label.length > 14 ? p.label.slice(0, 13) + '…' : p.label;
      parts.push(`<text x="${f(p.x)}" y="${padT + plotH + 18}" text-anchor="middle" font-family="Times New Roman,serif" font-size="11" fill="#1e293b">${esc(lbl)}</text>`);
    });
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" class="graph-chart-svg is-${chartType}" role="img" aria-label="${esc(spec.caption || 'Biểu đồ số liệu')}">${parts.join('')}</svg>`;
}
