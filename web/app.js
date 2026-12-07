import { GhostEditor } from './editor.js';

const TOKEN = document.querySelector('meta[name=unvibe-token]').content;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const view = $('#view');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NAME = { claude: 'Claude', codex: 'ChatGPT', opencode: 'Free AI' };
const LANG_COLORS = ['#f0a541', '#82b8e8', '#a9cf86', '#d7a0e0', '#e46b5e', '#8fc0b8', '#c9b27c', '#9a9a9a'];

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { 'X-Unvibe-Token': TOKEN, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('in'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('in'), 3200); }

const S = { state: null, project: null, projectId: null };

// ---------------- top bar ----------------
function pct(v) { return v == null ? '—' : (Math.round(v * 10) / 10) + '%'; }
function renderTop(tab) {
  const p = S.project;
  $('#topRepo').hidden = !p; $('#topNav').hidden = !p?.analysis;
  if (p) $('#topRepo').textContent = p.meta.name;
  $$('#topNav a').forEach((a) => {
    a.classList.toggle('on', a.dataset.tab === tab);
    const lid = nextLesson(p)?.id;
    a.href = a.dataset.tab === 'work' ? `#/p/${p?.meta.id}/l/${S.lastLesson?.[p?.meta.id] || lid || 'L1'}` : `#/p/${p?.meta.id}/${a.dataset.tab}`;
  });
  const st = S.state; if (!st) return;
  const prov = st.settings.provider, ps = st.providers[prov];
  const u = ps?.usage;
  $('#aiPill').innerHTML = ps?.loggedIn && prov === 'opencode'
    ? `<span>Free AI</span><span class="mono sub">${esc(ps.modelInfo?.name || '')}</span>`
    : ps?.loggedIn
    ? `<span>${NAME[prov]}</span>${u?.weekly != null ? `<span class="bar${u.weekly > 80 ? ' hi' : ''}"><i style="width:${Math.min(100, u.weekly)}%"></i></span><span class="mono">${pct(u.weekly)} week</span>` : ''}`
    : `<span class="err">AI not connected</span>`;
}

