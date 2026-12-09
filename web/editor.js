// Ghost-typing editor: the learner's real code is shown faintly and they type over it.
// Modes: copy (all visible), gaps (key lines hidden), recall (all hidden; write from the spec).
// Lines marked "auto" (long data, comments) are filled in for them.

const KW = new Set(('import from export default as async await function return const let var if else for while do switch case break continue ' +
  'class extends new this super try catch finally throw typeof instanceof in of yield static get set public private protected readonly ' +
  'interface type enum implements namespace declare abstract def lambda pass elif except raise with not and or is None True False self ' +
  'func package struct map chan go defer range fn pub mut impl trait use mod match loop where echo require include namespace null true false ' +
  'void int string bool float double char long using select insert update delete where join create table values').split(' '));

// Line-by-line colouring that remembers multi-line comments and strings.
function tokenize(lines) {
  let state = null; // null | 'block' (/* */) | 'tpl' (`...`) | 'py3' (""" / ''') | 'html' (<!-- -->)
  return lines.map((line) => {
    const cls = new Array(line.length).fill('');
    let i = 0;
    const fill = (a, b, c) => { for (let k = a; k < b; k++) cls[k] = c; };
    while (i < line.length) {
      if (state) {
        const endTok = { block: '*/', tpl: '`', py3: line.includes('"""') ? '"""' : "'''", html: '-->' }[state];
        let j = i;
        while (j < line.length) { if (line.startsWith(endTok, j) && (state !== 'tpl' || line[j - 1] !== '\\')) break; j++; }
        if (j < line.length) { fill(i, j + endTok.length, state === 'block' || state === 'html' ? 'com' : 'str'); i = j + endTok.length; state = null; }
        else { fill(i, line.length, state === 'block' || state === 'html' ? 'com' : 'str'); i = line.length; }
        continue;
      }
      const rest = line.slice(i);
      if (rest.startsWith('/*')) { state = 'block'; fill(i, i + 2, 'com'); i += 2; continue; }
      if (rest.startsWith('<!--')) { state = 'html'; fill(i, i + 4, 'com'); i += 4; continue; }
      if (rest.startsWith('"""') || rest.startsWith("'''")) { state = 'py3'; fill(i, i + 3, 'str'); i += 3; continue; }
      if (rest.startsWith('//') || (rest[0] === '#' && !/^#[\w[{!(]/.test(rest) && (i === 0 || /\s/.test(line[i - 1])))) { fill(i, line.length, 'com'); break; }
      const c = line[i];
      if (c === '`') { state = 'tpl'; cls[i] = 'str'; i++; continue; }
      if (c === '"' || c === "'") {
        let j = i + 1; while (j < line.length && line[j] !== c) { if (line[j] === '\\') j++; j++; }
        fill(i, Math.min(line.length, j + 1), 'str'); i = j + 1; continue;
      }
      const w = rest.match(/^[A-Za-z_$][\w$]*/);
      if (w) { if (KW.has(w[0])) fill(i, i + w[0].length, 'kw'); i += w[0].length; continue; }
      const n = rest.match(/^\d[\d_.]*/);
      if (n) { fill(i, i + n[0].length, 'num'); i += n[0].length; continue; }
      i++;
    }
    return cls;
  });
}

// Lines that are only comments or docstrings (notes for people, not code that runs).
export function commentLines(lines, first) {
  const tok = tokenize(lines), out = [];
  let doc = null; // closing quotes of a docstring we're inside
  lines.forEach((line, i) => {
    const t = line.trim();
    if (!t) { if (doc) out.push(first + i); return; } // blank lines inside a docstring belong to it
    const cls = tok[i].filter((_, c) => line[c] !== ' ' && line[c] !== '\t');
    if (doc) { out.push(first + i); if (t.includes(doc)) doc = null; return; }
    if (cls.length && cls.every((c) => c === 'com')) { out.push(first + i); return; }
    const q = t.startsWith('"""') ? '"""' : t.startsWith("'''") ? "'''" : null;
    if (q && cls.every((c) => c === 'str')) { out.push(first + i); if (!(t.length > 3 && t.endsWith(q))) doc = q; }
  });
  return out;
}

const esc = (c) => (c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '&' ? '&amp;' : c);

export class GhostEditor {
  constructor(root, { lines, firstLine, typed = '', auto = [], gaps = [], skipComments = true, onChange, onLine, onComplete, onInspect, onToast, onGaps }) {
    this.root = root; this.lines = lines; this.first = firstLine;
    this.target = lines.join('\n');
    this.starts = []; { let p = 0; for (const l of lines) { this.starts.push(p); p += l.length + 1; } }
    this.tok = tokenize(lines);
    this.baseAuto = new Set(auto); // lines the explanation marked "filled in for you"
    this.comments = new Set(commentLines(lines, firstLine));
    this.skipComments = skipComments;
    this.gaps = new Set(gaps);   // absolute line numbers hidden in gaps mode
    this.gapHistory = [];        // earlier gap sets (for Back), with the typing done on each
    this.skipped = new Set();    // gaps jumped over with Next (not counted as filled)
    this.revealed = new Set();
    this.mode = 'copy';
    this.refreshAuto();
    this.keys = 0; this.misses = 0; this.inspect = null;
    this.blk = null; this.fnr = null;
    this.cb = { onChange, onLine, onComplete, onInspect, onToast, onGaps };
    this.typed = this.target.startsWith(typed) || this.firstErr(typed) === -1 ? typed.slice(0, this.target.length) : '';
    this.completed = false;
    this.build();
    this.fillAuto();
    this.renderRange(0, this.rows.length - 1); // caller runs after() once it holds the instance
    this.bind();
  }

  // Lines filled in for the learner: marked ones, comments (if skipped), and in Fill gaps every line that isn't a gap.
  refreshAuto() {
    const a = new Set(this.baseAuto);
    if (this.skipComments) for (const n of this.comments) a.add(n);
    if (this.mode === 'gaps') this.lines.forEach((_, i) => { const n = this.first + i; if (!this.gaps.has(n) || this.comments.has(n)) a.add(n); });
    this.auto = a;
  }
  valid(t) { return this.target.startsWith(t) || this.firstErr(t) === -1 ? (t || '').slice(0, this.target.length) : ''; }
  firstErr(t = this.typed) { for (let i = 0; i < t.length; i++) if (t[i] !== this.target[i]) return i; return -1; }
  lineIdx(pos) { let lo = 0, hi = this.starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.starts[mid] <= pos) lo = mid; else hi = mid - 1; } return lo; }
  curLine() { return this.first + this.lineIdx(Math.min(this.typed.length, this.target.length - 1)); }
  correctCount() { const e = this.firstErr(); return e === -1 ? this.typed.length : e; }
  hidden(n) { return !this.revealed.has(n) && !this.auto.has(n) && (this.mode === 'recall' || (this.mode === 'gaps' && this.gaps.has(n))); }

  build() {
    this.root.innerHTML = '<div class="hint">click here and start typing</div>';
    this.rows = this.lines.map((_, i) => {
      const n = this.first + i;
      const d = document.createElement('div');
      d.className = 'ln' + (this.auto.has(n) ? ' auto' : '');
      d.dataset.line = n;
      d.innerHTML = `<span class="no">${n}</span><span class="code"></span>`;
      this.root.appendChild(d);
      return d;
    });
  }

  renderLine(i) {
    const row = this.rows[i]; if (!row) return;
    const n = this.first + i, ln = this.lines[i], start = this.starts[i];
    const hid = this.hidden(n), isAuto = this.auto.has(n);
    const cur = this.typed.length;
    const hasNL = start + ln.length < this.target.length;
    let html = '', run = '', runCls = null;
    const special = (c) => /\b(cur|eol)\b/.test(c || '');
    const flush = () => { if (runCls != null && (run || special(runCls))) html += `<span class="${runCls}">${run}</span>`; run = ''; };
    const push = (cls, txt) => { if (cls !== runCls || special(cls) || special(runCls)) { flush(); runCls = cls; } run += txt; };
    for (let c = 0; c < ln.length + (hasNL ? 1 : 0); c++) {
      const g = start + c, ch = ln[c] ?? '\n', nl = c >= ln.length;
      let cls, txt;
      if (g < this.typed.length) {
        const t = this.typed[g];
        if (t === ch) { cls = isAuto ? 'af' : 'ok ' + (this.tok[i][c] || ''); txt = nl ? '' : esc(ch); }
        else { cls = 'bad'; txt = t === '\n' ? '↵' : t === ' ' ? '·' : esc(t); }
      } else {
        cls = ch === ' ' ? 'sp' : hid ? 'hid' : 'gh'; txt = nl ? '' : esc(ch);
      }
      if (g === cur) cls += ' cur';
      if (nl) cls += ' eol';
      push(cls.trim(), txt);
    }
    flush(); runCls = null;
    if (!hasNL && cur >= this.target.length && i === this.lines.length - 1) html += '<span class="cur eol"></span>';
    if (!ln.length && !hasNL && cur === start) html += '<span class="cur eol"></span>';
    row.lastChild.innerHTML = html;
    const active = n === this.curLine();
    row.classList.toggle('active', active);
    row.classList.toggle('insp', this.inspect === n);
    this.paintMarks(row, n);
  }

  // Marks which lines the right-hand explanation is about: the explained block (strong) and the function around it (faint).
  // Classes only; no text changes, so typing and the cursor are unaffected.
  paintMarks(row, n) {
    const b = this.blk, f = this.fnr;
    const inB = !!b && n >= b[0] && n <= b[1], inF = !!f && n >= f[0] && n <= f[1];
    row.classList.toggle('blk', inB);
    row.classList.toggle('blk-s', inB && n === b[0]);
    row.classList.toggle('blk-e', inB && n === b[1]);
    row.classList.toggle('fn', inF && !inB);
  }
  // blk / fn = [startLine, endLine] in the file's own line numbers, or null to clear.
  markRanges(blk, fn) {
    const same = (a, b) => (a === b) || (a && b && a[0] === b[0] && a[1] === b[1]);
    if (same(blk, this.blk) && same(fn, this.fnr)) return;
    this.blk = blk || null; this.fnr = fn || null;
    this.rows.forEach((row, i) => this.paintMarks(row, this.first + i));
  }
  renderAll() { for (let i = 0; i < this.rows.length; i++) this.renderLine(i); this.after(); }
  renderRange(a, b) { for (let i = Math.max(0, a); i <= Math.min(this.rows.length - 1, b); i++) this.renderLine(i); }

  after() {
    this.cb.onChange?.(this);
    this.cb.onLine?.(this.inspect ?? this.curLine());
    if (!this.completed && this.typed === this.target) { this.completed = true; this.cb.onComplete?.(this); }
  }

  scrollToCursor() {
    const row = this.rows[this.lineIdx(Math.min(this.typed.length, this.target.length - 1))]; if (!row) return;
    const r = row.getBoundingClientRect(), er = this.root.getBoundingClientRect();
    if (r.bottom > er.bottom - 40) this.root.scrollTop += r.bottom - er.bottom + 90;
    else if (r.top < er.top + 10) this.root.scrollTop -= er.top - r.top + 60;
    const cur = row.querySelector('.cur');
    if (cur) {
      const c = cur.getBoundingClientRect();
      if (c.right > er.right - 40) this.root.scrollLeft += c.right - er.right + 120;
      else if (c.left < er.left + 60) this.root.scrollLeft = Math.max(0, this.root.scrollLeft - (er.left + 60 - c.left) - 120);
    }
  }

  // auto-filled lines + indentation after a newline
  fillAuto() {
    let guard = 0;
    while (this.typed.length < this.target.length && this.firstErr() === -1 && guard++ < 5000) {
      const li = this.lineIdx(this.typed.length);
      const atStart = /^[ \t]*$/.test(this.typed.slice(this.starts[li])); // start of the line, or only its indentation
      if (atStart && this.auto.has(this.first + li)) {
        const end = this.starts[li] + this.lines[li].length + (li < this.lines.length - 1 ? 1 : 0);
        this.typed = this.target.slice(0, end);
        continue;
      }
      break;
    }
  }

  put(ch) {
    if (this.typed.length >= this.target.length) return false;
    // Already auto-indented: swallow extra spaces people type out of habit.
    if (ch === ' ' && this.target[this.typed.length] !== ' ' && this.firstErr() === -1) {
      const li = this.lineIdx(this.typed.length);
      if (/^ *$/.test(this.typed.slice(this.starts[li]))) return false;
    }
    const fe = this.firstErr();
    if (fe !== -1 && this.typed.length - fe >= 6) { this.cb.onToast?.('Fix the red characters first (Backspace).'); return false; }
    this.keys++; if (ch !== this.target[this.typed.length]) this.misses++;
    this.typed += ch;
    return true;
  }
  indent() { while (this.target[this.typed.length] === ' ' && this.firstErr() === -1) this.typed += ' '; }

  key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const before = this.lineIdx(Math.max(0, this.typed.length - 1));
    if (e.key === 'Backspace') {
      e.preventDefault();
      const m = this.typed.match(/\n( +)$/);
      if (m && this.firstErr() === -1) this.typed = this.typed.slice(0, -m[0].length);
      else this.typed = this.typed.slice(0, -1);
      // don't let backspace stop inside an auto-filled line; step back over it
      let li = this.lineIdx(Math.max(0, this.typed.length - 1));
      while (this.typed.length && this.auto.has(this.first + li) && this.firstErr() === -1) { this.typed = this.typed.slice(0, this.starts[li]); li = this.lineIdx(Math.max(0, this.typed.length - 1)); if (!this.typed.length) break; }
      this.completed = false;
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const right = this.target[this.typed.length] === '\n' && this.firstErr() === -1;
      if (this.put('\n') && right) { this.indent(); this.fillAuto(); this.indent(); }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      if (this.firstErr() === -1 && this.target[this.typed.length] === ' ') this.indent(); else this.put(' ');
    } else if (e.key.length === 1) {
      e.preventDefault();
      this.put(e.key);
    } else return;
    const stale = this.inspect; // the line the learner clicked to read about; typing moves them on, so repaint it
    this.inspect = null;
    if (stale != null) this.renderLine(stale - this.first);
    const after =this.lineIdx(Math.min(this.typed.length, this.target.length - 1));
    this.renderRange(Math.min(before, after) - 1, Math.max(before, after) + 1);
    if (this._lastActive != null && (this._lastActive < Math.min(before, after) - 1 || this._lastActive > Math.max(before, after) + 1)) this.renderLine(this._lastActive);
    this._lastActive = after;
    this.scrollToCursor();
    this.after();
  }

  bind() {
    this.root.tabIndex = 0;
    this.root.addEventListener('keydown', (e) => this.key(e));
    this.root.addEventListener('paste', (e) => { e.preventDefault(); this.cb.onToast?.('Paste is off here. Typing it is how it sticks.'); });
    this.root.addEventListener('click', (e) => {
      const ln = e.target.closest('.ln'); if (!ln) return;
      const n = +ln.dataset.line;
      const prev = this.inspect;
      this.inspect = n === this.curLine() ? null : n;
      if (prev != null) this.renderLine(prev - this.first);
      this.renderLine(n - this.first);
      this.cb.onLine?.(this.inspect ?? this.curLine());
    });
  }

  setMode(m, typed = '') {
    this.mode = m; this.revealed.clear(); this.refreshAuto();
    this.typed = this.valid(typed); this.completed = false; this.inspect = null;
    this.build(); this.fillAuto(); this.renderAll(); this.root.focus();
  }
  setSkipComments(on) { this.skipComments = on; this.refreshAuto(); this.build(); this.fillAuto(); this.renderAll(); this.root.focus(); }

  // ---- Fill gaps: groups of hidden lines, jump between them, new random set, back ----
  gapGroups() {
    const ns = [...this.gaps].filter((n) => n >= this.first && n < this.first + this.lines.length && !this.comments.has(n) && this.lines[n - this.first].trim()).sort((a, b) => a - b);
    const out = [];
    for (const n of ns) { const g = out[out.length - 1]; if (g && n === g[g.length - 1] + 1) g.push(n); else out.push([n]); }
    return out;
  }
  gapEnd(g) { const i = g[g.length - 1] - this.first; return this.starts[i] + this.lines[i].length; }
  gapInfo() {
    const gs = this.gapGroups(), pos = this.typed.length;
    const ok = this.firstErr() === -1 ? pos : this.firstErr();
    const filled = gs.filter((g) => ok >= this.gapEnd(g) && !this.skipped.has(g[0])).length;
    let cur = gs.findIndex((g) => pos <= this.gapEnd(g));
    if (cur === -1) cur = gs.length - 1;
    return { count: gs.length, cur, filled, canBack: this.gapHistory.length > 0 };
  }
  // Start typing at gap k: everything before it counts as done (it's visible code anyway).
  jumpToGap(k) {
    const gs = this.gapGroups(), g = gs[k]; if (!g) return;
    const i = g[0] - this.first;
    for (const x of gs) { if (x[0] >= g[0]) this.skipped.delete(x[0]); else if (this.typed.length < this.gapEnd(x)) this.skipped.add(x[0]); }
    this.typed = this.target.slice(0, this.starts[i]); this.completed = false; this.inspect = null;
    this.renderAll();
    this.rows[i]?.scrollIntoView({ block: 'center' });
    this.root.focus();
  }
  // A new random set of hidden lines: real code lines (not blank, comments or lone brackets), in runs of 1-2.
  randomGaps() {
    const ok = (i) => { const t = this.lines[i].trim(); const n = this.first + i; return t.length > 3 && !/^[\]})>;,]+;?$/.test(t) && !this.comments.has(n) && !this.baseAuto.has(n); };
    const cand = this.lines.map((_, i) => i).filter(ok);
    if (cand.length < 2) return false;
    const want = Math.max(2, Math.min(cand.length - 1, Math.round(cand.length * 0.22)));
    const pick = new Set(), bag = [...cand];
    let guard = 0;
    while (pick.size < want && bag.length && guard++ < 500) {
      const i = bag.splice(Math.floor(Math.random() * bag.length), 1)[0];
      if (pick.has(i - 1) || pick.has(i + 1)) { if (pick.size && Math.random() < 0.5) continue; } // mostly separate gaps
      pick.add(i);
      if (Math.random() < 0.35 && ok(i + 1) && i + 1 < this.lines.length && pick.size < want) pick.add(i + 1);
    }
    this.gapHistory.push({ gaps: [...this.gaps], typed: this.typed, skipped: [...this.skipped] });
    this.skipped = new Set();
    this.applyGaps([...pick].map((i) => this.first + i), '');
    return true;
  }
  backGaps() {
    const h = this.gapHistory.pop(); if (!h) return false;
    this.skipped = new Set(h.skipped || []);
    this.applyGaps(h.gaps, h.typed);
    return true;
  }
  applyGaps(gaps, typed) {
    this.gaps = new Set(gaps); this.revealed.clear(); this.refreshAuto();
    this.typed = this.valid(typed); this.completed = false; this.inspect = null;
    this.build(); this.fillAuto(); this.renderAll();
    const g = this.gapGroups()[this.gapInfo().cur]; if (g) this.rows[g[0] - this.first]?.scrollIntoView({ block: 'center' });
    this.cb.onGaps?.(this);
    this.root.focus();
  }
  reveal(n) { this.revealed.add(n); this.renderLine(n - this.first); this.root.focus(); }
  reset() { this.skipped = new Set(); this.typed = ''; this.keys = this.misses = 0; this.completed = false; this.revealed.clear(); this.inspect = null; this.fillAuto(); this.renderAll(); this.root.scrollTop = 0; this.root.focus(); }
  setAux({ auto, gaps }) { if (auto) this.baseAuto = new Set(auto); if (gaps) this.gaps = new Set(gaps); this.refreshAuto(); this.build(); this.fillAuto(); this.renderAll(); }
  accuracy() { return this.keys ? Math.round(100 * (this.keys - this.misses) / this.keys) : 100; }
}
