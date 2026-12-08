// "Your app" (every screen, API route and table, and how they connect, lit up as lessons get done)
// and "Live" (run the project: preview, try the API, look at the database, see its output).
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let ctx; // { api, toast, view, project }
let timer = null;
export function stopLivePolling() { clearTimeout(timer); timer = null; }

const STATUS_TXT = { built: 'Built', started: 'In progress', todo: 'Not built yet', none: 'Not in your lessons' };
const METHOD_CLS = (m) => ({ GET: 'm-get', POST: 'm-post', PUT: 'm-put', PATCH: 'm-put', DELETE: 'm-del' })[m] || 'm-any';

// ======================= Your app =======================
export async function renderApp(c, query) {
  ctx = c; stopLivePolling();
  const p = c.project, id = p.meta.id;
  c.view.innerHTML = '<div class="empty">Reading your app…</div>';
  const parts = await c.api('GET', `/api/projects/${id}/parts`);
  const all = [...parts.screens, ...parts.endpoints, ...parts.tables];
  const byId = Object.fromEntries(all.map((x) => [x.id, x]));
  const neighbours = (pid) => parts.links.filter((l) => l.from === pid || l.to === pid).map((l) => (l.from === pid ? l.to : l.from));
  // the whole path: screen -> API routes -> tables (or the reverse when a table is picked)
  const chain = (pid) => {
    const set = new Set([pid]), k = byId[pid]?.kind;
    for (const n of neighbours(pid)) { set.add(n); if (k !== 'endpoint' && byId[n]?.kind === 'endpoint') for (const m of neighbours(n)) if (byId[m]?.kind !== k) set.add(m); }
    return set;
  };
  const lessonsById = Object.fromEntries((p.analysis?.lessons || []).map((l) => [l.id, l]));
  const pct = parts.progress.total ? Math.round(100 * parts.progress.built / parts.progress.total) : 0;
  const card = (x) => `<button class="pc st-${x.status}" data-id="${esc(x.id)}" title="${esc(x.file)}${x.line > 1 ? ':' + x.line : ''}">
      <i class="dot"></i>
      <span class="pn">${x.kind === 'endpoint' ? `<b class="mt ${METHOD_CLS(x.method)}">${esc(x.method)}</b><span class="mono">${esc(x.route)}</span>` : esc(x.name)}</span>
      <span class="pf">${x.kind === 'screen' ? `<span class="mono">${esc(x.route ?? '')}</span> ` : x.kind === 'table' ? `${x.columns.length ? x.columns.length + ' columns · ' : ''}` : ''}${esc(x.file.split('/').pop())}</span>
    </button>`;
  const col = (key, title, sub, list, empty) => `<section class="pcol" data-col="${key}"><h3>${title} <span class="sub">${sub}</span><span class="cnt">${list.filter((x) => x.status === 'built').length}/${list.length}</span></h3>
      <div class="plist">${list.length ? list.map(card).join('') : `<div class="sub pempty">${empty}</div>`}</div></section>`;
  c.view.innerHTML = `<div class="appv">
    <div class="appmain">
      <div class="apphead">
        <div><h2>Your app</h2><div class="sub">Every screen, API route and table in ${esc(p.meta.name)}, and how they connect. Parts light up as you finish their lessons.</div></div>
        ${parts.progress.total ? `<div class="appprog"><div class="big">${parts.progress.built}<small> of ${parts.progress.total} parts built</small></div><div class="bar"><i class="add" style="width:${pct}%"></i></div></div>`
          : `<div class="appprog"><div class="sub">${all.length} parts found. <a class="link" href="#/p/${id}/path">Plan your lessons</a> to track what you’ve built.</div></div>`}
        <a class="btn pri" href="#/p/${id}/live">Run it live</a>
      </div>
      <div class="legend"><span><i class="dot st-built"></i>built</span><span><i class="dot st-started"></i>in progress</span><span><i class="dot st-todo"></i>not built yet</span><span><i class="dot st-none"></i>not in your lessons</span>
        ${all.length > 24 ? '<input class="tin pfilter" id="pfilter" placeholder="Filter parts…">' : ''}</div>
      <div class="pcols" id="pcols"><svg class="pwires" id="pwires"></svg>
        ${col('screens', 'Screens', 'what people see', parts.screens, 'No screens found.')}
        ${col('endpoints', 'API', 'what the server answers', parts.endpoints, 'No API routes. Screens get data straight from the database service (e.g. Supabase), or the site is static.')}
        ${col('tables', 'Database', 'what gets stored', parts.tables, 'No database found in the code.')}
      </div>
    </div>
    <aside class="pdetail" id="pdetail"><div class="sub" style="padding:18px">Pick a part to see what it does, which lessons build it, and what it’s connected to.</div></aside>
  </div>`;

  let selected = null;
  const wires = () => {
    const box = $('#pcols'), svg = $('#pwires'); if (!box) return;
    const focus = selected || hover;
    svg.setAttribute('width', box.scrollWidth); svg.setAttribute('height', box.scrollHeight);
    if (!focus) { svg.innerHTML = ''; return; }
    const br = box.getBoundingClientRect();
    const el = (pid) => $(`.pc[data-id="${CSS.escape(pid)}"]`, box);
    const a = el(focus); if (!a) { svg.innerHTML = ''; return; }
    let out = '';
    const set = chain(focus);
    for (const l of parts.links) {
      if (!set.has(l.from) || !set.has(l.to)) continue;
      const a = el(l.from), b = el(l.to); if (!a || !b || a.offsetParent === null || b.offsetParent === null) continue;
      const A = a.getBoundingClientRect(), B = b.getBoundingClientRect();
      const [L, R] = A.left < B.left ? [A, B] : [B, A];
      const x1 = L.right - br.left + box.scrollLeft, y1 = L.top + L.height / 2 - br.top + box.scrollTop;
      const x2 = R.left - br.left + box.scrollLeft, y2 = R.top + R.height / 2 - br.top + box.scrollTop;
      if (Math.abs(A.left - B.left) < 5) { const x = A.right - br.left; out += `<path d="M${x} ${A.top + A.height / 2 - br.top} C${x + 26} ${A.top - br.top} ${x + 26} ${B.top - br.top} ${x} ${B.top + B.height / 2 - br.top}"/>`; continue; }
      const mx = (x1 + x2) / 2;
      out += `<path d="M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}"/>`;
    }
    svg.innerHTML = out;
  };
  let hover = null;
  const light = () => {
    const focus = selected || hover;
    const near = focus ? chain(focus) : new Set();
    $$('.pc').forEach((b) => { b.classList.toggle('lit', near.has(b.dataset.id)); b.classList.toggle('dim', !!focus && !near.has(b.dataset.id)); b.classList.toggle('sel', b.dataset.id === selected); });
    wires();
  };
  const detail = (pid) => {
    const x = byId[pid]; if (!x) return;
    const ls = x.lessons.map((lid) => lessonsById[lid]).filter(Boolean);
    const conn = neighbours(pid).map((n) => byId[n]).filter(Boolean);
    const kindTxt = { screen: 'Screen', endpoint: 'API route', table: 'Database table' }[x.kind];
    const action = x.kind === 'screen' && x.route != null ? `<a class="btn pri" href="#/p/${id}/live/app?route=${encodeURIComponent(x.route.replace(/:\w+/g, '1'))}">See it live</a>`
      : x.kind === 'endpoint' ? (x.remote ? `<div class="sub">This runs on ${esc(x.remote)} after you deploy, not on your computer, so it can’t be tried here.</div>` : `<a class="btn pri" href="#/p/${id}/live/api?ep=${encodeURIComponent(x.id)}">Try it</a>`)
      : x.kind === 'table' ? `<a class="btn pri" href="#/p/${id}/live/db?table=${encodeURIComponent(x.name)}">See its rows</a>` : '';
    $('#pdetail').innerHTML = `<div class="pd">
      <div class="k">${kindTxt}</div>
      <h3>${x.kind === 'endpoint' ? `<b class="mt ${METHOD_CLS(x.method)}">${esc(x.method)}</b> <span class="mono">${esc(x.route)}</span>` : esc(x.name)}</h3>
      ${x.kind === 'screen' && x.route ? `<div class="mono sub">${esc(x.route)}</div>` : ''}
      <div class="pstat st-${x.status}"><i class="dot"></i>${STATUS_TXT[x.status]}</div>
      <dl class="pfacts"><dt>Code</dt><dd class="mono">${esc(x.file)}${x.line > 1 ? ':' + x.line : ''}</dd>
        ${x.handler ? `<dt>Handled in</dt><dd class="mono">${esc(x.handler.file)}:${x.handler.line}</dd>` : ''}
        <dt>Found by</dt><dd>${esc(x.via)}</dd>
        ${x.kind === 'table' && x.columns.length ? `<dt>Columns</dt><dd>${x.columns.map((cn) => `<span class="chip mono">${esc(cn)}</span>`).join('')}</dd>` : ''}
        ${x.kind === 'endpoint' && x.fields?.length ? `<dt>Sends</dt><dd>${x.fields.map((cn) => `<span class="chip mono">${esc(cn)}</span>`).join('')}</dd>` : ''}
      </dl>
      <div style="margin:14px 0">${action}</div>
      <div class="k" style="margin-bottom:6px">${ls.length ? 'Built in' : 'Lessons'}</div>
      ${ls.length ? ls.map((l) => `<a class="plesson ${p.progress[l.id]?.done ? 'done' : ''}" href="#/p/${id}/l/${l.id}"><i>${p.progress[l.id]?.done ? '✓' : (/^C/.test(l.id) ? '$' : '') + l.id.slice(1)}</i><span>${esc(l.title)}</span></a>`).join('') : '<div class="sub">None of your lessons cover this file yet.</div>'}
      <div class="k" style="margin:16px 0 6px">Connected to</div>
      ${conn.length ? conn.map((n) => `<button class="pconn" data-go="${esc(n.id)}"><i class="dot st-${n.status}"></i>${n.kind === 'endpoint' ? `<b class="mt ${METHOD_CLS(n.method)}">${esc(n.method)}</b> <span class="mono">${esc(n.route)}</span>` : `${esc(n.name)} <span class="sub">${n.kind === 'table' ? 'table' : 'screen'}</span>`}</button>`).join('') : '<div class="sub">Nothing found. It may connect in ways Unvibe can’t see from the code.</div>'}
    </div>`;
    $$('#pdetail [data-go]').forEach((b) => b.onclick = () => select(b.dataset.go, true));
  };
  const select = (pid, scroll) => {
    selected = pid; light(); detail(pid);
    if (scroll) $(`.pc[data-id="${CSS.escape(pid)}"]`)?.scrollIntoView({ block: 'nearest' });
  };
  $('#pcols').addEventListener('click', (e) => { const b = e.target.closest('.pc'); if (b) select(b.dataset.id); });
  $('#pcols').addEventListener('mouseover', (e) => { const b = e.target.closest('.pc'); const n = b?.dataset.id || null; if (n !== hover) { hover = n; light(); } });
  $('#pcols').addEventListener('mouseleave', () => { hover = null; light(); });
  $$('.plist').forEach((l) => l.addEventListener('scroll', wires));
  window.onresize = wires;
  const f = $('#pfilter');
  if (f) f.oninput = () => { const q = f.value.toLowerCase(); $$('.pc').forEach((b) => { const x = byId[b.dataset.id]; b.hidden = !!q && !`${x.name} ${x.file} ${x.route || ''}`.toLowerCase().includes(q); }); wires(); };
  // deep links: ?file=… (from a finished lesson) or ?part=…
  const want = query.get('part') || (query.get('file') && all.find((x) => x.file === query.get('file'))?.id);
  if (want && byId[want]) select(want, true);
}

