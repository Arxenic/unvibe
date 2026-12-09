// Pure helpers for the workbench's explanation panel. No DOM, no imports, so they can be tested with `node --test`.

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const list = (v, max, each) => (Array.isArray(v) ? v.map((x) => text(x, each)).filter(Boolean).slice(0, max) : []);

// Cleans the optional `functions` list an AI returned for one lesson.
// Keeps only functions that sit inside the lesson's lines and have a purpose; clamps ranges; caps sizes.
// Old saved lessons have no `functions`: this returns [].
export function cleanFunctions(raw, first, last) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const f of raw) {
    if (!f || typeof f !== 'object') continue;
    const name = text(f.name, 80), purpose = text(f.purpose, 400);
    const a = Number.isInteger(f.startLine) ? f.startLine : NaN, b = Number.isInteger(f.endLine) ? f.endLine : NaN;
    if (!name || !purpose || Number.isNaN(a) || Number.isNaN(b)) continue;
    const startLine = Math.max(first, a), endLine = Math.min(last, Math.max(a, b));
    if (startLine > last || endLine < first || startLine > endLine) continue;
    out.push({
      name, startLine, endLine, purpose,
      inputs: list(f.inputs, 8, 160), returns: text(f.returns, 200),
      sideEffects: text(f.sideEffects, 240), calledBy: list(f.calledBy, 8, 120),
    });
    if (out.length >= 40) break;
  }
  return out.sort((x, y) => x.startLine - y.startLine || y.endLine - x.endLine);
}

// The innermost function that contains line n (smallest range wins), or null.
export function functionAt(functions, n) {
  if (!Array.isArray(functions)) return null;
  let best = null;
  for (const f of functions) {
    if (f.startLine <= n && f.endLine >= n && (!best || f.endLine - f.startLine < best.endLine - best.startLine)) best = f;
  }
  return best;
}

// "line 4" or "lines 4–9"
export function lineLabel(a, b) { return a === b ? `line ${a}` : `lines ${a}–${b}`; }