// ---------------- router ----------------
async function route() {
  const h = location.hash.replace(/^#/, '') || '/';
  const m = h.match(/^\/p\/([^/]+)(?:\/(map|path|l)(?:\/([^/]+))?)?$/);
  try {
    if (!S.state) S.state = await api('GET', '/api/state');
    if (!m) { S.project = null; renderTop(); return renderHome(); }
    const id = m[1];
    if (S.projectId !== id || !S.project) { S.project = await api('GET', `/api/projects/${id}`); S.projectId = id; }
    if (!S.project.analysis) { renderTop(); return renderOverview(); }
    if (m[2] === 'map') { renderTop('map'); return renderMap(); }
    if (m[2] === 'l') { renderTop('work'); return renderWork(m[3]); }
    renderTop('path'); return renderPath();
  } catch (e) {
    view.innerHTML = `<div class="empty"><div class="err">${esc(e.message)}</div><p><a class="link" href="#/">Back to start</a></p></div>`;
  }
}
window.addEventListener('hashchange', route);

async function refreshState(force) {
  S.state = await api('GET', '/api/state' + (force ? '?refresh=1' : ''));
  renderTop();
}

// ---------------- home ----------------
function freeRow(st, settings) {
  const s = st.opencode || { installed: false };
  const sel = settings.provider === 'opencode';
  let meta, extra = '';
  if (!s.installed) {
    meta = `No account or subscription needed. Unvibe downloads OpenCode (about 400 MB) into its own folder and uses its free models.`;
    extra = `<button class="btn sm" id="ocInstall">Set up free AI</button>`;
  } else if (!s.loggedIn) {
    meta = `<span class="err">${esc(s.error || 'Not available right now.')}</span>`;
  } else {
    meta = `<span class="ok">● Ready</span> · ${esc(s.modelInfo?.name || s.model)}<div class="sub" style="margin-top:3px">Your code: ${esc(s.modelInfo?.data || '')}. <br><b style="color:var(--acc);font-weight:500">Experimental.</b> OpenCode's free models are often busy or limited and struggle with big repos. Fine for small projects; for anything bigger use Claude or ChatGPT.</div>`;
  }
  return `<label class="prow"><input type="radio" name="prov" value="opencode" ${sel ? 'checked' : ''} ${s.loggedIn ? '' : 'disabled'}>
    <div><div class="nm">Free AI <span class="tag" style="color:var(--ok);border-color:var(--ok)">no subscription</span><span class="tag">experimental</span></div><div class="meta">${meta}</div></div>
    <div>${extra}</div></label>`;
}

function provRow(p, st, settings) {
  const s = st[p];
  const sel = settings.provider === p;
  let meta, extra = '';
  if (!s.installed) {
    const pkg = p === 'claude' ? '@anthropic-ai/claude-code' : '@openai/codex';
    meta = `Not installed. Install it once, then press Refresh:<div class="cmd">npm install -g ${pkg}</div>`;
  } else if (!s.loggedIn) {
    meta = `Installed, not signed in.`;
    extra = `<button class="btn sm" data-login="${p}">Sign in</button>`;
  } else {
    const u = s.usage;
    meta = `<span class="ok">● Signed in</span> ${esc(s.account || (p === 'codex' ? 'with ChatGPT' : ''))}`;
    if (u && (u.weekly != null || u.fiveHour != null)) {
      meta += `<div class="lims">
        <span>This week</span><span class="bar${u.weekly > 80 ? ' hi' : ''}"><i style="width:${Math.min(100, u.weekly || 0)}%"></i></span><span>${pct(u.weekly)}</span>
        <span>5 hours</span><span class="bar${u.fiveHour > 80 ? ' hi' : ''}"><i style="width:${Math.min(100, u.fiveHour || 0)}%"></i></span><span>${pct(u.fiveHour)}</span></div>`;
    } else meta += `<div class="sub" style="margin-top:4px">Usage not read yet.</div>`;
    extra = `<button class="btn sm" data-usage="${p}" title="${p === 'claude' ? 'Makes a tiny Claude call to read your limit' : 'Reads Codex’s own usage log'}">Check usage</button>`;
  }
  return `<label class="prow"><input type="radio" name="prov" value="${p}" ${sel ? 'checked' : ''} ${s.loggedIn ? '' : 'disabled'}>
    <div><div class="nm">${NAME[p]}${p === 'claude' ? '<span class="tag" title="Runs through the official Claude Code on your computer. Anthropic may change what third-party tools can do with subscriptions.">experimental</span>' : ''}</div><div class="meta">${meta}</div></div>
    <div>${extra}</div></label>`;
}

function renderHome() {
  const st = S.state, set = st.settings;
  view.innerHTML = `<div class="home">
    <div class="left">
      <div><h1>Learn the app you already have</h1><p>Point Unvibe at your repo. It builds a course from your own code, in the order a developer would build it, and you rebuild it by hand.</p></div>
      <div class="field"><label class="k" for="src">Your repo</label>
        <div class="urlin"><input id="src" placeholder="github.com/you/your-app  or  C:\\path\\to\\project" spellcheck="false" autocomplete="off"><button class="btn pri" id="scanBtn">Scan</button></div>
        <div class="sub" style="margin-top:6px">Scanning is free; it doesn't use AI. Public GitHub repos and folders on this computer work.</div>
        <div class="err" id="scanErr"></div></div>
      <div class="field"><label class="k">AI (your own subscription)</label>
        <div class="prov">${provRow('claude', st.providers, set)}${provRow('codex', st.providers, set)}${freeRow(st.providers, set)}</div>
        <div class="inline" style="margin-top:8px"><span class="sub">Sign-in happens on Claude's or OpenAI's own page. Unvibe never sees your password.</span><button class="link" id="refreshAI">Refresh</button></div></div>
      <div class="field"><label class="k">Where you're starting</label>
        <div class="seg" id="level">${[['new', 'Never written code'], ['read', 'I can read some code'], ['write', 'I write code']].map(([v, t]) => `<button data-v="${v}" class="${set.level === v ? 'on' : ''}">${t}</button>`).join('')}</div>
        <div class="sub" style="margin-top:6px">Changes how much the explanations assume.</div></div>
      <div class="field"><label class="k" for="cap">Safety stop</label>
        <div class="inline"><span class="muted">Don't start AI work that would push my weekly limit past</span><input class="numin" id="cap" type="number" min="5" max="100" value="${set.weeklyCap}"><span class="muted">%</span></div></div>
    </div>
    <div class="right">
      <div class="k" style="margin-bottom:10px">Your projects</div>
      <div class="plist">${st.projects.length ? st.projects.map((p) => `<a class="pcard" href="#/p/${p.id}">
          <div class="t">${esc(p.name)}</div><div class="s">${esc(p.source)}</div>
          <div class="r">${p.analyzed ? `${p.done}/${p.lessons} lessons<div class="bar"><i class="add" style="width:${p.lessons ? (100 * p.done / p.lessons) : 0}%"></i></div>` : 'not analyzed yet'}</div></a>`).join('')
        : '<div class="muted">Nothing yet. Scan a repo to start.</div>'}</div>
    </div></div>`;
  const doScan = async () => {
    const src = $('#src').value.trim(); if (!src) return $('#src').focus();
    const b = $('#scanBtn'); b.disabled = true; b.textContent = 'Scanning…'; $('#scanErr').textContent = '';
    try {
      const p = await api('POST', '/api/scan', { source: src });
      S.project = p; S.projectId = p.meta.id; S.state.projects = (await api('GET', '/api/state')).projects;
      location.hash = `#/p/${p.meta.id}`;
    } catch (e) { $('#scanErr').textContent = e.message; } finally { b.disabled = false; b.textContent = 'Scan'; }
  };
  $('#scanBtn').onclick = doScan;
  $('#src').onkeydown = (e) => { if (e.key === 'Enter') doScan(); };
  $('#refreshAI').onclick = async () => { await refreshState(true); renderHome(); };
  const oci = $('#ocInstall');
  if (oci) oci.onclick = async (e) => {
    e.preventDefault(); oci.disabled = true; oci.textContent = 'Downloading… (1–3 min)';
    try { await api('POST', '/api/providers/opencode/install'); await refreshState(true); toast('Free AI is ready.'); renderHome(); }
    catch (er) { toast(er.message); oci.disabled = false; oci.textContent = 'Set up free AI'; }
  };
  $$('[data-login]').forEach((b) => b.onclick = async (e) => {
    e.preventDefault();
    const r = await api('POST', `/api/providers/${b.dataset.login}/login`);
    toast(r.ok ? 'A sign-in window opened. Finish there, then press Refresh.' : 'Could not open a terminal. Run: ' + (r.command || ''));
  });
  $$('[data-usage]').forEach((b) => b.onclick = async (e) => {
    e.preventDefault(); b.disabled = true; b.textContent = 'Checking…';
    try { await api('POST', `/api/providers/${b.dataset.usage}/usage`); await refreshState(true); renderHome(); } catch (er) { toast(er.message); b.disabled = false; }
  });
  $$('input[name=prov]').forEach((r) => r.onchange = async () => { S.state.settings = await api('POST', '/api/settings', { provider: r.value }); renderTop(); });
  $('#level').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $$('#level button').forEach((x) => x.classList.toggle('on', x === b));
    S.state.settings = await api('POST', '/api/settings', { level: b.dataset.v });
  };
  $('#cap').onchange = async (e) => { const v = Math.max(5, Math.min(100, +e.target.value || 80)); S.state.settings = await api('POST', '/api/settings', { weeklyCap: v }); };
}