// ======================= Live =======================
let L = null; // live state for the open project
export async function renderLive(c, sub = 'app', query = new URLSearchParams()) {
  ctx = c; stopLivePolling();
  const p = c.project, id = p.meta.id;
  if (!L || L.id !== id) L = { id, since: 0, log: [], parts: null, db: null, dbSource: null, table: null, offset: 0, ep: null, resp: null, route: '/', bodies: {} };
  if (query.get('route')) L.route = query.get('route');
  if (query.get('ep')) L.ep = query.get('ep');
  if (query.get('table')) { L.table = query.get('table'); L.offset = 0; }
  L.sub = sub;
  c.view.innerHTML = `<div class="live">
    <div class="lhead" id="lhead"></div>
    <div class="ltabs" id="ltabs">${[['app', 'App'], ['api', 'API'], ['db', 'Database'], ['out', 'Output'], ['keys', 'Keys']].map(([k, t]) => `<a href="#/p/${id}/live/${k}" class="${k === sub ? 'on' : ''}" data-k="${k}">${t}</a>`).join('')}</div>
    <div class="lbody" id="lbody"><div class="empty">Loading…</div></div>
  </div>`;
  if (!L.parts) L.parts = await c.api('GET', `/api/projects/${id}/parts`).catch(() => ({ screens: [], endpoints: [], tables: [], links: [] }));
  await refresh(true);
}
async function refresh(first) {
  const id = L.id;
  if (!$('#lbody') || !location.hash.includes(`/p/${id}/live`)) return;
  const r = await ctx.api('GET', `/api/projects/${id}/run`).catch((e) => ({ error: e.message }));
  if (r.error) { $('#lbody').innerHTML = `<div class="empty err">${esc(r.error)}</div>`; return; }
  const changed = !L.r || L.r.run.status !== r.run.status || JSON.stringify(L.r.run.services.map((s) => [s.status, s.url])) !== JSON.stringify(r.run.services.map((s) => [s.status, s.url])) || JSON.stringify(L.r.run.steps.map((s) => s.state)) !== JSON.stringify(r.run.steps.map((s) => s.state));
  L.r = r;
  if (r.run.seq > L.since) { const lg = await ctx.api('GET', `/api/projects/${id}/run/logs?since=${L.since}`); L.log.push(...lg.lines); L.since = lg.seq; if (L.log.length > 3000) L.log.splice(0, L.log.length - 3000); }
  head();
  if (first || changed) body(); else if (L.sub === 'out' || (!running() && r.run.status === 'starting')) updateLog();
  const st = r.run.status;
  timer = setTimeout(() => refresh(false), ['starting', 'stopping'].includes(st) ? 1200 : st === 'running' ? 3000 : 6000);
}
const running = () => L.r?.run.status === 'running' && L.r.run.services.some((s) => s.status === 'running' && s.url);
const webSvc = () => L.r.run.services.find((s) => s.url && ['frontend', 'fullstack'].includes(s.role)) || L.r.run.services.find((s) => s.url);

