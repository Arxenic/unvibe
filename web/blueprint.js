// Blueprint: turns the parts Unvibe found in a project (screens, API routes, tables and the links between them)
// into Mermaid flowchart text for the vendored renderer (web/vendor/pele). Pure: no DOM, no network, so tests
// import it from Node and swapping the renderer later only touches the code that calls render().
//
// Part names come from the learner's repo, so they are untrusted: every label is reduced to safe characters
// and every node gets a generated id (n0, n1…), so nothing from the repo can add Mermaid syntax.

export const COLUMNS = [
  { key: 'screens', title: 'Screens', kind: 'screen' },
  { key: 'endpoints', title: 'API routes', kind: 'endpoint' },
  { key: 'tables', title: 'Database', kind: 'table' },
];
const GROUP_AT = 12;   // a column with more parts than this is split into folders, so big projects stay readable
const MAX_LABEL = 48;

// Letters, digits and the punctuation routes and names need. Everything else (quotes, brackets, <, >, &, #, `, ;, |,
// new lines) becomes a space, so a hostile name can't close the label or start a directive.
export function safeLabel(s) {
  const t = String(s ?? '').replace(/[^\p{L}\p{N} /:._\-*{}()?=+@~,$!%·]/gu, ' ').replace(/\s+/g, ' ').trim();
  return (t.length > MAX_LABEL ? t.slice(0, MAX_LABEL - 1) + '…' : t) || '(unnamed)';
}

export function partLabel(x) {
  if (x.kind === 'endpoint') return `${x.method} ${x.route}`;
  if (x.kind === 'screen') return x.route && x.route !== x.name ? `${x.name} · ${x.route}` : x.name;
  return x.name;
}

// "app/(shop)/products/page.tsx" -> "products"; "/api/admin/users" -> "admin". Used only to group big columns.
export function groupOf(x) {
  const route = x.kind === 'endpoint' ? String(x.route || '').replace(/^\/(api|v\d+)(?=\/)/, '').replace(/^\/(api|v\d+)(?=\/)/, '') : x.kind === 'screen' ? String(x.route ?? '') : '';
  const seg = route.split('/').find((s) => s && !s.startsWith(':') && !s.startsWith('{') && s !== '*');
  if (seg) return seg;
  const dirs = String(x.file || '').split('/').slice(0, -1).filter((d) => !/^(src|app|pages|routes|api|server|client|web|lib|views|resources|database|migrations|models|prisma)$/i.test(d));
  return dirs[dirs.length - 1] || 'main';
}

// The part's state for the map: done (all its lessons finished), next (holds your next lesson), started, todo,
// or none (no lesson covers it).
export function mapStatus(x, nextLessonId) {
  if (x.status === 'built') return 'done';
  if (nextLessonId && x.lessons?.includes(nextLessonId)) return 'next';
  return x.status === 'started' ? 'started' : x.status === 'todo' ? 'todo' : 'none';
}
export function nextLesson(analysis, progress) {
  return (analysis?.lessons || []).find((l) => !progress?.[l.id]?.done)?.id || null;
}

// -> { src, ids: { n0: partId }, nodeOf: { partId: 'n0' }, grouped }
export function toMermaid(parts, { nextLessonId = null } = {}) {
  const ids = {}, nodeOf = {};
  let n = 0;
  const node = (x) => { const id = 'n' + n++; ids[id] = x.id; nodeOf[x.id] = id; return id; };
  const out = ['flowchart LR'];
  const classes = { done: [], next: [], started: [], todo: [], none: [] };
  let grouped = false;
  COLUMNS.forEach((col, ci) => {
    const list = parts[col.key] || [];
    if (!list.length) return;
    out.push(`  subgraph c${ci}["${col.title}"]`);
    const emit = (x, pad) => { const id = node(x); out.push(`${pad}${id}["${safeLabel(partLabel(x))}"]`); classes[mapStatus(x, nextLessonId)].push(id); };
    if (list.length > GROUP_AT) {
      grouped = true;
      const groups = new Map();
      for (const x of list) { const g = groupOf(x); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(x); }
      let gi = 0;
      for (const [g, xs] of [...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))) {
        if (xs.length === 1 && groups.size > 1) { emit(xs[0], '    '); continue; }
        out.push(`    subgraph c${ci}g${gi++}["${safeLabel(g)}"]`);
        xs.forEach((x) => emit(x, '      '));
        out.push('    end');
      }
    } else list.forEach((x) => emit(x, '    '));
    out.push('  end');
  });
  // invisible links keep the columns left to right even when no line connects them
  const present = COLUMNS.map((c, ci) => (parts[c.key]?.length ? `c${ci}` : null)).filter(Boolean);
  if (present.length > 1) out.push(`  ${present.join(' ~~~ ')}`);
  const seen = new Set();
  for (const l of parts.links || []) {
    const a = nodeOf[l.from], b = nodeOf[l.to];
    if (!a || !b || a === b || seen.has(a + b)) continue;
    seen.add(a + b);
    out.push(`  ${a} --> ${b}`);
  }
  for (const [cls, list] of Object.entries(classes)) if (list.length) out.push(`  class ${list.join(',')} ${cls}`);
  return { src: out.join('\n'), ids, nodeOf, grouped };
}

// A plain one-sentence summary that needs no AI: "3 screens talk to 4 API routes, which use 1 database table."
export function plainSummary(parts, name) {
  const c = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const s = parts.screens?.length || 0, e = parts.endpoints?.length || 0, t = parts.tables?.length || 0;
  if (!s && !e && !t) return `Unvibe couldn’t find screens, API routes or database tables in ${name} from its code.`;
  if (s && e && t) return `${name}: ${c(s, 'screen', 'screens')} talk to ${c(e, 'API route', 'API routes')}, which use ${c(t, 'database table', 'database tables')}.`;
  return `${name} has ${[s && c(s, 'screen', 'screens'), e && c(e, 'API route', 'API routes'), t && c(t, 'database table', 'database tables')].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1')}.`;
}