// ---------------- overview / analyze ----------------
function langBlock(inv) {
  const total = inv.languages.reduce((s, l) => s + l.lines, 0) || 1;
  const top = inv.languages.slice(0, 7);
  return `<div class="langbar">${top.map((l, i) => `<i style="width:${100 * l.lines / total}%;background:${LANG_COLORS[i]}"></i>`).join('')}</div>
    <div class="langs">${top.map((l, i) => `<span><b style="background:${LANG_COLORS[i]}"></b>${esc(l.lang)} ${Math.round(100 * l.lines / total)}%</span>`).join('')}</div>`;
}

function estimateCard(est, scope) {
  const e = est[scope], set = S.state.settings;
  if (e.free) {
    const m = S.state.providers.opencode?.modelInfo;
    return `<div class="est">
      <div class="k" style="margin-bottom:6px">Before anything is spent</div>
      <div class="big">Free <small>no subscription used · ${esc(m?.name || 'free model')}</small></div>
      <p class="muted" style="font-size:12.8px;margin:8px 0 0">Runs on OpenCode's free models. They can be slow, can be busy, and are less accurate on big repos than Claude or ChatGPT. Your code: ${esc(m?.data || 'see OpenCode’s terms')}.</p>
      <div class="seg" id="scope" style="margin-top:12px"><button data-s="all" class="${scope === 'all' ? 'on' : ''}">Whole repo</button><button data-s="core" class="${scope === 'core' ? 'on' : ''}">Skip tests, docs, styles</button></div>
      <div class="inline" style="margin-top:14px"><button class="btn pri" id="go">Analyze for free</button><a class="link" href="#/">Change AI</a></div>
      <div class="err" id="goErr" style="margin-top:8px"></div></div>`;
  }
  const now = e.now?.weekly;
  const after = now != null ? Math.min(100, now + e.weekly) : null;
  return `<div class="est">
    <div class="k" style="margin-bottom:6px">Before anything is spent</div>
    <div class="big">≈ ${e.weekly}% <small>of your weekly ${NAME[e.provider]} limit</small></div>
    <div class="meter">${now != null ? `<i class="used" style="width:${now}%"></i><i class="add" style="left:${now}%;width:${Math.max(0.6, e.weekly)}%"></i>` : `<i class="add" style="width:${Math.max(0.6, e.weekly)}%"></i>`}<i class="cap" style="left:${set.weeklyCap}%"></i></div>
    <div class="mlab"><span>${now != null ? `used now ${pct(now)}` : 'current use unknown'}</span><span>${after != null ? `after ≈ <b>${pct(after)}</b>` : ''}</span><span>stop at ${set.weeklyCap}%</span></div>
    <div class="sub" style="margin-top:8px">${e.fiveHour >= 1 ? `About ${e.fiveHour}% of your 5-hour window. ` : ''}${e.calibrated ? 'Based on what earlier runs actually used on your plan.' : 'Rough until your first run. Unvibe measures the real % used and gets more accurate.'}</div>
    <div class="seg" id="scope" style="margin-top:12px"><button data-s="all" class="${scope === 'all' ? 'on' : ''}">Whole repo</button><button data-s="core" class="${scope === 'core' ? 'on' : ''}">Skip tests, docs, styles</button></div>
    <div class="sub" style="margin-top:8px">Line-by-line explanations are made later, one lesson at a time, when you open it.</div>
    <div class="inline" style="margin-top:14px"><button class="btn pri" id="go">Analyze with ${NAME[e.provider]}</button><a class="link" href="#/">Change AI</a></div>
    <div class="err" id="goErr" style="margin-top:8px"></div></div>`;
}