function head() {
  const { plan, run } = L.r;
  const missing = plan.env.filter((e) => e.required && !e.set).length;
  const pill = { stopped: ['', 'Not running'], starting: ['busy', 'Starting…'], running: ['on', 'Running'], stopping: ['busy', 'Stopping…'], error: ['bad', 'Problem'] }[run.status] || ['', run.status];
  $('#lhead').innerHTML = `<span class="rpill ${pill[0]}"><i></i>${pill[1]}</span>
    <div class="svcs">${(run.services.length ? run.services : plan.services).map((s) => `<span class="svc ${s.status || ''}" title="${esc(s.error || '')}"><b>${esc(s.roleName || s.role)}</b> <span class="sub">${esc(s.framework)}${s.dir ? ' · ' + esc(s.dir) + '/' : ''}</span>${s.status === 'not answering' || s.status === 'error' ? ` <span class="err">${esc(s.status === 'error' ? 'failed' : 'not answering')}</span> <a class="link" href="#/p/${L.id}/live/out">see why</a>` : s.url ? ` <a class="link mono" href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.url.replace(/^http:\/\//, '').replace(/\/$/, ''))} ↗</a>` : s.status && s.status !== 'waiting' ? ` <span class="sub">${esc(s.status)}</span>` : ''}</span>`).join('')}</div>
    ${missing ? `<a class="btn sm warnbtn" href="#/p/${L.id}/live/keys">${missing} key${missing > 1 ? 's' : ''} needed</a>` : ''}
    ${['starting', 'running'].includes(run.status) ? '<button class="btn sm" id="restart">Restart</button><button class="btn sm" id="stop">Stop</button>' : `<button class="btn pri sm" id="run" ${plan.problems.some((x) => !x.soft) || !plan.services.length ? 'disabled' : ''}>Run</button>`}`;
  const go = async (what) => { try { await ctx.api('POST', `/api/projects/${L.id}/run/${what}`); stopLivePolling(); if (what === 'start') { L.sub = L.sub === 'keys' ? 'app' : L.sub; } refresh(true); } catch (e) { ctx.toast(e.message); } };
  if ($('#run')) $('#run').onclick = () => go('start');
  if ($('#stop')) $('#stop').onclick = () => go('stop');
  if ($('#restart')) $('#restart').onclick = async () => { await ctx.api('POST', `/api/projects/${L.id}/run/stop`); go('start'); };
}

function body() {
  const lb = $('#lbody'); if (!lb) return;
  const sub = L.sub;
  if (sub === 'keys') return keysView(lb);
  if (sub === 'out') return outView(lb);
  if (sub === 'db') return dbView(lb);
  if (sub === 'api') return apiView(lb);
  // app preview
  if (!running()) return setupView(lb);
  const svc = webSvc();
  const screens = L.parts.screens.filter((s) => s.route != null);
  lb.innerHTML = `<div class="prev">
    <div class="pbar">
      <button class="icon" id="pback" title="Back">←</button><button class="icon" id="preload" title="Reload">↻</button>
      <div class="addr"><span class="mono sub">${esc(svc.url.replace(/\/$/, ''))}</span><input id="route" class="mono" list="routes" value="${esc(L.route)}" spellcheck="false"></div>
      <datalist id="routes">${screens.map((s) => `<option value="${esc(s.route.replace(/:\w+/g, '1'))}">${esc(s.name)}</option>`).join('')}</datalist>
      <a class="icon" id="popen" href="${esc(svc.url)}" target="_blank" rel="noopener" title="Open in a new tab">Open ↗</a>
    </div>
    <iframe id="frame" src="${esc(new URL(L.route, svc.url).href)}" title="Your app"></iframe>
  </div>`;
  const nav = () => { L.route = $('#route').value || '/'; if (!L.route.startsWith('/')) L.route = '/' + L.route; $('#frame').src = new URL(L.route, svc.url).href; $('#popen').href = $('#frame').src; };
  $('#route').onchange = nav; $('#route').onkeydown = (e) => { if (e.key === 'Enter') nav(); };
  $('#preload').onclick = () => { $('#frame').src = $('#frame').src; };
  $('#pback').onclick = () => { try { $('#frame').contentWindow.history.back(); } catch {} };
}