function renderOverview() {
  const p = S.project, inv = p.inventory;
  const prov = S.state.providers[S.state.settings.provider];
  let scope = 'all';
  view.innerHTML = `<div class="over">
    <div class="left">
      <div class="k">Scanned</div>
      <h2 style="margin:4px 0 0;font-size:19px">${esc(p.meta.name)}</h2>
      <div class="sub mono" style="margin-top:2px;word-break:break-all">${esc(p.meta.source)}</div>
      <div class="facts"><div><div class="v">${inv.totals.codeFiles}</div><div class="sub">code files</div></div><div><div class="v">${inv.totals.lines.toLocaleString()}</div><div class="sub">lines of code</div></div></div>
      ${inv.languages.length ? langBlock(inv) : ''}
      ${inv.committedEnv.length ? `<div class="flag" style="margin-top:18px"><div class="h"><i>security</i>Env file committed</div><div class="w">${inv.committedEnv.map(esc).join(', ')}</div><p>It may contain passwords or keys. Unvibe won't read it or send it to the AI.</p></div>` : ''}
      <div style="margin-top:22px"><a class="link" href="#/">← All projects</a> <button class="link" id="del" style="margin-left:14px;color:var(--dim)">Remove</button></div>
    </div>
    <div class="right" id="ovRight"></div></div>`;
  $('#del').onclick = async () => { if (!confirm('Remove this project from Unvibe? Your repo is not touched.')) return; await api('DELETE', `/api/projects/${p.meta.id}`); S.state = null; location.hash = '#/'; };
  const right = $('#ovRight');
  if (!inv.totals.codeFiles) { right.innerHTML = `<div class="muted">No code found in this repo. Check the URL or folder.</div>`; return; }
  if (!prov?.loggedIn) { right.innerHTML = `<div class="est"><div class="big" style="font-size:18px">Connect an AI first</div><p class="muted">Sign in to Claude or ChatGPT on the start page, or set up the free AI (no subscription needed).</p><a class="btn pri" href="#/">Go to sign-in</a></div>`; return; }
  const draw = () => {
    right.innerHTML = estimateCard(p.estimates, scope);
    $('#scope').onclick = (e) => { const b = e.target.closest('button'); if (b) { scope = b.dataset.s; draw(); } };
    $('#go').onclick = () => startAnalysis(scope);
  };
  draw();
}

async function startAnalysis(scope, force = false) {
  const p = S.project;
  try {
    const r = await api('POST', `/api/projects/${p.meta.id}/analyze`, { scope, force });
    pollJob(r.job.id, $('#ovRight'), async () => {
      S.project = await api('GET', `/api/projects/${p.meta.id}`);
      await refreshState(); location.hash = `#/p/${p.meta.id}/path`; route();
    });
  } catch (e) {
    $('#goErr').innerHTML = esc(e.message) + (/cap/.test(e.message) ? ' <button class="link" id="anyway">Run anyway</button>' : '');
    const a = $('#anyway'); if (a) a.onclick = () => startAnalysis(scope, true);
  }
}