function setupView(lb) {
  const { plan, run, folder, ownFolder } = L.r;
  const icon = { todo: '○', doing: '●', done: '✓', error: '✕' };
  const missing = plan.env.filter((e) => e.required && !e.set);
  if (run.status === 'starting' || (run.status === 'error' && run.steps.length)) {
    lb.innerHTML = `<div class="setup"><h2>${run.status === 'error' ? 'Your app didn’t start' : 'Starting your app…'}</h2>
      ${run.error ? `<p class="err">${esc(run.error)}</p>` : '<p class="muted">The first time takes a few minutes while packages download. After that it starts in seconds.</p>'}
      <div class="jsteps">${run.steps.map((s) => `<div class="jstep ${s.state}"><i>${icon[s.state] || '○'}</i><div>${esc(s.label)} <span class="n mono">${esc(s.detail)}</span>${s.note ? `<span class="n">${esc(s.note)}</span>` : ''}</div></div>`).join('')}</div>
      ${run.services.filter((s) => s.error).map((s) => `<p class="err">${esc(s.roleName)}: ${esc(s.error)}</p>`).join('')}
      <div class="k" style="margin:18px 0 6px">Output</div><pre class="logbox small" id="logbox"></pre></div>`;
    return updateLog();
  }
  lb.innerHTML = `<div class="setup">
    <h2>See your app running</h2>
    <p class="muted">Unvibe starts your project the way a developer would, on this computer. Then you can use it here, try its API, and watch its database change.</p>
    ${plan.problems.map((x) => `<div class="${x.soft ? 'note' : 'problem'}">${esc(x.text)}${x.link ? ` <a class="link" href="${esc(x.link)}" target="_blank" rel="noopener">Get it ↗</a>` : ''}</div>`).join('')}
    ${plan.steps.length ? `<div class="k" style="margin:16px 0 8px">What happens when you press Run</div>
    <div class="jsteps">${plan.steps.map((s) => `<div class="jstep ${s.done ? 'done' : ''}"><i>${s.done ? '✓' : '○'}</i><div>${esc(s.label)} <span class="n mono">${esc(s.detail)}</span>${s.done ? '<span class="n">already done</span>' : ''}</div></div>`).join('')}</div>` : ''}
    ${missing.length ? `<div class="problem" style="margin-top:16px">Your app reads ${missing.length} setting${missing.length > 1 ? 's' : ''} that ${missing.length > 1 ? 'aren’t' : 'isn’t'} filled in yet: ${missing.map((e) => `<span class="mono">${esc(e.name)}</span>`).join(', ')}. <a class="link" href="#/p/${L.id}/live/keys">Fill them in</a> (or run anyway and see what breaks).</div>` : ''}
    <p class="sub" style="margin-top:16px">Runs in <span class="mono">${esc(folder)}</span>${ownFolder ? ' (your own folder: packages get installed there, like running npm install yourself)' : ' (Unvibe’s copy of your repo)'}. This runs your project’s code on your computer, the same as starting it yourself.</p>
    <button class="btn pri" id="run2" ${plan.problems.some((x) => !x.soft) || !plan.services.length ? 'disabled' : ''}>Run ${esc(L.r.plan.services.length > 1 ? 'both parts' : 'it')}</button>
  </div>`;
  const b = $('#run2'); if (b) b.onclick = () => $('#run')?.click();
}
function updateLog() {
  const box = $('#logbox'); if (!box) return;
  const f = $('#logsvc')?.value || '';
  const atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 30;
  box.innerHTML = L.log.filter((l) => !f || l.svc === f).slice(-800).map((l) => `<div class="ll ${l.kind}"><span class="ls">${esc(l.svc)}</span>${esc(l.line)}</div>`).join('');
  if (atEnd) box.scrollTop = box.scrollHeight;
}
function outView(lb) {
  const svcs = [...new Set(L.log.map((l) => l.svc))];
  lb.innerHTML = `<div class="outv"><div class="inline" style="padding:8px 14px;border-bottom:1px solid var(--line)"><span class="sub">What your app prints while it runs.</span><select class="sel" id="logsvc"><option value="">All</option>${svcs.map((s) => `<option>${esc(s)}</option>`).join('')}</select></div><pre class="logbox" id="logbox"></pre></div>`;
  $('#logsvc').onchange = updateLog;
  updateLog();
}

function keysView(lb) {
  const env = L.r.plan.env;
  const where = { file: 'in your .env file', default: 'example value (local)', unvibe: 'saved in Unvibe' };
  lb.innerHTML = `<div class="setup keys"><h2>Keys and settings your app reads</h2>
    <p class="muted">Found in <span class="mono">.env.example</span> files and in the code. Values you enter stay on this computer (in Unvibe’s data folder) and are only given to your app when Unvibe runs it. Public ones (<span class="mono">VITE_</span>, <span class="mono">NEXT_PUBLIC_</span>…) end up in the browser, so never put a secret there.</p>
    ${env.length ? `<div class="envlist">${env.map((e) => `<div class="envrow ${e.required && !e.set ? 'need' : ''}">
      <div><div class="mono">${esc(e.name)}${e.public ? ' <span class="tag">public</span>' : ''}${e.secret && !e.public ? ' <span class="tag">secret</span>' : ''}</div>
        <div class="sub">${e.set ? esc(where[e.set]) : e.required ? 'needed' : 'optional'} · used in ${e.from.map(esc).join(', ')}${e.example ? ` · e.g. <span class="mono">${esc(e.example)}</span>` : ''}</div></div>
      <input class="tin" data-env="${esc(e.name)}" type="${e.secret ? 'password' : 'text'}" placeholder="${e.set === 'file' ? 'set in your .env' : e.set === 'default' ? 'using example value' : e.valueMasked ? esc(e.valueMasked) : ''}" autocomplete="off" spellcheck="false">
    </div>`).join('')}</div>
    ` : '<p class="sub">Unvibe didn’t find any keys or settings this app reads.</p>'}
    <div class="envrow"><div><input class="tin mono" id="newName" placeholder="ANOTHER_KEY" spellcheck="false" style="margin:0;width:240px"><div class="sub" style="margin-top:4px">Add one the code doesn’t name, e.g. <span class="mono">SUPABASE_SERVICE_ROLE_KEY</span> to see every row in the Database tab.</div></div><input class="tin" id="newVal" type="password" placeholder="value" autocomplete="off"></div>
    <div class="inline" style="margin-top:14px"><button class="btn pri" id="saveEnv">Save</button><span class="sub">Restart the app after changing keys. To remove a saved value, type a single space and save.</span></div>
  </div>`;
  const sv = $('#saveEnv');
  if (sv) sv.onclick = async () => {
    const values = {}; $$('[data-env]').forEach((i) => { if (i.value === ' ') values[i.dataset.env] = ''; else if (i.value.trim()) values[i.dataset.env] = i.value.trim(); });
    const nn = $('#newName').value.trim().toUpperCase(), nv = $('#newVal').value.trim();
    if (nn || nv) { if (!/^[A-Z][A-Z0-9_]*$/.test(nn) || !nv) return ctx.toast('Give the new key a NAME_LIKE_THIS and a value.'); values[nn] = nv; }
    if (!Object.keys(values).length) return ctx.toast('Nothing to save. Type a value first.');
    await ctx.api('POST', `/api/projects/${L.id}/run/env`, { values });
    L.db = null; ctx.toast('Saved. Restart the app to use them.');
    stopLivePolling(); refresh(true);
  };
}