function jobView(j) {
  const icon = { todo: '○', doing: '●', done: '✓', error: '✕' };
  return `<div class="k">Working</div><div class="jsteps">${j.steps.map((s) => `<div class="jstep ${s.state}"><i>${icon[s.state]}</i><div>${esc(s.label)}${s.note ? `<span class="n">${esc(s.note)}</span>` : ''}</div></div>`).join('')}</div>
    ${j.status === 'error' ? `<div class="err">${esc(j.error)}</div>` : ''}`;
}
function pollJob(id, el, onDone) {
  const tick = async () => {
    let j; try { j = await api('GET', `/api/jobs/${id}`); } catch (e) { el.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
    el.innerHTML = jobView(j);
    if (j.status === 'running') setTimeout(tick, 1200);
    else if (j.status === 'done') onDone(j);
  };
  tick();
}

// ---------------- path ----------------
function nextLesson(p) {
  if (!p?.analysis) return null;
  return p.analysis.lessons.find((l) => !p.progress[l.id]?.done) || null;
}
function renderPath() {
  const p = S.project, an = p.analysis;
  const done = an.lessons.filter((l) => p.progress[l.id]?.done).length;
  const nx = nextLesson(p);
  const concepts = {};
  for (const l of an.lessons) for (const c of l.concepts) concepts[c.toLowerCase()] = (concepts[c.toLowerCase()] || 0) + 1;
  const topC = Object.entries(concepts).sort((a, b) => b[1] - a[1]).slice(0, 12);
  const fileLines = Object.fromEntries(p.inventory.files.map((f) => [f.path, f.lines]));
  const st = an.stack || {};
  view.innerHTML = `<div class="pathv">
    <div class="main">
      <div class="phead"><h2>Rebuild ${esc(p.meta.name)}</h2><span class="sub">${an.lessons.length} lessons · ${done} done</span><div class="bar"><i class="add" style="width:${100 * done / an.lessons.length}%"></i></div></div>
      <p class="summary">${esc(an.summary)}</p>
      ${an.chapters.map((ch, ci) => `<div class="chap"><h3><span>${ci + 1}</span>${esc(ch.title)}</h3>${ch.lessons.map((id) => {
        const l = an.lessons.find((x) => x.id === id), d = p.progress[id]?.done, isNext = nx?.id === id;
        return `<a class="lesson ${d ? 'done' : ''} ${isNext ? 'next' : ''}" href="#/p/${p.meta.id}/l/${id}">
          <span class="num">${id.slice(1)}</span>
          <div><div class="ti">${esc(l.title)}</div><div class="fi">${esc(l.path)}${l.startLine > 1 || l.endLine < (fileLines[l.path] || 0) ? ` · lines ${l.startLine}–${l.endLine}` : ''}</div></div>
          <div class="cs">${l.concepts.slice(0, 3).map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div>
          <div class="st">${d ? '✓ done' : isNext ? '<span class="btn pri sm">Start</span>' : p.explained[id] ? 'ready' : ''}</div></a>`;
      }).join('')}</div>`).join('')}
    </div>
    <aside class="side">
      <h3>Your stack</h3>
      <dl class="stack">
        ${[['Frontend', st.frontend], ['Backend', st.backend], ['Database', st.database], ['Auth', st.auth]].filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}
        ${st.run?.length ? `<dt>Run it</dt><dd class="mono" style="font-size:11.5px">${st.run.map(esc).join('<br>')}</dd>` : ''}
      </dl>
      <h3>Worth knowing</h3>
      <div class="sub" style="margin-bottom:6px">Things in your code to understand before you ship.</div>
      ${an.findings.length ? an.findings.map((f) => `<div class="flag"><div class="h"><i class="${esc(f.kind)}">${esc(f.kind)}</i>${esc(f.title)}</div><div class="w">${esc(f.path)}</div><p>${esc(f.detail)}</p></div>`).join('') : '<div class="flag"><p>Nothing flagged from the overview.</p></div>'}
      ${topC.length ? `<div class="gl" style="margin-top:18px"><div class="k" style="margin-bottom:4px">Concepts in your code</div>${topC.map(([c, n]) => `<div class="row"><span>${esc(c)}</span><span>${n} lesson${n > 1 ? 's' : ''}</span></div>`).join('')}</div>` : ''}
      <div class="sub" style="margin-top:18px">Analyzed with ${an.provider === 'opencode' ? `free AI (${esc(an.model)})` : NAME[an.provider] || an.provider}${an.used?.actualWeekly != null ? ` · used ${an.used.actualWeekly}% of weekly` : ''}.</div>
      <div style="margin-top:8px"><button class="link" id="reanalyze">Analyze again</button></div>
    </aside></div>`;
  $('#reanalyze').onclick = async () => {
    if (!confirm('Analyze this repo again? Lessons you finished stay marked as done.')) return;
    S.project.analysis = null; S.project.estimates = await api('GET', `/api/projects/${p.meta.id}/estimates`); renderTop(); renderOverview();
  };
}

// ---------------- map ----------------
const GROUPS = [
  { title: 'Screen', sub: 'what the user sees', layers: ['ui', 'styles'] },
  { title: 'Server', sub: 'routes and logic', layers: ['server', 'auth', 'logic'] },
  { title: 'Data', sub: "what's stored", layers: ['data', 'database'] },
];
function renderMap() {
  const p = S.project, an = p.analysis;
  const lessonFor = (path) => an.lessons.find((l) => l.path === path);
  const node = (f, layer) => { const l = lessonFor(f.path); const nm = f.path.split('/').pop(), dir = f.path.slice(0, -nm.length);
    return `<a class="node" data-p="${esc(f.path)}" ${l ? `href="#/p/${p.meta.id}/l/${l.id}"` : ''} title="${esc(f.path)}"><div class="t">${esc(nm)}</div><div class="d">${esc(f.role)}</div><div class="lay">${esc(dir)}${layer ? ' · ' + layer : ''}</div></a>`; };
  const other = ['setup', 'tests', 'deploy'].flatMap((L) => (an.layers[L] || []).map((f) => node(f, L)));
  view.innerHTML = `<div class="mapv">
    <div class="map" id="map"><svg class="wires" id="wires"></svg>
      <div class="cols">${GROUPS.map((g) => `<div class="col"><h3>${g.title}<span>${g.sub}</span></h3>${g.layers.flatMap((L) => (an.layers[L] || []).map((f) => node(f, L))).join('') || '<div class="sub">none</div>'}</div>`).join('')}</div>
      ${other.length ? `<div class="strip"><h3 class="k" style="margin:0 0 8px">Setup, tests and deploy</h3><div class="nodes">${other.join('')}</div></div>` : ''}
    </div>
    <aside class="trace">
      <div><div class="k" style="margin-bottom:6px">Follow what happens when a user…</div>
        <div class="flows" id="flows">${an.flows.map((f, i) => `<button data-i="${i}">${esc(f.name)}</button>`).join('') || '<div class="sub">No flows found.</div>'}</div></div>
      <div class="tstep" id="tstep"><p class="muted">Pick one to watch it travel through your files.</p></div>
      <div class="tnav" id="tnav" hidden><button class="btn" id="tprev">←</button><button class="btn" id="tnext">Next →</button><span class="c" id="tcount"></span></div>
      <a class="btn" id="tlearn" hidden>Learn this file →</a>
    </aside></div>`;
  let fi = -1, si = 0;
  const nodesFor = (path) => $$(`.node[data-p="${CSS.escape(path)}"]`);
  const draw = () => {
    const map = $('#map'), svg = $('#wires');
    svg.setAttribute('width', map.scrollWidth); svg.setAttribute('height', map.scrollHeight);
    svg.style.width = map.scrollWidth + 'px'; svg.style.height = map.scrollHeight + 'px';
    if (fi < 0) { svg.innerHTML = ''; return; }
    const steps = an.flows[fi].steps, mr = map.getBoundingClientRect();
    let out = '';
    for (let k = 1; k <= si; k++) {
      const a = nodesFor(steps[k - 1].path)[0], b = nodesFor(steps[k].path)[0]; if (!a || !b || a === b) continue;
      const A = a.getBoundingClientRect(), B = b.getBoundingClientRect();
      const ox = map.scrollLeft - mr.left, oy = map.scrollTop - mr.top;
      const ay = A.top + A.height / 2 + oy, by = B.top + B.height / 2 + oy;
      let d;
      if (Math.abs(A.left - B.left) < 4) { const x = A.right + ox; d = `M${x} ${ay} C${x + 30} ${ay} ${x + 30} ${by} ${x} ${by}`; }
      else { const fwd = B.left > A.left; const x1 = (fwd ? A.right : A.left) + ox, x2 = (fwd ? B.left : B.right) + ox, mx = (x1 + x2) / 2; d = `M${x1} ${ay} C${mx} ${ay} ${mx} ${by} ${x2} ${by}`; }
      out += `<path d="${d}" class="${k === si ? 'now' : ''}"/>`;
    }
    svg.innerHTML = out;
  };
  const show = () => {
    const map = $('#map'); map.classList.toggle('tracing', fi >= 0);
    $$('.node').forEach((n) => n.classList.remove('now', 'seen'));
    $$('#flows button').forEach((b) => b.classList.toggle('on', +b.dataset.i === fi));
    if (fi < 0) return draw();
    const steps = an.flows[fi].steps, s = steps[si];
    steps.slice(0, si).forEach((x) => nodesFor(x.path).forEach((n) => n.classList.add('seen')));
    const cur = nodesFor(s.path); cur.forEach((n) => n.classList.add('now'));
    cur[0]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    $('#tstep').innerHTML = `<div class="n">STEP ${si + 1}</div><h4>${esc(s.path)}</h4><p>${esc(s.what)}</p>`;
    $('#tnav').hidden = false; $('#tcount').textContent = `${si + 1} / ${steps.length}`;
    $('#tprev').disabled = si === 0; $('#tnext').textContent = si === steps.length - 1 ? 'Restart' : 'Next →';
    const l = lessonFor(s.path); $('#tlearn').hidden = !l; if (l) $('#tlearn').href = `#/p/${p.meta.id}/l/${l.id}`;
    requestAnimationFrame(draw);
  };
  $('#flows').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; fi = +b.dataset.i; si = 0; show(); };
  $('#tnext').onclick = () => { si = (si + 1) % an.flows[fi].steps.length; show(); };
  $('#tprev').onclick = () => { if (si) { si--; show(); } };
  $('#map').addEventListener('scroll', draw);
  window.onresize = draw;
  if (an.flows.length) { fi = 0; show(); }
}

// ---------------- workbench ----------------
let ED = null;
async function renderWork(lid) {
  const p = S.project, an = p.analysis;
  const lesson = an.lessons.find((l) => l.id === lid) || an.lessons[0];
  (S.lastLesson ||= {})[p.meta.id] = lesson.id;
  renderTop('work');
  const L = await api('GET', `/api/projects/${p.meta.id}/lessons/${lesson.id}`);
  const ch = an.chapters[lesson.chapter];
  const idx = an.lessons.indexOf(lesson), next = an.lessons[idx + 1];
  const key = `uv:${p.meta.id}:${lesson.id}`;
  view.innerHTML = `<div class="wb">
    <aside class="wb-left">
      <div class="k">Chapter ${lesson.chapter + 1}</div>
      <div style="padding:0 14px 10px;font-size:13.5px;font-weight:500">${esc(ch.title)}</div>
      ${ch.lessons.map((id) => { const l = an.lessons.find((x) => x.id === id); return `<a class="wl ${id === lesson.id ? 'on' : ''} ${p.progress[id]?.done ? 'done' : ''}" href="#/p/${p.meta.id}/l/${id}"><i>${p.progress[id]?.done ? '✓' : id.slice(1)}</i><span>${esc(l.title)}</span><small>${esc(l.path.split('/').pop())}</small></a>`; }).join('')}
      <div style="padding:14px"><a class="link" href="#/p/${p.meta.id}/path">All lessons</a></div>
    </aside>
    <div class="wb-mid">
      <div class="edhead">
        <div class="tab">${esc(lesson.path.split('/').pop())} <small>${esc(lesson.path)}${lesson.startLine > 1 || L.lines.length < L.totalLines ? ` · ${lesson.startLine}–${lesson.startLine + L.lines.length - 1}` : ''}</small></div>
        <div class="modes" id="modes"><button data-m="copy" class="on" title="Your code is shown faintly; type over it">Copy</button><button data-m="gaps" title="Key lines hidden; write them from the spec">Fill gaps</button><button data-m="recall" title="Everything hidden; write it from the spec">Recall</button></div>
        <button class="icon" id="reset" title="Start this part again">Reset</button>
      </div>
      <div class="editor" id="ed" aria-label="Code editor: type the code"></div>
      <div class="bottom"><div class="btabs"><span class="t">Checkpoint</span><span class="stat" id="stat"></span></div><div class="bpane" id="ck"></div></div>
    </div>
    <aside class="wb-right"><div class="ex" id="ex"></div></aside></div>`;

  let detail = L.detail;
  const autoLines = (d) => d ? d.blocks.filter((b) => b.typeIt === false).flatMap((b) => Array.from({ length: b.endLine - b.startLine + 1 }, (_, k) => b.startLine + k)) : [];
  const quizState = {};
  let saveT;
  ED = new GhostEditor($('#ed'), {
    lines: L.lines, firstLine: lesson.startLine, typed: localStorage.getItem(key) || '',
    auto: autoLines(detail), gaps: detail?.gapLines || [],
    onToast: toast,
    onChange: (ed) => {
      const total = ed.target.length, ok = ed.correctCount();
      $('#stat').textContent = `${Math.round(100 * ok / total)}% typed · ${ed.accuracy()}% accuracy · ${ed.mode}`;
      clearTimeout(saveT); saveT = setTimeout(() => localStorage.setItem(key, ed.typed), 300);
      renderCheck();
    },
    onLine: (n) => renderExplain(n),
    onComplete: () => { toast('Typed it all. Answer the checkpoint to finish the lesson.'); renderCheck(); },
  });

  function blockFor(n) { if (!detail) return null; let b = null; for (const x of detail.blocks) { if (x.startLine <= n) b = x; if (x.startLine <= n && x.endLine >= n) return x; } return b; }
  function renderExplain(n) {
    const ex = $('#ex');
    if (!detail) {
      const e = L.estimate;
      ex.innerHTML = `<div class="explain-cta"><div class="k">Explanations</div><div class="big">${e.free ? 'Free' : `≈ ${e.weekly}% of your weekly ${NAME[e.provider]} limit`}</div>
        <p class="muted" style="margin:6px 0 12px;font-size:12.8px">${e.free ? 'The free model' : NAME[e.provider]} reads this part and explains every block: what it does, why it's here, what breaks without it. It also unlocks Fill gaps, Recall and the checkpoint questions.</p>
        <button class="btn pri" id="explain">Explain this part</button><div class="err" id="exErr" style="margin-top:8px"></div></div>
        <p class="sub" style="margin-top:14px">You can start typing in Copy mode right away.</p>`;
      $('#explain').onclick = () => explain(false);
      return;
    }
    const b = blockFor(n);
    if (!b) { ex.innerHTML = `<p class="ov">${esc(detail.overview)}</p>`; return; }
    const hid = ED && ED.hidden(n);
    const related = (b.related || []).map((r) => { const l = an.lessons.find((x) => x.path === r || x.path.endsWith('/' + r)); return l ? `<a href="#/p/${p.meta.id}/l/${l.id}">${esc(r)}</a>` : `<span>${esc(r)}</span>`; }).join('');
    ex.innerHTML = `${n === lesson.startLine || n === ED?.curLine() && ED.typed.length < 3 ? `<p class="ov">${esc(detail.overview)}</p>` : ''}
      <div class="ex-lines">${b.startLine === b.endLine ? `line ${b.startLine}` : `lines ${b.startLine}–${b.endLine}`}${b.typeIt === false ? ' · filled in for you' : ''}</div><h3>${esc(b.title)}</h3>
      ${ED && ED.mode !== 'copy' && b.typeIt !== false ? `<div class="spec"><div class="k">Write this</div>${esc(b.spec)}${hid ? `<div style="margin-top:6px"><button class="link" id="peek">Show me line ${n}</button></div>` : ''}</div>` : ''}
      <section><div class="k">What it does</div><p>${esc(b.what)}</p></section>
      <section><div class="k">Why it's here</div><p>${esc(b.why)}</p></section>
      <section><div class="k">If you delete it</div><p>${esc(b.ifRemoved)}</p></section>
      ${related ? `<section><div class="k">Connected to</div><div class="links">${related}</div></section>` : ''}`;
    const pk = $('#peek'); if (pk) pk.onclick = () => ED.reveal(n);
  }
  function renderCheck() {
    const ck = $('#ck'); if (!ck || !ED) return;
    const typedDone = ED.typed === ED.target;
    const quiz = detail?.quiz || [];
    const allQuiz = quiz.every((_, i) => quizState[i]);
    const finished = typedDone && allQuiz && !!detail;
    if (finished && !p.progress[lesson.id]?.done) {
      p.progress[lesson.id] = { done: true };
      api('POST', `/api/projects/${p.meta.id}/progress`, { lessonId: lesson.id, done: true, mode: ED.mode, accuracy: ED.accuracy() }).catch(() => {});
    }
    const pctTyped = Math.round(100 * ED.correctCount() / ED.target.length);
    ck.innerHTML = `${finished || p.progress[lesson.id]?.done ? `<div class="banner">Lesson done.${next ? ` <a class="btn pri sm" href="#/p/${p.meta.id}/l/${next.id}">Next: ${esc(next.title)} →</a>` : ' That was the last one.'}</div>` : ''}
      <div class="ck ${typedDone ? 'done' : ''}"><span class="b">${typedDone ? '✓' : ''}</span><div>Type this part of <span class="mono">${esc(lesson.path.split('/').pop())}</span> <span class="q">— ${pctTyped}%</span></div></div>
      ${detail ? quiz.map((q, i) => `<div class="ck ${quizState[i] ? 'done' : ''}"><span class="b">${quizState[i] ? '✓' : ''}</span><div><div>${esc(q.question)}</div>
        <div class="opts" data-q="${i}">${q.options.map((o, k) => `<button data-k="${k}" class="${quizState[i] && k === q.answer ? 'right' : ''}">${esc(o)}</button>`).join('')}</div><div class="fb" id="fb${i}">${quizState[i] ? esc(q.explain) : ''}</div></div></div>`).join('')
        : `<div class="ck"><span class="b"></span><div class="q">Checkpoint questions appear after you press “Explain this part”.</div></div>`}`;
    $$('.opts', ck).forEach((o) => o.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const i = +o.dataset.q, q = quiz[i], k = +b.dataset.k;
      if (k === q.answer) { quizState[i] = true; renderCheck(); }
      else { $$('button', o).forEach((x) => x.classList.remove('wrong')); b.classList.add('wrong'); $('#fb' + i).textContent = 'Not quite. Look at the code again and try another answer.'; }
    });
  }
  async function explain(force) {
    const btn = $('#explain'); if (btn) btn.disabled = true;
    try {
      const r = await api('POST', `/api/projects/${p.meta.id}/lessons/${lesson.id}/explain`, { force });
      pollJob(r.job.id, $('#ex'), async () => {
        const L2 = await api('GET', `/api/projects/${p.meta.id}/lessons/${lesson.id}`);
        detail = L2.detail; p.explained[lesson.id] = true;
        ED.setAux({ auto: autoLines(detail), gaps: detail.gapLines });
        setModesEnabled(); refreshState();
      });
    } catch (e) {
      const er = $('#exErr'); if (er) er.innerHTML = esc(e.message) + (/cap/.test(e.message) ? ' <button class="link" id="exAny">Run anyway</button>' : '');
      const a = $('#exAny'); if (a) a.onclick = () => explain(true);
      if (btn) btn.disabled = false;
    }
  }
  function setModesEnabled() { $$('#modes button').forEach((b) => { if (b.dataset.m !== 'copy') { b.disabled = !detail; b.title = detail ? b.title : 'Explain this part first'; } }); }
  $('#modes').onclick = (e) => { const b = e.target.closest('button'); if (!b || b.disabled) return; $$('#modes button').forEach((x) => x.classList.toggle('on', x === b)); ED.setMode(b.dataset.m); };
  $('#reset').onclick = () => { localStorage.removeItem(key); ED.reset(); };
  setModesEnabled();
  window.__unvibeEditor = ED;
  ED.after();
  setTimeout(() => $('#ed').focus(), 30);
}

route();