// ---------- API ----------
function exampleBody(ep) {
  if (!ep || ['GET', 'DELETE', 'HEAD'].includes(ep.method) || !ep.fields?.length) return ep && ['POST', 'PUT', 'PATCH'].includes(ep.method) ? '{\n  \n}' : '';
  return JSON.stringify(Object.fromEntries(ep.fields.map((f) => [f, /^(done|completed|active|is\w+|enabled)$/i.test(f) ? true : /(id|count|amount|price|rating|qty|quantity|age|number)$/i.test(f) ? 1 : ''])), null, 2);
}
function apiView(lb) {
  const eps = L.parts.endpoints;
  if (!eps.length) { lb.innerHTML = '<div class="setup"><h2>No API routes</h2><p class="muted">Unvibe didn’t find API routes in this project. Its screens may talk to a hosted database directly (see the Database tab), or it’s a static site.</p></div>'; return; }
  const ep = eps.find((e) => e.id === L.ep) || eps.find((e) => !e.remote) || eps[0];
  L.ep = ep.id;
  const path0 = ep.route.replace(/:\w+|\*/g, '1');
  lb.innerHTML = `<div class="apiv">
    <div class="eplist">${eps.length > 12 ? '<input class="tin" id="epf" placeholder="Filter…" style="margin:8px;width:calc(100% - 16px)">' : ''}${eps.map((e) => `<button class="ep ${e.id === ep.id ? 'on' : ''} st-${e.status}" data-ep="${esc(e.id)}"><i class="dot"></i><b class="mt ${METHOD_CLS(e.method)}">${esc(e.method)}</b><span class="mono">${esc(e.route)}</span></button>`).join('')}</div>
    <div class="epmain">
      <div class="sub" style="margin-bottom:8px"><span class="mono">${esc(ep.file)}:${ep.line}</span>${ep.handler ? ` → <span class="mono">${esc(ep.handler.file)}:${ep.handler.line}</span>` : ''}${ep.remote ? ` · runs on ${esc(ep.remote)} after you deploy, not on this computer` : ''}</div>
      <div class="reqline"><select class="sel" id="rm">${['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => `<option ${m === (ep.method === 'ANY' ? 'GET' : ep.method) ? 'selected' : ''}>${m}</option>`).join('')}</select>
        <input class="tin mono" id="rp" value="${esc(L.bodies[ep.id]?.path ?? path0)}" spellcheck="false"><button class="btn pri" id="send" ${running() && !ep.remote ? '' : 'disabled'}>Send</button></div>
      ${/:\w+/.test(ep.route) ? `<div class="sub" style="margin-top:4px">Replace <span class="mono">${esc(ep.route.match(/:\w+/g).join(', '))}</span> with a real value (e.g. an id from the Database tab).</div>` : ''}
      <div class="k" style="margin:12px 0 4px">Body <span class="sub" style="text-transform:none;letter-spacing:0">JSON${ep.fields?.length ? `, fields read by the code: ${ep.fields.map(esc).join(', ')}` : ''}</span></div>
      <textarea class="tin mono reqbody" id="rb" spellcheck="false">${esc(L.bodies[ep.id]?.body ?? exampleBody(ep))}</textarea>
      <details style="margin-top:8px"><summary class="sub">Headers (for logged-in routes)</summary><textarea class="tin mono" id="rh" rows="3" placeholder="Authorization: Bearer …">${esc(L.bodies[ep.id]?.headers || '')}</textarea></details>
      ${running() ? '' : `<div class="problem" style="margin-top:12px">Start the app to send requests. <button class="link" id="runFromApi">Run</button></div>`}
      <div id="resp">${L.resp && L.resp.ep === ep.id ? respHtml(L.resp) : ''}</div>
    </div></div>`;
  $$('.eplist [data-ep]').forEach((b) => b.onclick = () => { saveDraft(ep); L.ep = b.dataset.ep; apiView(lb); });
  const f = $('#epf'); if (f) f.oninput = () => $$('.eplist [data-ep]').forEach((b) => { b.hidden = !b.textContent.toLowerCase().includes(f.value.toLowerCase()); });
  const rf = $('#runFromApi'); if (rf) rf.onclick = () => $('#run')?.click();
  $('#send').onclick = async () => {
    saveDraft(ep);
    const headers = {}; for (const line of ($('#rh')?.value || '').split('\n')) { const i = line.indexOf(':'); if (i > 0) headers[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
    const b = $('#rb').value.trim();
    if (b) { try { JSON.parse(b); } catch { $('#resp').innerHTML = '<div class="err" style="margin-top:12px">The body isn’t valid JSON. Check the quotes and commas.</div>'; return; } }
    $('#send').disabled = true; $('#resp').innerHTML = '<div class="sub" style="margin-top:12px">Sending…</div>';
    try {
      const r = await ctx.api('POST', `/api/projects/${L.id}/run/request`, { method: $('#rm').value, path: $('#rp').value, body: b || undefined, headers });
      L.resp = { ...r, ep: ep.id };
      $('#resp').innerHTML = respHtml(L.resp);
      const tb = L.parts.links.filter((l) => l.from === ep.id && l.to.startsWith('t:')).map((l) => L.parts.tables.find((t) => t.id === l.to)?.name).filter(Boolean);
      if (tb.length && $('#rm').value !== 'GET') $('#resp').insertAdjacentHTML('beforeend', `<div class="sub" style="margin-top:8px">This route writes to ${tb.map((t) => `<a class="link" href="#/p/${L.id}/live/db?table=${encodeURIComponent(t)}">${esc(t)}</a>`).join(', ')}. Look at the table to see the change.</div>`);
      L.db = null;
    } catch (e) { $('#resp').innerHTML = `<div class="err" style="margin-top:12px">${esc(e.message)}</div>`; }
    $('#send').disabled = false;
  };
}
function saveDraft(ep) { if ($('#rb')) L.bodies[ep.id] = { body: $('#rb').value, path: $('#rp').value, headers: $('#rh')?.value || '' }; }
function respHtml(r) {
  const cls = r.status < 300 ? 'ok' : r.status < 400 ? 'info' : 'bad';
  const pretty = r.json != null ? JSON.stringify(r.json, null, 2) : r.body;
  const hint = r.status === 401 || r.status === 403 ? 'This route needs you to be logged in. Copy the Authorization header or cookie from your browser’s developer tools into Headers.'
    : r.status === 404 ? 'Not found: check the path, and that this route exists in the code that’s running.'
    : r.status === 400 || r.status === 422 ? 'Your app rejected the input. The message above usually says which field is wrong.'
    : r.status >= 500 ? 'Your app crashed on this request. The Output tab shows the error.' : '';
  return `<div class="resp"><div class="inline"><span class="rcode ${cls}">${r.status} ${esc(r.statusText)}</span><span class="sub">${r.ms} ms · ${esc(r.service)}</span></div>
    ${hint ? `<div class="sub" style="margin-top:6px">${esc(hint)}</div>` : ''}
    <pre class="rbody">${esc(pretty || '(empty)')}</pre></div>`;
}

// ---------- Database ----------
async function dbView(lb) {
  lb.innerHTML = '<div class="empty">Looking at your database…</div>';
  if (!L.db) L.db = await ctx.api('GET', `/api/projects/${L.id}/db${L.dbSource ? `?source=${encodeURIComponent(L.dbSource)}` : ''}`).catch((e) => ({ error: e.message, sources: [], tables: [] }));
  const d = L.db;
  if (!$('#lbody') || L.sub !== 'db') return;
  const codeTables = L.parts.tables;
  if (!d.sources.length) {
    const supa = codeTables.some((t) => /Supabase/.test(t.via)) || L.r.plan.env.some((e) => /SUPABASE/.test(e.name));
    lb.innerHTML = `<div class="setup"><h2>No database to look at yet</h2>
      <p class="muted">${supa ? 'Your app uses Supabase. Add your Supabase URL and key under <a class="link" href="#/p/' + L.id + '/live/keys">Keys</a> and the tables show up here.'
        : codeTables.length ? 'Your code defines tables, but there’s no database file yet. Press Run: most apps create it the first time they start.'
        : 'Unvibe didn’t find a database in this project.'}</p>
      ${codeTables.length ? `<div class="k" style="margin:14px 0 6px">Tables in your code</div>${codeTables.map((t) => `<div class="sub"><span class="mono" style="color:var(--ink)">${esc(t.name)}</span> ${t.columns.length ? '· ' + t.columns.map(esc).join(', ') : ''}</div>`).join('')}` : ''}</div>`;
    return;
  }
  const live = d.tables;
  const liveNames = new Set(live.map((t) => t.name.toLowerCase()));
  const notYet = codeTables.filter((t) => !liveNames.has(t.name.toLowerCase()));
  if (!L.table || !live.some((t) => t.name === L.table)) L.table = live.find((t) => t.name.toLowerCase() === (L.table || '').toLowerCase())?.name || live[0]?.name || null;
  lb.innerHTML = `<div class="dbv">
    <div class="tlist">
      ${d.sources.length > 1 ? `<select class="sel" id="dbsrc" style="margin:8px;width:calc(100% - 16px)">${d.sources.map((s) => `<option value="${esc(s.id)}" ${s.id === d.source.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>` : `<div class="k" style="padding:10px 12px 4px">${esc(d.source.name)}</div>`}
      ${d.error ? `<div class="err" style="padding:8px 12px">${esc(d.error)}</div>` : ''}
      ${live.map((t) => `<button class="tb ${t.name === L.table ? 'on' : ''}" data-t="${esc(t.name)}"><span class="mono">${esc(t.name)}</span><span class="sub">${t.count ?? ''}</span></button>`).join('')}
      ${notYet.length && !d.error ? `<div class="sub" style="padding:10px 12px 4px">In your code, not in this database yet:</div>${notYet.map((t) => `<div class="tb ghost"><span class="mono">${esc(t.name)}</span></div>`).join('')}` : ''}
      <div style="padding:10px 12px"><button class="link" id="dbre">Refresh</button></div>
    </div>
    <div class="tview" id="tview">${L.table ? '<div class="sub" style="padding:14px">Loading rows…</div>' : '<div class="sub" style="padding:14px">No tables yet.</div>'}</div></div>`;
  $$('.tlist [data-t]').forEach((b) => b.onclick = () => { L.table = b.dataset.t; L.offset = 0; $$('.tlist .tb').forEach((x) => x.classList.toggle('on', x === b)); rowsView(); });
  const src = $('#dbsrc'); if (src) src.onchange = () => { L.dbSource = src.value; L.db = null; L.table = null; dbView(lb); };
  $('#dbre').onclick = () => { L.db = null; dbView(lb); };
  if (L.table) rowsView();
}
async function rowsView() {
  const tv = $('#tview'); if (!tv) return;
  const src = L.db.source.id;
  let r;
  try { r = await ctx.api('GET', `/api/projects/${L.id}/db/rows?source=${encodeURIComponent(src)}&table=${encodeURIComponent(L.table)}&limit=50&offset=${L.offset}`); }
  catch (e) { tv.innerHTML = `<div class="err" style="padding:14px">${esc(e.message)}</div>`; return; }
  const cell = (v) => v == null ? '<span class="null">null</span>' : typeof v === 'object' ? esc(JSON.stringify(v)) : esc(String(v)).slice(0, 300);
  const codeT = L.parts.tables.find((t) => t.name.toLowerCase() === L.table.toLowerCase());
  tv.innerHTML = `<div class="thead"><span class="mono" style="font-size:14px">${esc(L.table)}</span><span class="sub">${r.count} row${r.count === 1 ? '' : 's'}${r.order ? ' · ' + esc(r.order) : ''}${codeT ? ` · defined in <span class="mono">${esc(codeT.file)}</span>` : ''}</span>
      <span style="margin-left:auto" class="inline">${L.offset > 0 ? '<button class="btn sm" id="pprev">← Newer</button>' : ''}${L.offset + 50 < r.count ? '<button class="btn sm" id="pnext">Older →</button>' : ''}<button class="btn sm" id="rre">Refresh</button></span></div>
    ${r.note ? `<div class="note" style="margin:8px 14px">${esc(r.note)}</div>` : ''}
    ${r.rows.length ? `<div class="grid"><table><thead><tr>${r.columns.map((cn) => `<th>${esc(cn)}</th>`).join('')}</tr></thead><tbody>${r.rows.map((row) => `<tr>${r.columns.map((cn) => `<td>${cell(row[cn])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
      : `<div class="sub" style="padding:14px">Empty. ${running() ? 'Use your app (App tab) or send a request (API tab), then press Refresh.' : 'Run your app and add something.'}</div>`}`;
  const pv = $('#pprev'); if (pv) pv.onclick = () => { L.offset = Math.max(0, L.offset - 50); rowsView(); };
  const nx = $('#pnext'); if (nx) nx.onclick = () => { L.offset += 50; rowsView(); };
  $('#rre').onclick = async () => { L.db = await ctx.api('GET', `/api/projects/${L.id}/db?source=${encodeURIComponent(src)}`); const t = L.db.tables.find((x) => x.name === L.table); const b = $(`.tlist [data-t="${CSS.escape(L.table)}"] .sub`); if (b && t) b.textContent = t.count ?? ''; rowsView(); };
}
