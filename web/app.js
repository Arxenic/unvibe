import { GhostEditor } from './editor.js';
import { functionAt, lineLabel } from './lessonview.js';
import { renderApp, renderLive, stopLivePolling } from './live.js';

const TOKEN = document.querySelector('meta[name=unvibe-token]').content;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const view = $('#view');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NAME = new Proxy({ claude: 'Claude', codex: 'ChatGPT' }, { get: (t, k) => t[k] || (S.catalog || []).find((p) => p.id === k)?.name || k });
const isFreeId = (id) => (S.catalog || []).some((p) => p.id === id);
const LANG_COLORS = ['#f0a541', '#82b8e8', '#a9cf86', '#d7a0e0', '#e46b5e', '#8fc0b8', '#c9b27c', '#9a9a9a'];

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { 'X-Unvibe-Token': TOKEN, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('in'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('in'), 3200); }

const S = { state: null, project: null, projectId: null, catalog: null };

// ---------------- top bar ----------------
// Parts with nothing technical to type: documentation files, or parts that are only comments.
const DOC_FILE = /\.(md|mdx|markdown|txt|rst|adoc)$|(^|\/)(LICENSE|LICENCE|CHANGELOG|CONTRIBUTING|AUTHORS|NOTICE|CODE_OF_CONDUCT)(\.\w+)?$/i;
const BLOCK_CLOSE = { '/*': '*/', '<!--': '-->', '{/*': '*/}', '"""': '"""', "'''": "'''" };
function nothingToType(lesson, lines) {
  if (lesson.kind === 'commands') return null;
  if (DOC_FILE.test(lesson.path)) return /readme/i.test(lesson.path) ? 'This is the README: the project’s description and instructions, written for people. There’s no code to learn from typing it.' : 'This is a documentation file, written for people. There’s no code to learn from typing it.';
  let inBlock = null, code = 0, comment = 0;
  for (const raw of lines) {
    const l = raw.trim(); if (!l) continue;
    if (inBlock) { comment++; if (l.includes(inBlock)) inBlock = null; continue; }
    if (/^(\/\/|#(?!!)|--\s|;|%)/.test(l)) { comment++; continue; }
    const open = l.match(/^(\/\*|<!--|\{\/\*|"""|''')/);
    if (open) { comment++; const close = BLOCK_CLOSE[open[1]]; if (!l.slice(open[1].length).includes(close)) inBlock = close; continue; }
    code++;
  }
  return code + comment >= 3 && comment / (code + comment) >= 0.9 ? 'This part is all comments: notes written for people, not code that runs.' : null;
}
const lnum = (id) => (/^C/.test(id) ? '$' + id.slice(1) : id.slice(1));
function pct(v) { return v == null ? '—' : (Math.round(v * 10) / 10) + '%'; }
function renderTop(tab) {
  const p = S.project;
  $('#topRepo').hidden = !p; $('#topNav').hidden = !p;
  $('#topSet').classList.toggle('on', location.hash.startsWith('#/settings'));
  if (p) $('#topRepo').textContent = p.meta.name;
  $$('#topNav a').forEach((a) => {
    a.classList.toggle('on', a.dataset.tab === tab);
    const lid = nextLesson(p)?.id;
    a.href = a.dataset.tab === 'work' ? `#/p/${p?.meta.id}/l/${S.lastLesson?.[p?.meta.id] || lid || 'L1'}` : a.dataset.tab === 'live' ? `#/p/${p?.meta.id}/live/${S.liveSub?.[p?.meta.id] || 'app'}` : `#/p/${p?.meta.id}/${a.dataset.tab}`;
  });
  const st = S.state; if (!st) return;
  renderUpdate();
  const prov = st.settings.provider, ps = st.providers[prov];
  const u = ps?.usage;
  const team = st.team?.routes;
  if (st.settings.aiMode !== 'one' && st.team && st.team.team.filter((t) => t.on).length > 1) {
    const on = st.team.team.filter((t) => t.on).length;
    $('#aiPill').href = '#/settings';
    $('#aiPill').innerHTML = `<span>${on} AIs</span><span class="sub">${esc(NAME[team.analysis[0]?.id] || '')} maps · ${esc(NAME[team.lesson[0]?.id] || '')} explains</span>`;
    return;
  }
  if (isFreeId(prov)) {
    const f = st.providers.free?.[prov];
    const d = f?.usage?.daily;
    $('#aiPill').innerHTML = f?.connected
      ? `<span>${esc(NAME[prov])}</span><span class="sub mono">${d ? `${pct(d.usedPct)} of today` : 'free'}</span>`
      : `<span class="err">${esc(NAME[prov])} not connected</span>`;
    $('#aiPill').href = '#/connect/' + prov;
    return;
  }
  $('#aiPill').href = '#/settings';
  $('#aiPill').innerHTML = ps?.loggedIn
    ? `<span>${NAME[prov]}</span>${u?.weekly != null ? `<span class="bar${u.weekly > 80 ? ' hi' : ''}"><i style="width:${Math.min(100, u.weekly)}%"></i></span><span class="mono">${pct(u.weekly)} week</span>` : ''}`
    : `<span class="err">AI not connected</span>`;
}

// ---------------- router ----------------
async function route() {
  const [h0, qs] = (location.hash.replace(/^#/, '') || '/').split('?');
  const h = h0 || '/', query = new URLSearchParams(qs || '');
  const m = h.match(/^\/p\/([^/]+)(?:\/(map|path|l|app|live)(?:\/([^/]+))?)?$/);
  stopLivePolling();
  try {
    if (!S.state) S.state = await api('GET', '/api/state');
    if (!S.catalog) S.catalog = await api('GET', '/api/free/catalog');
    if (!S.updateAt || Date.now() - S.updateAt > 600_000) await refreshUpdate();
    if (h === '/settings') { S.project = null; renderTop(); return renderSettings(); }
    const c = h.match(/^\/connect(?:\/([\w-]+))?$/);
    if (c) { S.project = null; renderTop(); return renderConnect(c[1]); }
    if (!m) { S.project = null; renderTop(); return renderHome(); }
    const id = m[1];
    if (S.projectId !== id || !S.project) { S.project = await api('GET', `/api/projects/${id}`); S.projectId = id; }
    const lctx = { api, toast, view, project: S.project };
    if (m[2] === 'app') { S.project = await api('GET', `/api/projects/${id}`); lctx.project = S.project; renderTop('app'); return renderApp(lctx, query); }
    if (m[2] === 'live') { (S.liveSub ||= {})[id] = m[3] || 'app'; renderTop('live'); return renderLive(lctx, m[3] || 'app', query); }
    if (!S.project.analysis) { renderTop('path'); return renderOverview(); }
    if (m[2] === 'map') { renderTop('map'); return renderMap(); }
    if (m[2] === 'l') { renderTop('work'); return renderWork(m[3]); }
    renderTop('path'); return renderPath();
  } catch (e) {
    view.innerHTML = `<div class="empty"><div class="err">${esc(e.message)}</div><p><a class="link" href="#/">Back to start</a></p></div>`;
  }
}
window.addEventListener('hashchange', route);
window.addEventListener('unvibe-focus', (e) => { if (S.project?.meta.id === e.detail.pid) { S.project.focus = e.detail.focus; if (/\/path(\?|$)/.test(location.hash)) renderPath(); } });
// The first background check finishes a few seconds after start-up: pick its answer up (this reads what the server already knows; it never asks GitHub).
setTimeout(() => { if (!S.installing) refreshUpdate(); }, 8000);
setInterval(() => { if (!S.installing && !document.hidden) refreshUpdate(); }, 5 * 60_000);

// ---------------- updates ----------------
async function refreshUpdate() {
  try { S.update = await api('GET', '/api/update'); S.updateAt = Date.now(); } catch { S.update = null; }
  renderUpdate();
}
function renderUpdate() {
  const u = S.update, chip = $('#updChip'), pan = $('#updPanel');
  if (!chip || !pan) return;
  if (!u?.available) { chip.hidden = true; try { pan.hidePopover(); } catch {} return; }
  chip.hidden = false;
  if (!('popover' in HTMLElement.prototype)) { chip.removeAttribute('popovertarget'); chip.onclick = () => { location.hash = '#/settings'; }; return; }
  if (S.installing || (pan.matches(':popover-open') && pan.dataset.latest === u.latest)) return;   // don't redraw under the learner's hands
  pan.dataset.latest = u.latest;
  pan.innerHTML = `<h2>Update available</h2>
    <p class="sub">${u.behind === 1 ? 'There is 1 new change' : `There are ${u.behind} new changes`} since the version on this computer.</p>
    ${u.titles.length ? `<ul class="updlist">${u.titles.map((t) => `<li>${esc(t)}</li>`).join('')}${u.more ? `<li class="more">and ${u.more} more</li>` : ''}</ul>` : ''}
    <p class="updhow">Unvibe downloads it, restarts itself and comes back to this page, in about 20 seconds. Your projects and settings are kept. A running preview of your app will stop.</p>
    <div class="inline"><button type="button" class="btn pri" id="updNow">Update now</button>${u.url ? `<a class="btn" href="${esc(u.url)}" target="_blank" rel="noopener noreferrer">See every change</a>` : ''}<button type="button" class="link" id="updLater">Not now</button></div>
    <p class="updmsg" id="updMsg" role="status" aria-live="polite"></p>
    <details class="updhand"><summary>Update by hand instead</summary><p class="updhow">${esc(u.how.text)}</p>${u.how.command ? `<pre class="updcmd mono">${esc(u.how.command)}</pre>` : ''}</details>`;
  $('#updNow').onclick = (e) => installUpdate(e.target, (t, bad) => { const m = $('#updMsg'); if (!m) return; m.textContent = t; m.classList.toggle('bad', !!bad); if (bad) { const d = $('.updhand'); if (d) d.open = true; } });
  $('#updLater').onclick = async () => {
    try { pan.hidePopover(); } catch {}
    try { S.update = await api('POST', '/api/update/dismiss', { sha: u.latest }); } catch {}
    renderUpdate(); $('#topSet')?.focus();
  };
}
async function installUpdate(btn, say) {
  const label = btn.textContent;
  S.installing = true;
  btn.disabled = true; btn.textContent = 'Updating…'; say('Downloading the update…');
  try {
    const r = await api('POST', '/api/update/apply');
    say('Restarting Unvibe… this page reloads by itself.');
    const until = Date.now() + 60_000;
    for (;;) {
      await new Promise((ok) => setTimeout(ok, 700));
      const p = await fetch('/api/ping', { cache: 'no-store' }).then((x) => x.json()).catch(() => null);
      if (p?.app === 'unvibe' && p.boot !== r.boot) break;
      if (Date.now() > until) throw new Error('Unvibe did not come back by itself. Open it again from its icon or with npm start.');
    }
    location.reload();
  } catch (e) { S.installing = false; btn.disabled = false; btn.textContent = label; say(e.message || 'The update did not work.', true); }
}
function updateSection(set) {
  const u = S.update || {};
  let line;
  if (set.updateCheck === false) line = 'Update check is off.';
  else if (u.known === false) line = 'Unvibe can’t tell which version this copy is (it wasn’t put here by the installer or by Git), so it can’t check.';
  else if (u.comparable === false) line = 'This copy has changes the official Unvibe doesn’t have (or was built from a version GitHub doesn’t know), so it can’t be compared.';
  else if (u.pending) line = `<b>Update available:</b> ${u.behind === 1 ? '1 new change' : `${u.behind} new changes`}. Unvibe updates itself and restarts in about 20 seconds.`;
  else if (u.checkedAt) line = `You have the newest version. Checked ${esc(new Date(u.checkedAt).toLocaleString())}.`;
  else line = 'Not checked yet.';
  return `<section class="sset" aria-labelledby="s4"><h2 id="s4">Updates</h2>
      <div class="field"><label class="tm"><input type="checkbox" id="updCheck" ${set.updateCheck === false ? '' : 'checked'}><span>Tell me when a newer Unvibe is available</span></label>
        <div class="sub" style="margin-top:6px">Once a day Unvibe asks github.com whether newer changes exist. It sends nothing about you, your projects or your code, and it only downloads something when you press “Update now”.</div></div>
      <div class="field"><div id="updLine">${line}</div>
        <div class="inline" style="margin-top:8px">${u.pending && set.updateCheck !== false ? '<button class="btn pri" id="updApply">Update now</button>' : ''}<button class="btn" id="updCheckNow" ${set.updateCheck === false || u.known === false ? 'disabled' : ''}>Check now</button><span class="sub" id="updSay" role="status" aria-live="polite"></span></div></div>
    </section>`;
}
function bindUpdateSection() {
  const stillHere = () => location.hash.startsWith('#/settings');          // don't repaint Settings over a page the learner has moved to
  $('#updCheck').onchange = async (e) => { S.state.settings = await api('POST', '/api/settings', { updateCheck: e.target.checked }); await refreshUpdate(); if (stillHere()) renderSettings(); };
  const ap = $('#updApply'); if (ap) ap.onclick = (e) => installUpdate(e.target, (t) => { const m = $('#updSay'); if (m) m.textContent = t; });
  $('#updCheckNow').onclick = async (e) => {
    const b = e.target, before = S.update?.checkedAt; b.disabled = true; b.textContent = 'Checking…';
    try { S.update = await api('POST', '/api/update/check'); } catch {}
    renderUpdate(); if (stillHere()) renderSettings();
    if (S.update?.checkedAt === before && !S.update?.available) toast('Couldn’t check right now (offline, or too many tries). Try again later.');
  };
}

async function refreshState(force) {
  S.state = await api('GET', '/api/state' + (force ? '?refresh=1' : ''));
  renderTop();
}


// ---------------- AI team ----------------
function teamPanel(st) {
  const t = st.team; if (!t || !t.team.length) return '';
  const one = t.mode === 'one';
  const chain = (task) => {
    const r = t.routes[task] || [];
    if (!r.length) return '<span class="err">no AI available</span>';
    return `<b>${esc(NAME[r[0].id])}</b> <span class="sub">${esc(r[0].why)}</span>${r.length > 1 ? `<div class="sub">then ${r.slice(1).map((x) => esc(NAME[x.id])).join(' → ')}</div>` : ''}`;
  };
  const pinSel = (task) => `<select class="sel" data-pin="${task}"><option value="">Auto</option>${t.team.filter((x) => x.on).map((x) => `<option value="${x.id}" ${t.pin[task] === x.id ? 'selected' : ''}>${esc(NAME[x.id])}</option>`).join('')}</select>`;
  return `<div class="field"><label class="k">How Unvibe uses your AIs</label>
    <div class="seg" id="aiMode"><button data-v="auto" class="${one ? '' : 'on'}">Use them together</button><button data-v="one" class="${one ? 'on' : ''}">Use only the one I pick</button></div>
    ${one ? '<div class="sub" style="margin-top:6px">Pick the AI with the round button above.</div>' : `
    <div class="team">
      ${t.team.map((x) => `<label class="tm"><input type="checkbox" data-team="${x.id}" ${x.on ? 'checked' : ''}><span>${esc(NAME[x.id])}</span><span class="sub">${esc(x.strengths || '')}</span></label>`).join('')}
    </div>
    <div class="routes">
      <div class="rt"><div class="k">Map the app · plan lessons</div><div>${chain('analysis')}</div><div>${pinSel('analysis')}</div></div>
      <div class="rt"><div class="k">Explain lessons</div><div>${chain('lesson')}</div><div>${pinSel('lesson')}</div></div>
    </div>
    <div class="sub" style="margin-top:6px">If one runs out or fails, the next one takes over by itself. “Get lessons ready” uses them all at the same time.</div>`}
    <div class="team"><label class="tm" style="margin-top:6px"><input type="checkbox" id="localOnly" ${t.localOnly ? 'checked' : ''}><span>Keep my code on this computer</span><span class="sub">only use Ollama / LM Studio</span></label></div>
  </div>`;
}
function bindTeam() {
  const save = async (patch) => { S.state.settings = await api('POST', '/api/settings', patch); await refreshState(); rerender(); };
  const m = $('#aiMode'); if (m) m.onclick = (e) => { const b = e.target.closest('button'); if (b) save({ aiMode: b.dataset.v }); };
  $$('[data-team]').forEach((c) => c.onchange = () => save({ teamOff: { ...(S.state.settings.teamOff || {}), [c.dataset.team]: !c.checked } }));
  $$('[data-pin]').forEach((sel) => sel.onchange = () => save({ pin: { ...(S.state.settings.pin || {}), [sel.dataset.pin]: sel.value } }));
  const lo = $('#localOnly'); if (lo) lo.onchange = () => save({ localOnly: lo.checked });
}
const EFFORT = { low: 'light thinking', medium: 'more thinking', high: 'deep thinking' };
const MODEL = { haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus' };
// "Complex part · Claude Sonnet, more thinking · ≈ 0.4% of your week"
function budgetLine(B, which) {
  if (!B || !B[which]) return '';
  const x = B[which], e = x.estimate || {};
  const who = `${esc(NAME[x.provider])}${x.model ? ' ' + esc(MODEL[x.model] || x.model) : ''}`;
  const cost = e.free ? (e.daily ? `≈ ${pct(e.daily.jobPct)} of today’s free requests` : 'free') : `≈ ${e.weekly}% of your weekly ${esc(NAME[x.provider])} limit`;
  return `<div class="tierline"><span class="tier t-${B.tier}" title="${esc(B.reasons.join(', '))}">${B.tier[0].toUpperCase() + B.tier.slice(1)} part</span> ${who}, ${EFFORT[x.effort] || 'light thinking'} · ${cost}</div>`;
}
function routeLine(order) {
  if (!order?.length) return '';
  return `${esc(NAME[order[0]])} will do this${order.length > 1 ? `; if it can’t, ${order.slice(1, 4).map((x) => esc(NAME[x])).join(', then ')}` : ''}.`;
}

// ---------------- home ----------------
function connectedFree(st) {
  const f = st.providers.free || {};
  const list = (S.catalog || []).filter((p) => f[p.id]?.connected).map((p) => p.id);
  return list;
}
function freeRows(st, set) {
  const ids = connectedFree(st);
  if (!ids.length) return '';
  return `<div class="prov">${ids.map((id) => {
    const f = st.providers.free?.[id] || {};
    const d = f.usage?.daily;
    const model = f.model;
    return `<label class="prow"><input type="radio" name="prov" value="${id}" ${set.provider === id ? 'checked' : ''}>
      <div><div class="nm">${esc(NAME[id])}<span class="tag" style="color:var(--ok);border-color:var(--ok)">free</span></div>
      <div class="meta"><span class="ok">● Connected</span> · <span class="mono">${esc(model || '')}</span>${d ? `<div class="lims"><span>Today</span><span class="bar${d.usedPct > 80 ? ' hi' : ''}"><i style="width:${Math.min(100, d.usedPct)}%"></i></span><span>${pct(d.usedPct)}</span></div>` : ''}</div></div>
      <div><a class="btn sm" href="#/connect/${id}">Manage</a></div></label>`;
  }).join('')}</div>`;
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

// ---- GitHub: connect, then pick one of your own repos (public or private) ----
let ghGen = 0, ghRoutesHandler = null; // ghGen: a response for an older panel or account must never draw into a newer one
async function bindGithub() {
  const box = $('#ghbox'); if (!box) return;
  ++ghGen;
  if (ghRoutesHandler) window.removeEventListener('unvibe-routes', ghRoutesHandler);
  let st; try { st = await api('GET', '/api/github/status'); } catch { box.hidden = true; return; }
  const fmtDate = (d) => (d || '').slice(0, 10);
  const exposure = () => {
    const t = S.state.team || {}, kind = Object.fromEntries((t.team || []).map((x) => [x.id, x.kind]));
    const ids = [...new Set(['analysis', 'lesson'].flatMap((k) => (t.routes?.[k] || []).map((r) => r.id)))];
    return { ids, free: ids.filter((i) => kind[i] === 'free'), sub: ids.filter((i) => kind[i] === 'sub'), local: ids.filter((i) => kind[i] === 'local') };
  };
  const noteFor = (repo) => {
    if (!repo.private) return '';
    const e = exposure(), names = (a) => { const n = a.map((i) => esc(NAME[i])); return n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n.join(''); };
    if (e.free.length) return `<b>Private repo.</b> Its code will be sent to ${names([...e.sub, ...e.free])}. Free AIs (${names(e.free)}) may keep or train on what you send. For private code, open Settings and choose “Use only the one I pick” with Claude, or turn on “Keep my code on this computer”.`;
    if (e.sub.length) return `<b>Private repo.</b> Its code will be sent to ${names(e.sub)} through your own subscription. It is not stored by Unvibe anywhere except this computer.`;
    if (e.local.length) return `<b>Private repo.</b> Its code is processed by ${names(e.local)} on this computer and does not leave it.`;
    return `<b>Private repo.</b> Connect an AI first; until you choose, nothing is sent. Unvibe keeps the downloaded copy on this computer.`;
  };
  const drawOff = () => {
    ++ghGen;
    box.innerHTML = `<div class="sub" style="margin:0 0 10px">Optional. Public repos don’t need this: paste the link above. Connect GitHub to pick from a list of your repos or to open a private one. The token stays on this computer, in a file only you can read.</div>
      <button class="btn" id="ghOpen" aria-expanded="false" aria-controls="ghForm">Connect GitHub</button>
      <div class="ghform" id="ghForm" hidden>
        <ol>
          <li>Open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">GitHub’s token page</a>.</li>
          <li>Name it “Unvibe”, set it to expire in 30 days, and choose which repos it can see.</li>
          <li>Under <b>Repository permissions</b>, set <b>Contents</b> to <b>Read-only</b>. Nothing else is needed.</li>
          <li>Press <b>Generate token</b>, copy it, and paste it here:</li>
        </ol>
        <div class="urlin"><input id="ghTok" type="password" placeholder="github_pat_…" spellcheck="false" autocomplete="off" aria-label="GitHub token"><button class="btn pri" id="ghGo">Connect</button></div>
        <div class="sub" style="margin-top:6px">Already use the GitHub CLI? Run <span class="mono">gh auth login</span> in a terminal, then <button class="link" id="ghRecheck">check again</button>.</div>
        <div class="err" id="ghErr" role="alert"></div>
      </div>`;
    $('#ghOpen').onclick = () => { const f = $('#ghForm'); f.hidden = !f.hidden; $('#ghOpen').setAttribute('aria-expanded', String(!f.hidden)); if (!f.hidden) $('#ghTok').focus(); };
    const go = async () => {
      const b = $('#ghGo'), tok = $('#ghTok').value.trim(); if (!tok) return $('#ghTok').focus();
      b.disabled = true; b.textContent = 'Checking…'; $('#ghErr').textContent = '';
      try { st = await api('POST', '/api/github/connect', { token: tok }); drawOn(); }
      catch (e) { $('#ghErr').textContent = e.message; b.disabled = false; b.textContent = 'Connect'; }
    };
    $('#ghGo').onclick = go;
    $('#ghTok').onkeydown = (e) => { if (e.key === 'Enter') go(); };
    $('#ghRecheck').onclick = async () => { st = await api('GET', '/api/github/status').catch(() => st); if (st.connected) drawOn(); else toast('No GitHub CLI login found yet.'); };
  };
  const drawOn = async () => {
    const mine = ++ghGen;
    box.innerHTML = `<div class="inline" style="margin:0 0 8px"><span class="sub">Signed in as <b>${esc(st.login || 'GitHub')}</b>${st.source === 'gh' ? ' (GitHub CLI)' : ''}</span>
        <button class="link" id="ghRefresh">Refresh</button>${st.source === 'token' ? '<button class="link" id="ghOff">Disconnect</button>' : ''}</div>
      <input id="ghQ" class="ghq" placeholder="Search your repos" spellcheck="false" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="ghList">
      <div class="ghlist" id="ghList" role="listbox" aria-label="Your GitHub repos"><div class="sub" style="padding:10px">Loading your repos…</div></div>
      <div class="ghnote" id="ghNote" role="status" aria-live="polite" hidden></div>`;
    let repos = [], selected = null;
    const rows = () => $$('#ghList .ghrow');
    const showNote = () => { const n = $('#ghNote'); if (!n) return; const html = selected ? noteFor(selected) : ''; n.hidden = !html; n.innerHTML = html; };
    const pick = async (full) => {
      const r = repos.find((x) => x.fullName === full); if (!r) return;
      $('#src').value = r.fullName;
      rows().forEach((x) => x.setAttribute('aria-selected', String(x.dataset.r === full)));
      selected = r;
      showNote();
      $('#scanBtn').focus();
      await refreshState().catch(() => {}); // the notice must reflect the AI that will really be used now
      if (mine === ghGen) showNote();
    };
    ghRoutesHandler = () => { if (mine === ghGen) showNote(); }; // the AI choice changed after the repo was picked
    window.addEventListener('unvibe-routes', ghRoutesHandler);
    const draw = () => {
      const q = $('#ghQ').value.trim().toLowerCase();
      const shown = repos.filter((r) => !q || r.fullName.toLowerCase().includes(q) || r.description.toLowerCase().includes(q)).slice(0, 60);
      $('#ghList').innerHTML = shown.length ? shown.map((r) => `<button class="ghrow" role="option" aria-selected="false" data-r="${esc(r.fullName)}">
          <span class="gn"><span class="mono">${esc(r.fullName)}</span><span class="gb ${r.private ? 'priv' : ''}">${r.private ? '🔒 Private' : 'Public'}</span></span>
          <span class="gs">${esc([r.language, r.pushedAt ? 'updated ' + fmtDate(r.pushedAt) : '', r.archived ? 'archived' : '', r.fork ? 'fork' : ''].filter(Boolean).join(' · '))}</span>
          ${r.description ? `<span class="gd">${esc(r.description)}</span>` : ''}</button>`).join('')
        : `<div class="sub" style="padding:10px">${repos.length ? 'No repo matches that.' : 'No repos found for this account.'}</div>`;
    };
    const load = async (refresh) => {
      try { const r = await api('GET', `/api/github/repos${refresh ? '?refresh=1' : ''}`); if (mine !== ghGen) return; repos = r.repos; draw(); }
      catch (e) { if (mine !== ghGen) return; $('#ghList').innerHTML = `<div class="err" style="padding:10px" role="alert">${esc(e.message)}</div>`; }
    };
    $('#ghList').onclick = (e) => { const b = e.target.closest('.ghrow'); if (b) pick(b.dataset.r); };
    $('#ghQ').oninput = draw;
    $('#ghQ').onkeydown = (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); rows()[0]?.focus(); }
      else if (e.key === 'Enter') { e.preventDefault(); const f = rows()[0]; if (f) pick(f.dataset.r); }
    };
    $('#ghList').onkeydown = (e) => {
      const r = rows(), i = r.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); r[Math.min(r.length - 1, i + 1)]?.focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (i <= 0) $('#ghQ').focus(); else r[i - 1].focus(); }
    };
    $('#ghRefresh').onclick = () => load(true);
    const off = $('#ghOff'); if (off) off.onclick = async () => { await api('POST', '/api/github/disconnect'); st = { connected: false }; drawOff(); };
    load(false);
  };
  if (st.connected) drawOn(); else drawOff();
}

// ---- This computer: Browse for a folder, or find projects in folders you approve ----
function bindLocal() {
  const box = $('#lcbox'); if (!box) return;
  let roots = { approved: [], suggested: [] }, projects = [], truncated = false, ran = false, blocked = [];
  const note = (html, warn) => { const n = $('#lcNote'); if (!n) return; n.hidden = !html; n.innerHTML = html || ''; n.classList.toggle('warn', !!warn); };
  const kinds = (p) => (p.markers.length ? p.markers.join(' · ') : 'Code files');
  const fillFrom = (p) => {
    $('#src').value = p.path;
    if (p.hasCode) note(`<b>${esc(p.name)}</b>: ${esc(kinds(p))} project, ${esc(p.label)}. Scanning only reads it; nothing leaves this computer until you start the AI.`);
    else if (p.incomplete) note(`<b>${esc(p.name)}</b>: no code files turned up in the first few folders, but Unvibe didn’t look deeper (or couldn’t open some folders), so it may still have code. You can scan it to find out.`, true);
    else note(`<b>${esc(p.name)}</b> has no code files in it, so there is little to learn from. You can still scan it, or pick another folder.`, true);
    $('#scanBtn').focus();
  };
  // What the folder dialog (the Browse button) found.
  const showFolder = (f) => {
    if (f.isProject) return fillFrom(f);
    if (f.tooBroad) return note('That folder is too broad to search. Pick the folder with your project in it, or the one that holds your projects.', true);
    if (f.inside.length) {
      projects = f.inside; truncated = f.truncated; ran = true; openPanel(true); drawRoots();
      return note(`No project in <b>${esc(f.shown)}</b> itself, but ${f.inside.length} inside it${f.truncated ? ' (and maybe more)' : ''}. Pick one below.`);
    }
    note(`No code found in <b>${esc(f.shown)}</b>. Pick a folder that has a project in it.`, true);
  };
  const browse = async (forRoot) => {
    const b = forRoot ? $('#lcAdd') : $('#browseBtn'), label = b.textContent;
    b.disabled = true; b.textContent = 'Choose a folder in the window that opened…'; note('');
    try {
      const r = await api('POST', '/api/local/browse');
      if (r.cancelled) return;
      if (forRoot && !r.folder.isProject) { roots = await api('POST', '/api/local/roots', { add: r.folder.path }); await search(); }
      else showFolder(r.folder); // a project itself is filled in, not added as a place to search
    } catch (e) { note(esc(e.message), true); }
    finally { b.disabled = false; b.textContent = label; }
  };
  $('#browseBtn').onclick = () => browse(false);

  const panel = () => $('#lcPanel');
  function openPanel(open) { panel().hidden = !open; $('#lcOpen').setAttribute('aria-expanded', String(open)); }
  const drawRoots = () => {
    const have = roots.approved.length;
    panel().innerHTML = `<div class="sub" style="margin-bottom:8px">${have
      ? 'Looking in these folders. Unvibe reads folder and file names only, a few levels deep, never what is inside your files.'
      : 'Choose where your projects live. Unvibe will look in these folders only, and read folder and file names, never what is inside your files. macOS may ask you to allow access once.'}</div>
      ${have ? `<div class="lcroots">${roots.approved.map((r, i) => `<span class="lcroot mono">${esc(r.label)}<button class="link" data-stop="${i}" aria-label="Stop looking in ${esc(r.label)}">✕</button></span>`).join('')}</div>` : ''}
      ${roots.suggested.length ? `<fieldset class="lcpick"><legend class="sr">Folders to look in</legend>${roots.suggested.map((r, i) => `<label class="lcchk"><input type="checkbox" data-sg="${i}"><span class="mono">${esc(r.label)}</span></label>`).join('')}</fieldset>` : ''}
      <div class="inline" style="gap:8px;flex-wrap:wrap;margin-top:8px">
        ${roots.suggested.length ? '<button class="btn pri" id="lcGo" type="button">Look in the ticked folders</button>' : ''}
        <button class="btn" id="lcAdd" type="button">Choose another folder…</button>
        ${have ? '<button class="link" id="lcAgain" type="button">Search again</button>' : ''}</div>
      <div class="err" id="lcErr" role="alert"></div>
      ${blocked.length ? `<div class="ghnote warn" role="alert">Unvibe couldn’t open ${blocked.map((x) => `<b>${esc(x)}</b>`).join(', ')}. On a Mac, open System Settings → Privacy &amp; Security → Files and Folders (or Full Disk Access), allow the app that started Unvibe (for example Terminal), then press Search again.</div>` : ''}
      <div id="lcResults"></div>`;
    $('#lcAdd').onclick = () => browse(true);
    const go = $('#lcGo'); if (go) go.onclick = async () => {
      const ticked = $$('[data-sg]').filter((c) => c.checked).map((c) => roots.suggested[+c.dataset.sg].path);
      if (!ticked.length) { $('#lcErr').textContent = 'Tick at least one folder, or choose another folder.'; return; }
      try { for (const t of ticked) roots = await api('POST', '/api/local/roots', { add: t }); await search(); } catch (e) { $('#lcErr').textContent = e.message; }
    };
    const again = $('#lcAgain'); if (again) again.onclick = () => search();
    $$('[data-stop]').forEach((b) => b.onclick = async () => {
      roots = await api('POST', '/api/local/roots', { remove: roots.approved[+b.dataset.stop].path }); ran = false; projects = []; drawRoots(); if (roots.approved.length) search();
    });
    if (ran) drawList();
  };
  const rows = () => $$('#lcList .ghrow');
  function drawList() {
    const out = $('#lcResults'); if (!out) return;
    if (!projects.length) { out.innerHTML = ran && !blocked.length ? '<div class="sub" style="padding:10px 0">No code projects found there. Try another folder.</div>' : ''; return; }
    out.innerHTML = `<div class="sub" style="margin:10px 0 6px">${projects.length} project${projects.length === 1 ? '' : 's'}${truncated ? ' (stopped early; there may be more)' : ''}, most recently active first</div>
      ${projects.length > 8 ? '<input id="lcQ" class="ghq" placeholder="Search these projects" spellcheck="false" autocomplete="off" aria-label="Search these projects">' : ''}
      <div class="ghlist" id="lcList" role="listbox" aria-label="Projects on this computer"></div>`;
    const draw = () => {
      const q = ($('#lcQ')?.value || '').trim().toLowerCase();
      const shown = projects.map((p, i) => [p, i]).filter(([p]) => !q || p.name.toLowerCase().includes(q) || p.shown.toLowerCase().includes(q));
      $('#lcList').innerHTML = shown.length ? shown.map(([p, i]) => `<button class="ghrow" role="option" aria-selected="false" data-i="${i}">
          <span class="gn"><span class="mono">${esc(p.name)}</span><span class="gb ${p.hasCode ? '' : 'dim'}">${p.hasCode ? esc(kinds(p)) : p.incomplete ? 'Not sure' : 'No code'}</span></span>
          <span class="gs">${esc(p.shown)} · ${esc(p.label)}</span></button>`).join('') : '<div class="sub" style="padding:10px">No project matches that.</div>';
    };
    draw();
    $('#lcList').onclick = (e) => { const b = e.target.closest('.ghrow'); if (!b) return; rows().forEach((x) => x.setAttribute('aria-selected', String(x === b))); fillFrom(projects[+b.dataset.i]); };
    $('#lcList').onkeydown = (e) => {
      const r = rows(), i = r.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); r[Math.min(r.length - 1, i + 1)]?.focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (i <= 0) ($('#lcQ') || r[0])?.focus(); else r[i - 1].focus(); }
    };
    const q = $('#lcQ'); if (q) {
      q.oninput = draw;
      q.onkeydown = (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); rows()[0]?.focus(); } else if (e.key === 'Enter') { e.preventDefault(); rows()[0]?.click(); } };
    }
  }
  async function search() {
    const out = $('#lcResults'); if (out) out.innerHTML = '<div class="sub" style="padding:10px 0" role="status">Looking…</div>';
    try { const r = await api('POST', '/api/local/find'); projects = r.projects; truncated = r.truncated; blocked = r.blocked || []; ran = true; roots = await api('GET', '/api/local/roots'); drawRoots(); }
    catch (e) { const el = $('#lcErr') || out; if (el) el.textContent = e.message; }
  }
  box.innerHTML = `<button class="btn" id="lcOpen" type="button" aria-expanded="false" aria-controls="lcPanel" hidden>Find projects on this computer</button>
    <div id="lcPanel" hidden></div>
    <div class="ghnote" id="lcNote" role="status" aria-live="polite" hidden></div>`;
  $('#lcOpen').onclick = async () => {
    const open = panel().hidden; openPanel(open); if (!open) return;
    try { roots = await api('GET', '/api/local/roots'); } catch (e) { panel().innerHTML = `<div class="err" role="alert">${esc(e.message)}</div>`; return; }
    drawRoots();
    if (roots.approved.length && !ran) search();
  };
}

const anyAI = (st) => ['claude', 'codex'].some((p) => st.providers[p]?.loggedIn) || connectedFree(st).length > 0;
const rerender = () => (location.hash.startsWith('#/settings') ? renderSettings() : renderHome());

// GitHub-style language colours, so the bar on each project card reads at a glance.
const LANG_COLOR = { JavaScript: '#f1e05a', TypeScript: '#3178c6', Python: '#3572A5', PHP: '#7a86b8', Astro: '#ff5a03', CSS: '#7b5fbf', SCSS: '#c6538c', HTML: '#e34c26',
  Vue: '#41b883', Svelte: '#ff3e00', Go: '#00ADD8', Rust: '#dea584', Java: '#b07219', Kotlin: '#A97BFF', Ruby: '#cc342d', 'C#': '#178600', 'C++': '#f34b7d', C: '#8b8b8b',
  Blade: '#f7523f', JSON: '#9a9a9a', Shell: '#89e051', SQL: '#e38c00', Dart: '#00B4AB', Swift: '#F05138', Markdown: '#6b7280', YAML: '#cb171e' };
const langColor = (l) => LANG_COLOR[l] || '#8a8780';
function ago(iso) {
  if (!iso) return '';
  const d = (Date.now() - new Date(iso)) / 1000;
  if (d < 90) return 'just now'; if (d < 3600) return `${Math.round(d / 60)} min ago`; if (d < 86400) return `${Math.round(d / 3600)} h ago`;
  const days = Math.round(d / 86400); return days === 1 ? 'yesterday' : days < 30 ? `${days} days ago` : new Date(iso).toLocaleDateString();
}
const shortSrc = (s) => s.replace(/^https:\/\/github\.com\//, 'github.com/').replace(/\.git$/, '');
const lessonTag = (id) => (/^C/.test(id) ? '$' + id.slice(1) : id);
function langBar(langs) {
  const tot = langs.reduce((a, l) => a + l.lines, 0); if (!tot) return '';
  return `<div class="lbar" aria-hidden="true">${langs.map((l) => `<i style="flex:${l.lines};background:${langColor(l.lang)}"></i>`).join('')}</div>
    <div class="llegend">${langs.slice(0, 3).map((l) => `<span><i style="background:${langColor(l.lang)}"></i>${esc(l.lang)} <span class="lp">${Math.round(100 * l.lines / tot)}%</span></span>`).join('')}</div>`;
}
const HEAD = 'Learn the app you already have';
let headTyped = false; // the headline types itself once per session
function renderHome() {
  const st = S.state;
  const n = st.projects.length;
  const helper = localStorage.getItem('uv:addHelper') || '';
  const recent = st.projects.filter((p) => p.analyzed && p.lastAt && p.next).sort((a, b) => b.lastAt.localeCompare(a.lastAt))[0];
  const rest = st.projects.filter((p) => p !== recent);
  const pc = (p) => (p.lessons ? Math.round(100 * p.done / p.lessons) : 0);
  view.innerHTML = `<div class="page"><div class="pg home2">
    <header class="hero">
      <div class="htext">
        <h1 class="typed" aria-label="${HEAD}"><span class="tdone" aria-hidden="true">${headTyped ? HEAD : ''}</span><span class="caret" aria-hidden="true"></span><span class="tghost" aria-hidden="true">${headTyped ? '' : HEAD}</span></h1>
        <p>Point Unvibe at your repo. It builds a course from your own code, in the order a developer would build it, and you rebuild it by hand.</p>
      </div>
      <ol class="how" aria-label="How it works">
        <li><b>Scan</b><span>Unvibe reads your repo. Free, no AI.</span></li>
        <li><b>Map</b><span>Your AI turns it into lessons, setup commands first.</span></li>
        <li><b>Rebuild</b><span>You type it back, line by line, with every part explained.</span></li>
      </ol>
    </header>
    ${anyAI(st) ? '' : `<div class="notice"><div><b>Connect an AI to get started.</b> Unvibe uses it to map your app and explain each part. Your Claude or ChatGPT subscription works, and so do free AIs.</div><a class="btn pri" href="#/settings">Set up an AI</a></div>`}
    ${recent ? `<a class="resume" href="#/p/${recent.id}/l/${recent.next.id}">
      <div class="rl">
        <div class="rk">Continue where you left off</div>
        <div class="rname">${esc(recent.name)}</div>
        <div class="rnext"><span class="lid">${esc(lessonTag(recent.next.id))}</span>${esc(recent.next.title)}</div>
        <div class="rmeta">Last worked ${esc(ago(recent.lastAt))}</div>
      </div>
      <div class="rr">
        <div class="ring" style="--p:${pc(recent)}"><span>${pc(recent)}<small>%</small></span></div>
        <div class="sub">${recent.done} of ${recent.lessons} lessons</div>
        <span class="btn pri">Continue</span>
      </div></a>` : ''}
    <section class="addcard" aria-labelledby="addH">
      <h2 id="addH">Add a project</h2>
      <div class="urlin"><input id="src" placeholder="github.com/you/your-app  or  a folder" spellcheck="false" autocomplete="off" aria-label="GitHub link or folder"><button class="btn" id="browseBtn" type="button">Browse…</button><button class="btn pri" id="scanBtn">Scan</button></div>
      <div class="sub addsub">Paste a public GitHub link or a folder on this computer. Scanning is free and uses no AI. No GitHub account or Git install needed.</div>
      <div class="err" id="scanErr"></div>
      <div class="helpers"><span class="sub">Don’t have the link handy?</span>
        <button class="hbtn ${helper === 'lc' ? 'on' : ''}" data-helper="lc" aria-expanded="${helper === 'lc'}" aria-controls="lcbox">Find it on this computer</button>
        <button class="hbtn ${helper === 'gh' ? 'on' : ''}" data-helper="gh" aria-expanded="${helper === 'gh'}" aria-controls="ghbox">Pick from your GitHub <span class="opt">optional</span></button></div>
      <div class="hpanel" id="lcbox" ${helper === 'lc' ? '' : 'hidden'}></div>
      <div class="hpanel" id="ghbox" ${helper === 'gh' ? '' : 'hidden'}></div>
    </section>
    <section aria-labelledby="projH">
      <div class="sechead"><h2 id="projH">Your projects</h2>${n ? `<span class="count">${n}</span>` : ''}</div>
      ${n ? `<div class="pgrid">${(recent ? [recent, ...rest] : rest).map((p) => `<a class="pcard2" href="#/p/${p.id}">
          <div class="ph"><span class="t">${esc(p.name)}</span>${p.analyzed ? `<span class="pct">${pc(p)}%</span>` : ''}</div>
          <div class="s" title="${esc(p.source)}">${esc(shortSrc(p.source))}</div>
          ${langBar(p.langs || [])}
          <div class="pnext">${p.analyzed ? (p.next ? `<span class="k2">Up next</span> ${esc(p.next.title)}` : '<span class="k2 ok">Finished</span> every lesson') : '<span class="k2">Not mapped yet.</span> Open it to build the lessons.'}</div>
          <div class="pfoot">${p.analyzed ? `<div class="bar"><i class="add" style="width:${pc(p)}%"></i></div><span class="nums">${p.done}/${p.lessons}</span>` : ''}<span class="when">${p.lastAt ? esc(ago(p.lastAt)) : 'added ' + esc(ago(p.scannedAt))}</span></div></a>`).join('')}</div>`
      : '<div class="emptyp">Nothing here yet. Paste a link or a folder above and press Scan.</div>'}
    </section>
  </div></div>`;
  // headline: types itself once per session (skipped when the system asks for reduced motion)
  if (!headTyped) {
    headTyped = true;
    const done = $('.tdone'), ghost = $('.tghost');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { done.textContent = HEAD; ghost.textContent = ''; }
    else { let k = 0; const tick = () => { if (!done.isConnected) return; k++; done.textContent = HEAD.slice(0, k); ghost.textContent = HEAD.slice(k); if (k < HEAD.length) setTimeout(tick, 28 + Math.random() * 45); }; setTimeout(tick, 350); }
  }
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
  bindLocal();
  bindGithub();
  const openLocal = () => { if ($('#lcPanel')?.hidden) $('#lcOpen')?.click(); };
  if (helper === 'lc') openLocal();
  $$('[data-helper]').forEach((b) => b.onclick = () => {
    const which = b.classList.contains('on') ? '' : b.dataset.helper;
    localStorage.setItem('uv:addHelper', which);
    $$('[data-helper]').forEach((x) => { const on = x.dataset.helper === which; x.classList.toggle('on', on); x.setAttribute('aria-expanded', String(on)); });
    $('#lcbox').hidden = which !== 'lc'; $('#ghbox').hidden = which !== 'gh';
    if (which === 'lc') openLocal();
  });
}

// ---------------- settings ----------------
function renderSettings() {
  const st = S.state, set = st.settings;
  view.innerHTML = `<div class="page"><div class="pg settings ${set.aiMode === 'one' ? 'mode-one' : 'mode-auto'}">
    <header class="hhead"><a class="link" href="#/">← Projects</a><h1>Settings</h1></header>
    <section class="sset" aria-labelledby="s1"><h2 id="s1">Your AI</h2>
      <p class="sdesc">Unvibe uses an AI you already have to map your app and explain it.${set.aiMode === 'one' ? ' Pick the one to use with the round button.' : ''}</p>
      <div class="field"><div class="flabel">Subscription you already pay for</div>
        <div class="prov">${provRow('claude', st.providers, set)}${provRow('codex', st.providers, set)}</div>
        <div class="inline" style="margin-top:8px"><span class="sub">Sign-in happens on Claude’s or OpenAI’s own page. Unvibe never sees your password.</span><button class="link" id="refreshAI">Refresh</button></div></div>
      <div class="field"><div class="flabel">Free AI</div>
        ${freeRows(st, set)}
        <div class="inline" style="margin-top:8px"><a class="btn${connectedFree(st).length || anyAI(st) ? '' : ' pri'}" href="#/connect">${connectedFree(st).length ? 'Connect another free AI' : 'Connect a free AI'}</a>
          <span class="sub">Gemini, Groq, NVIDIA, OpenRouter, or AI on your own computer (Ollama, LM Studio). Step-by-step help included.</span></div></div>
      ${teamPanel(st)}
    </section>
    <section class="sset" aria-labelledby="s2"><h2 id="s2">Explanations</h2>
      <div class="field"><div class="flabel">Where you’re starting</div>
        <div class="seg" id="level">${[['new', 'Never written code'], ['read', 'I can read some code'], ['write', 'I write code']].map(([v, t]) => `<button data-v="${v}" class="${set.level === v ? 'on' : ''}">${t}</button>`).join('')}</div>
        <div class="sub" style="margin-top:6px">Changes how much the explanations assume.</div></div>
      <div class="field"><div class="flabel">How much AI each part gets</div>
        <div class="seg" id="bmode">${[['auto', 'Match how complex it is'], ['fixed', 'Same for every part']].map(([v, t]) => `<button data-v="${v}" class="${(set.budgetMode || 'auto') === v ? 'on' : ''}">${t}</button>`).join('')}</div>
        <div class="sub" style="margin-top:6px">${(set.budgetMode || 'auto') === 'auto' ? 'Simple parts (config, short components) get a light model and little thinking. Complex parts (login, payments, lots of if/else or async code) get your strongest AI and more thinking. Saves your limits.' : 'Every part uses the same model and light thinking.'}</div></div>
    </section>
    <section class="sset" aria-labelledby="s3"><h2 id="s3">Limits</h2>
      <div class="field"><label class="flabel" for="cap">Safety stop for subscriptions</label>
        <div class="inline"><span class="muted">Don’t start AI work that would push my weekly limit past</span><input class="numin" id="cap" type="number" min="5" max="100" value="${set.weeklyCap}"><span class="muted">%</span></div></div>
    </section>
    ${updateSection(set)}
    <footer class="sfoot sub">Unvibe runs on this computer while you use it. <a class="link" href="https://unvibeapp.vercel.app/docs" target="_blank" rel="noopener">Help and docs</a> · <button class="link" id="quit">Stop Unvibe</button></footer>
  </div></div>`;
  bindTeam();
  bindUpdateSection();
  $('#refreshAI').onclick = async () => { await refreshState(true); renderSettings(); };
  $$('[data-login]').forEach((b) => b.onclick = async (e) => {
    e.preventDefault();
    const r = await api('POST', `/api/providers/${b.dataset.login}/login`);
    toast(r.ok ? 'A sign-in window opened. Finish there, then press Refresh.' : 'Could not open a terminal. Run: ' + (r.command || ''));
  });
  $$('[data-usage]').forEach((b) => b.onclick = async (e) => {
    e.preventDefault(); b.disabled = true; b.textContent = 'Checking…';
    try { await api('POST', `/api/providers/${b.dataset.usage}/usage`); await refreshState(true); renderSettings(); } catch (er) { toast(er.message); b.disabled = false; }
  });
  $$('input[name=prov]').forEach((r) => r.onchange = async () => { S.state.settings = await api('POST', '/api/settings', { provider: r.value }); await refreshState().catch(() => {}); window.dispatchEvent(new Event('unvibe-routes')); renderSettings(); });
  $('#level').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $$('#level button').forEach((x) => x.classList.toggle('on', x === b));
    S.state.settings = await api('POST', '/api/settings', { level: b.dataset.v });
  };
  $$('#bmode button').forEach((b) => b.onclick = async () => { S.state.settings = await api('POST', '/api/settings', { budgetMode: b.dataset.v }); renderSettings(); });
  $('#cap').onchange = async (e) => { const v = Math.max(5, Math.min(100, +e.target.value || 80)); S.state.settings = await api('POST', '/api/settings', { weeklyCap: v }); };
  $('#quit').onclick = async () => {
    const again = reopenHint();
    if (!confirm(`Stop Unvibe? Your progress is saved. ${again}`)) return;
    await api('POST', '/api/quit').catch(() => {});
    view.innerHTML = `<div class="empty"><h2 style="font-size:18px;margin:0 0 6px">Unvibe stopped.</h2><p class="muted">You can close this tab. ${esc(again)}</p></div>`;
  };
}

// How to start Unvibe again depends on how it was installed and on which computer.
function reopenHint() {
  const mac = /Macintosh|Mac OS X/.test(navigator.userAgent);
  if (S.update?.kind === 'installer') return mac ? 'Open it again from Spotlight (Cmd+Space, type Unvibe) or Launchpad.' : 'Open it again from the Unvibe icon on your desktop.';
  return 'Start it again the same way you started it (for example npm start).';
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
  if (e.none) return `<div class="est"><div class="big" style="font-size:18px">No AI available</div><p class="muted">Connect an AI first.</p><a class="btn pri" href="#/connect">Connect a free AI</a></div>`;
  if (e.free) {
    const m = S.state.providers.free?.[e.provider]?.model;
    const d = e.daily;
    return `<div class="est">
      <div class="k" style="margin-bottom:6px">Before anything is spent</div>
      <div class="big">Free <small>${esc(NAME[e.provider])} · ${esc(m || 'free model')} · ${e.requests || 1} request</small></div>
      ${d ? `<div class="meter"><i class="used" style="width:${d.usedPct}%"></i><i class="add" style="left:${d.usedPct}%;width:${Math.max(0.6, d.jobPct)}%"></i></div>
        <div class="mlab"><span>today ${pct(d.usedPct)} of ${d.limit.toLocaleString()} free requests</span><span>this ≈ <b>${pct(d.jobPct)}</b></span></div>` : ''}
      <p class="muted" style="font-size:12.8px;margin:8px 0 0">Uses your free ${esc(NAME[e.provider])} allowance; no subscription needed.
      ${e.trimmed ? ' <b style="color:var(--acc);font-weight:500">This repo is bigger than this AI can read at once, so it gets a shortened overview.</b> Gemini or NVIDIA can read much more.' : ''}</p>
      <div class="seg" id="scope" style="margin-top:12px"><button data-s="all" class="${scope === 'all' ? 'on' : ''}">Whole repo</button><button data-s="core" class="${scope === 'core' ? 'on' : ''}">Skip tests, docs, styles</button></div>
      <div class="sub" style="margin-top:8px">${routeLine(e.order)}</div>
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
    <div class="sub" style="margin-top:8px">${routeLine(e.order)}</div>
    <div class="inline" style="margin-top:14px"><button class="btn pri" id="go">Analyze with ${NAME[e.provider]}</button><a class="link" href="#/">Change AI</a></div>
    <div class="err" id="goErr" style="margin-top:8px"></div></div>`;
}

function renderOverview() {
  const p = S.project, inv = p.inventory;
  const prov = { loggedIn: (S.state.team?.routes?.analysis || []).length > 0 };
  let scope = 'all';
  view.innerHTML = `<div class="over">
    <div class="left">
      <div class="k">Scanned</div>
      <h2 style="margin:4px 0 0;font-size:19px">${esc(p.meta.name)}</h2>
      <div class="sub mono" style="margin-top:2px;word-break:break-all">${esc(p.meta.source)}</div>
      <div class="facts"><div><div class="v">${inv.totals.codeFiles}</div><div class="sub">code files</div></div><div><div class="v">${inv.totals.lines.toLocaleString()}</div><div class="sub">lines of code</div></div></div>
      ${inv.languages.length ? langBlock(inv) : ''}
      ${inv.committedEnv.length ? `<div class="flag" style="margin-top:18px"><div class="h"><i>security</i>Env file committed</div><div class="w">${inv.committedEnv.map(esc).join(', ')}</div><p>It may contain passwords or keys. Unvibe never sends it to the AI.</p></div>` : ''}
      <div class="note" style="margin-top:20px">Want to see it running first? <a class="link" href="#/p/${p.meta.id}/live">Run it live</a> or <a class="link" href="#/p/${p.meta.id}/app">see its screens, API and database</a>. Free, no AI.</div>
      <div style="margin-top:22px"><a class="link" href="#/">← All projects</a> <button class="link" id="del" style="margin-left:14px;color:var(--dim)">Remove</button></div>
    </div>
    <div class="right" id="ovRight"></div></div>`;
  $('#del').onclick = async () => { if (!confirm(p.meta.kind === 'git' ? 'Remove this project from Unvibe? Your repo on GitHub is not touched. The copy Unvibe downloaded is deleted too, unless you have run the app (then it is kept, because it holds your app’s data).' : 'Remove this project from Unvibe? Your folder is not touched.')) return; await api('DELETE', `/api/projects/${p.meta.id}`); S.state = null; location.hash = '#/'; };
  const right = $('#ovRight');
  if (!inv.totals.codeFiles) { right.innerHTML = `<div class="muted">No code found in this repo. Check the URL or folder.</div>`; return; }
  if (!prov?.loggedIn) { right.innerHTML = `<div class="est"><div class="big" style="font-size:18px">Connect an AI first</div><p class="muted">Sign in to Claude or ChatGPT, or connect a free AI. No subscription needed.</p><div class="inline"><a class="btn pri" href="#/connect">Connect a free AI</a><a class="btn" href="#/">Sign in to a subscription</a></div></div>`; return; }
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
  const focusList = p.focus || [];
  const fid = new URLSearchParams(location.hash.split('?')[1] || '').get('focus');
  const focus = focusList.find((f) => f.id === fid) || null;
  const inFocus = (id) => !focus || focus.lessonIds.includes(id);
  const row = (id, why) => {
    const l = an.lessons.find((x) => x.id === id); if (!l) return '';
    const d = p.progress[id]?.done, isNext = nx?.id === id;
    return `<a class="lesson ${d ? 'done' : ''} ${isNext ? 'next' : ''}" href="#/p/${p.meta.id}/l/${id}">
          <span class="num">${lnum(id)}</span>
          <div><div class="ti">${esc(l.title)}</div><div class="fi">${l.kind === 'commands' ? `${l.endLine} command${l.endLine === 1 ? '' : 's'} in the terminal` : `${esc(l.path)}${l.startLine > 1 || l.endLine < (fileLines[l.path] || 0) ? ` · lines ${l.startLine}–${l.endLine}` : ''}${l.command ? ' · starts with a command' : ''}${DOC_FILE.test(l.path) ? ' · just read it, no code' : ''}`}</div>${why ? `<div class="why">${esc(why)}</div>` : ''}</div>
          <div class="cs">${l.concepts.slice(0, 3).map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div>
          <div class="st">${p.ownWords?.[id] != null ? `<span class="ow" title="Best “in your own words” score">✎ ${p.ownWords[id]}/10</span> ` : ''}${d ? '✓ done' : isNext ? '<span class="btn pri sm">Start</span>' : p.explained[id] ? 'ready' : ''}</div></a>`;
  };
  const fdone = focus ? focus.lessonIds.filter((id) => p.progress[id]?.done).length : 0;
  const STYLE_NAME = { normal: 'Full', simple: 'Simpler', key: 'Key parts only', deep: 'In depth' };
  const lo = S.learnOnly ||= { preset: '', topic: '', style: 'normal' };
  view.innerHTML = `<div class="pathv">
    <div class="main">
      <div class="phead"><h2>Rebuild ${esc(p.meta.name)}</h2><span class="sub">${an.lessons.length} lessons · ${done} done</span><div class="bar"><i class="add" style="width:${100 * done / an.lessons.length}%"></i></div></div>
      <p class="summary">${esc(an.summary)}</p>
      <section class="learnonly" aria-labelledby="loH">
        <div class="loh"><h3 id="loH">Learn only one part</h3><span class="sub">Unvibe remodels the path around just that part of ${esc(p.meta.name)}. Your full path stays as it is.</span></div>
        <div class="lochips" role="group" aria-label="Part to learn">${[['front', 'Front end'], ['back', 'Back end'], ['api', 'API'], ['data', 'Database'], ['auth', 'Login'], ['changes', 'What changed']].map(([v, t]) => `<button class="hbtn ${lo.preset === v ? 'on' : ''}" data-lo="${v}" aria-pressed="${lo.preset === v}">${t}</button>`).join('')}
          <input id="loTopic" class="ghq" placeholder="or type a part: the map page, how payments work…" value="${esc(lo.topic)}" maxlength="300" aria-label="Or describe the part to learn"></div>
        <div class="lorow"><div class="seg" id="loStyle">${Object.entries(STYLE_NAME).map(([v, t]) => `<button data-v="${v}" class="${lo.style === v ? 'on' : ''}">${t}</button>`).join('')}</div>
          <button class="btn pri" id="loGo">Make my path</button><span class="sub" id="loCost"></span></div>
        <div class="err" id="loErr" role="alert"></div>
      </section>
      ${focusList.length ? `<div class="focusbar"><span class="sub">Show</span><a class="fchip ${focus ? '' : 'on'}" href="#/p/${p.meta.id}/path">All lessons <span>${an.lessons.length}</span></a>${focusList.map((f) => `<a class="fchip ${focus?.id === f.id ? 'on' : ''}" href="#/p/${p.meta.id}/path?focus=${f.id}">${esc(f.title)} <span>${f.lessonIds.length}</span></a>`).join('')}</div>` : ''}
      ${focus ? `<div class="focushead">
          <div class="fht"><h3>${esc(focus.title)}</h3><span class="sub">${focus.lessonIds.length} lessons · ${fdone} done${focus.style && focus.style !== 'normal' ? ` · ${STYLE_NAME[focus.style] || ''}` : ''}${focus.by ? ` · made by ${esc(NAME[focus.by.provider] || focus.by.provider)}` : ''}</span><button class="link" id="rmFocus">Remove</button></div>
          ${focus.intro ? `<p>${esc(focus.intro)}</p>` : ''}
          ${focus.changes?.length ? `<details class="fchanges" open><summary>What changed (${focus.changes.length} file${focus.changes.length === 1 ? '' : 's'})</summary>${focus.changes.map((c) => `<div><span class="mono">${esc(c.path)}</span><p>${esc(c.what)}</p></div>`).join('')}${focus.uncovered?.length ? `<div class="sub">Not in any lesson yet: ${focus.uncovered.map((x) => `<span class="mono">${esc(x)}</span>`).join(', ')}. Scan the project again to get lessons for them.</div>` : ''}</details>` : ''}
        </div>` : ''}
      ${focus && focus.chapters?.length
        ? focus.chapters.map((ch, ci) => `<div class="chap"><h3><span>${ci + 1}</span>${esc(ch.title)}</h3>${ch.lessons.map((x) => row(x.id, x.why)).join('')}</div>`).join('')
        : an.chapters.filter((ch) => ch.lessons.some(inFocus)).map((ch, ci) => `<div class="chap"><h3><span>${ci + 1}</span>${esc(ch.title)}</h3>${ch.lessons.filter(inFocus).map((id) => row(id)).join('')}</div>`).join('')}
    </div>
    <aside class="side">
      <h3>Your stack</h3>
      <dl class="stack">
        ${[['Frontend', st.frontend], ['Backend', st.backend], ['Database', st.database], ['Auth', st.auth]].filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}
        ${st.run?.length ? `<dt>Run it</dt><dd class="mono" style="font-size:11.5px">${st.run.map(esc).join('<br>')}</dd>` : ''}
      </dl>
      ${prepPanel(p, an)}
      <h3>Worth knowing</h3>
      <div class="sub" style="margin-bottom:6px">Things in your code to understand before you ship.</div>
      ${an.findings.length ? an.findings.map((f) => `<div class="flag"><div class="h"><i class="${esc(f.kind)}">${esc(f.kind)}</i>${esc(f.title)}</div><div class="w">${esc(f.path)}</div><p>${esc(f.detail)}</p></div>`).join('') : '<div class="flag"><p>Nothing flagged from the overview.</p></div>'}
      ${topC.length ? `<div class="gl" style="margin-top:18px"><div class="k" style="margin-bottom:4px">Concepts in your code</div>${topC.map(([c, n]) => `<div class="row"><span>${esc(c)}</span><span>${n} lesson${n > 1 ? 's' : ''}</span></div>`).join('')}</div>` : ''}
      <div class="sub" style="margin-top:18px">Analyzed with ${an.used?.free ? `${esc(NAME[an.provider])} (${esc(an.model)}, free)` : NAME[an.provider] || an.provider}${an.used?.actualWeekly != null ? ` · used ${an.used.actualWeekly}% of weekly` : ''}.</div>
      <div style="margin-top:8px"><button class="link" id="reanalyze">Analyze again</button></div>
    </aside></div>`;
  bindPrep(p);
  const rf = $('#rmFocus'); if (rf) rf.onclick = async () => { if (!confirm(`Remove “${focus.title}”? Your progress on its lessons is kept.`)) return; await api('POST', `/api/projects/${p.meta.id}/guide/focus/remove`, { fid: focus.id }); p.focus = focusList.filter((f) => f.id !== focus.id); location.hash = `#/p/${p.meta.id}/path`; };
  bindLearnOnly(p, lo);
  $('#reanalyze').onclick = async () => {
    if (!confirm('Analyze this repo again? Lessons you finished stay marked as done.')) return;
    S.project.analysis = null; S.project.estimates = await api('GET', `/api/projects/${p.meta.id}/estimates`); renderTop(); renderOverview();
  };
}


// "Learn only one part": pick a preset or type a part, pick how detailed, see the cost, then let the AI remodel the path.
function bindLearnOnly(p, lo) {
  const body = () => ({ preset: lo.preset || undefined, topic: lo.preset ? '' : lo.topic, style: lo.style });
  let t = 0;
  const cost = () => {
    clearTimeout(t);
    const el = $('#loCost'); if (!el) return;
    if (!lo.preset && lo.topic.trim().length < 3) { el.textContent = 'Pick a part or type one.'; return; }
    el.textContent = lo.preset === 'changes' ? 'Checking for changes…' : '';
    t = setTimeout(async () => {
      try {
        const e = await api('POST', `/api/projects/${p.meta.id}/remodel/estimate`, body());
        if (!$('#loCost')) return;
        if (e.nothing) { $('#loCost').textContent = e.nothing; return; }
        if (e.none) { $('#loCost').innerHTML = 'No AI connected. <a class="link" href="#/settings">Set one up</a>'; return; }
        const x = e.estimate || {};
        $('#loCost').textContent = `${NAME[e.provider] || e.name}${e.model ? ' ' + (MODEL[e.model] || e.model) : ''} · ${x.free ? (x.daily ? `≈ ${pct(x.daily.jobPct)} of today’s free requests` : 'free') : `≈ ${x.weekly}% of your weekly limit`}`;
      } catch (er) { if ($('#loCost')) $('#loCost').textContent = er.message; }
    }, lo.preset ? 0 : 450);
  };
  $$('[data-lo]').forEach((b) => b.onclick = () => {
    lo.preset = lo.preset === b.dataset.lo ? '' : b.dataset.lo; if (lo.preset) { lo.topic = ''; $('#loTopic').value = ''; }
    $$('[data-lo]').forEach((x) => { const on = x.dataset.lo === lo.preset; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
    cost();
  });
  $('#loTopic').oninput = (e) => { lo.topic = e.target.value; if (lo.topic) { lo.preset = ''; $$('[data-lo]').forEach((x) => { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); }); } cost(); };
  $('#loTopic').onkeydown = (e) => { if (e.key === 'Enter') $('#loGo').click(); };
  $$('#loStyle button').forEach((b) => b.onclick = () => { lo.style = b.dataset.v; $$('#loStyle button').forEach((x) => x.classList.toggle('on', x === b)); cost(); });
  $('#loGo').onclick = async () => {
    const go = $('#loGo'), err = $('#loErr'); err.textContent = '';
    if (!lo.preset && lo.topic.trim().length < 3) { err.textContent = 'Pick a part, or type what you want to learn.'; return; }
    go.disabled = true; go.textContent = lo.preset === 'changes' ? 'Comparing versions…' : 'Making your path…';
    try {
      const r = await api('POST', `/api/projects/${p.meta.id}/remodel`, body());
      if (r.nothing) { err.textContent = ''; toast(r.nothing); return; }
      let j; for (;;) { j = await api('GET', `/api/jobs/${r.job.id}`); if (j.status !== 'running') break; await new Promise((ok) => setTimeout(ok, 1200)); }
      if (j.status !== 'done') throw new Error(j.error || 'Couldn’t make the path.');
      if (j.result.irrelevant) { err.textContent = j.result.irrelevant; return; }
      p.focus = j.result.all; S.learnOnly = { preset: '', topic: '', style: lo.style };
      location.hash = `#/p/${p.meta.id}/path?focus=${j.result.focus.id}`;
    } catch (e) { err.textContent = e.message; }
    finally { if (go.isConnected) { go.disabled = false; go.textContent = 'Make my path'; } }
  };
  cost();
}

function prepPanel(p, an) {
  const left = an.lessons.filter((l) => !p.explained[l.id] && !p.progress[l.id]?.done).length;
  const lessonAIs = S.state.team?.routes?.lesson || [];
  if (!left) return `<div class="prep"><h3>Lessons ready</h3><div class="sub">Every lesson has its explanations.</div></div>`;
  const par = Math.min(4, lessonAIs.length);
  return `<div class="prep" id="prep"><h3>Get lessons ready</h3>
    <div class="sub" style="margin-bottom:8px">${left} lesson${left > 1 ? 's' : ''} still need explaining. ${par > 1 ? `Your ${par} AIs work on them at the same time (${lessonAIs.slice(0, par).map((x) => esc(NAME[x.id])).join(', ')}), so free limits add up.` : lessonAIs.length ? `${esc(NAME[lessonAIs[0].id])} explains them in the background.` : 'Connect an AI first.'}</div>
    <div class="inline">${[5, 15].filter((n) => n < left).map((n) => `<button class="btn sm" data-prep="${n}">Next ${n}</button>`).join('')}<button class="btn sm" data-prep="${left}">All ${left}</button></div>
    <div id="prepOut" style="margin-top:8px"></div></div>`;
}
function bindPrep(p) {
  $$('[data-prep]').forEach((b) => b.onclick = async () => {
    $$('[data-prep]').forEach((x) => { x.disabled = true; });
    try {
      const r = await api('POST', `/api/projects/${p.meta.id}/prepare`, { count: +b.dataset.prep });
      const out = $('#prepOut');
      const icon = { todo: '○', doing: '●', done: '✓', error: '✕' };
      const tick = async () => {
        const j = await api('GET', `/api/jobs/${r.job.id}`);
        const done = j.steps.filter((s) => s.state === 'done').length;
        out.innerHTML = `<div class="sub" style="margin-bottom:4px">${done}/${j.steps.length} ready${j.workers ? ` · working: ${j.workers.map((w) => esc(NAME[w])).join(', ')}` : ''}</div>
          <div class="jsteps small">${j.steps.map((s) => `<div class="jstep ${s.state}"><i>${icon[s.state]}</i><div>${esc(s.label)}${s.note ? `<span class="n">${esc(s.note)}</span>` : ''}</div></div>`).join('')}</div>
          ${j.summary ? `<div class="sub" style="margin-top:6px">${j.summary.byAI.map((x) => `${esc(x.name)} ${x.n}`).join(' · ')}${j.summary.ranOut.length ? ` · ran out: ${esc(j.summary.ranOut.join(', '))}` : ''}</div>` : ''}`;
        if (j.status === 'running') return setTimeout(tick, 1200);
        S.project = await api('GET', `/api/projects/${p.meta.id}`);
        $$('[data-prep]').forEach((x) => { x.disabled = false; });
        toast(j.status === 'done' ? `${done} lessons ready.` : (j.error || 'Could not prepare lessons.'));
        if (j.status === 'done') setTimeout(() => { if (location.hash.endsWith('/path')) renderPath(); }, 2500);
      };
      tick();
    } catch (e) { toast(e.message); $$('[data-prep]').forEach((x) => { x.disabled = false; }); }
  });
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
// Workbench panes the learner can drag to resize (lesson list, explanation, checkpoint area).
// Double-click a handle to hide that pane; double-click (or the small tab) again to bring it back. Remembered.
const PANE = { l: { min: 150, max: 460, def: 230, shut: 0 }, r: { min: 220, max: 720, def: 310, shut: 0 }, b: { min: 110, max: 0.75, def: 240, shut: 32 } };
function setupResize() {
  const wb = $('.wb'), mid = $('.wb-mid'); if (!wb || !mid) return;
  let st; try { st = JSON.parse(localStorage.getItem('uv:panes') || '{}'); } catch { st = {}; }
  const max = (k) => (PANE[k].max < 1 ? Math.round(window.innerHeight * PANE[k].max) : PANE[k].max);
  const apply = () => {
    for (const k of ['l', 'r', 'b']) {
      const v = st[k]?.shut ? PANE[k].shut : Math.max(PANE[k].min, Math.min(max(k), st[k]?.v ?? PANE[k].def));
      (k === 'b' ? wb : wb).style.setProperty({ l: '--wl', r: '--wr', b: '--bh' }[k], v + 'px');
      $(`.gut-${k}`)?.classList.toggle('closed', !!st[k]?.shut);
    }
    $('.wb-left')?.classList.toggle('shut', !!st.l?.shut);
    $('.wb-right')?.classList.toggle('shut', !!st.r?.shut);
    mid.classList.toggle('shutb', !!st.b?.shut);
    mid.classList.toggle('customb', st.b?.v != null || !!st.b?.shut);
  };
  const save = () => localStorage.setItem('uv:panes', JSON.stringify(st));
  const toggle = (k) => { st[k] = { ...(st[k] || {}), shut: !st[k]?.shut }; apply(); save(); };
  apply();
  // clicking Checkpoint / In your own words while the bottom is hidden brings it back
  $$('.btabs [data-bt]').forEach((b) => b.addEventListener('click', () => { if (st.b?.shut) toggle('b'); }));
  $$('.gut').forEach((g) => {
    const k = g.dataset.g;
    g.addEventListener('dblclick', () => toggle(k));
    g.querySelector('.tab')?.addEventListener('click', (e) => { e.stopPropagation(); toggle(k); });
    g.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.classList.contains('tab')) return;
      e.preventDefault(); try { g.setPointerCapture(e.pointerId); } catch {} g.classList.add('on'); wb.classList.add('dragging'); if (k === 'b') wb.classList.add('rows');
      const r = wb.getBoundingClientRect(), mr = mid.getBoundingClientRect();
      const startV = st[k]?.shut ? st[k]?.v ?? PANE[k].def : st[k]?.v ?? PANE[k].def; // size to come back to if it gets hidden
      const move = (ev) => {
        let v = k === 'l' ? ev.clientX - r.left : k === 'r' ? r.right - ev.clientX : mr.bottom - ev.clientY;
        const shut = v < PANE[k].min * 0.5; // pull it almost closed and it hides
        st[k] = { v: shut ? startV : Math.max(PANE[k].min, Math.min(max(k), Math.round(v))), shut };
        apply();
      };
      const up = () => { g.classList.remove('on'); wb.classList.remove('dragging', 'rows'); g.removeEventListener('pointermove', move); save(); };
      g.addEventListener('pointermove', move);
      g.addEventListener('pointerup', up, { once: true });
      g.addEventListener('pointercancel', up, { once: true });
    });
  });
}
async function renderWork(lid) {
  const p = S.project, an = p.analysis;
  const lesson = an.lessons.find((l) => l.id === lid) || an.lessons[0];
  (S.lastLesson ||= {})[p.meta.id] = lesson.id;
  renderTop('work');
  const L = await api('GET', `/api/projects/${p.meta.id}/lessons/${lesson.id}`);
  const ch = an.chapters[lesson.chapter];
  const idx = an.lessons.indexOf(lesson), next = an.lessons[idx + 1];
  const key = `uv:${p.meta.id}:${lesson.id}`;
  const readOnly = nothingToType(lesson, L.lines);
  view.innerHTML = `<div class="wb">
    <aside class="wb-left">
      <div class="k">Chapter ${lesson.chapter + 1}</div>
      <div style="padding:0 14px 10px;font-size:13.5px;font-weight:500">${esc(ch.title)}</div>
      ${ch.lessons.map((id) => { const l = an.lessons.find((x) => x.id === id); return `<a class="wl ${id === lesson.id ? 'on' : ''} ${p.progress[id]?.done ? 'done' : ''}" href="#/p/${p.meta.id}/l/${id}"><i>${p.progress[id]?.done ? '✓' : lnum(id)}</i><span>${esc(l.title)}</span><small>${esc(l.path.split('/').pop())}</small></a>`; }).join('')}
      <div style="padding:14px"><a class="link" href="#/p/${p.meta.id}/path">All lessons</a></div>
    </aside>
    <div class="wb-mid ${lesson.command || readOnly ? 'withcmd' : ''}">
      <div class="edhead">
        <div class="tab">${lesson.kind === 'commands' ? '<span class="mono">&gt;_</span> Terminal <small>type each command, the way a developer did</small>' : `${esc(lesson.path.split('/').pop())} <small>${esc(lesson.path)}${lesson.startLine > 1 || L.lines.length < L.totalLines ? ` · ${lesson.startLine}–${lesson.startLine + L.lines.length - 1}` : ''}</small>`}</div>
        <div class="modes" id="modes"><button data-m="copy" class="on" title="Your code is shown faintly; type over it">Copy</button><button data-m="gaps" title="Key lines hidden; write them from the spec">Fill gaps</button><button data-m="recall" title="Everything hidden; write it from the spec">Recall</button></div>
        ${lesson.kind !== 'commands' && !readOnly ? '<button class="icon" id="cmtToggle"></button>' : ''}
        <button class="icon" id="reset" title="Start this part again">Reset</button>
      </div>
      <div class="strips">
      ${lesson.command ? `<div class="cmdstrip" id="cmdstrip"><div class="k">First, in the terminal</div>
        <div class="cmdrow"><span class="mono pr">&gt;</span><input id="cmdin" class="mono" spellcheck="false" autocomplete="off" placeholder="${esc(lesson.command.cmd)}"><span class="cmdok" id="cmdok"></span></div>
        <div class="sub">${esc(lesson.command.what)} ${esc(lesson.command.why)}</div></div>` : ''}
      ${readOnly && !lesson.command ? `<div class="skipbar" id="skipbar"><div><b>Nothing technical to type here.</b> ${esc(readOnly)} Read it to get the idea, then move on.</div>
        <div class="inline"><button class="btn pri sm" id="markRead">${p.progress[lesson.id]?.done ? 'Read ✓' : 'Mark as read'}${next ? ', next lesson →' : ''}</button><button class="link" id="typeAnyway">Type it anyway</button></div></div>` : ''}
      <div class="gapbar" id="gapbar" hidden></div>
      </div>
      <div class="gut gut-l" data-g="l" title="Drag to resize the lesson list · double-click to hide it"><span class="tab">›</span></div>
      <div class="gut gut-r" data-g="r" title="Drag to resize the explanation · double-click to hide it"><span class="tab">‹</span></div>
      <div class="gut gut-b" data-g="b" title="Drag to resize the checkpoint area · double-click to shrink it"></div>
      <div class="editor ${lesson.kind === 'commands' ? 'term' : ''}" id="ed" aria-label="Code editor: type the code"></div>
      <div class="bottom"><div class="btabs"><button class="t on" data-bt="ck">Checkpoint</button><button class="t" data-bt="ow" id="owTab">In your own words${L.reflections?.length ? ` <span class="ow">✎ ${Math.max(...L.reflections.map((a) => a.score))}/10</span>` : ''}</button><span class="stat" id="stat"></span></div><div class="bpane" id="ck"></div><div class="bpane" id="owp" hidden></div></div>
    </div>
    <aside class="wb-right"><div class="ex" id="ex"></div></aside></div>`;

  setupResize();
  let detail = L.detail;
  if ($('#markRead')) $('#markRead').onclick = async () => {
    p.progress[lesson.id] = { done: true };
    await api('POST', `/api/projects/${p.meta.id}/progress`, { lessonId: lesson.id, done: true, mode: 'read', accuracy: 100 }).catch(() => {});
    if (next) location.hash = `#/p/${p.meta.id}/l/${next.id}`; else { toast('Marked as read. That was the last lesson.'); renderWork(lesson.id); }
  };
  if ($('#typeAnyway')) $('#typeAnyway').onclick = () => { $('#skipbar').remove(); $('.wb-mid').classList.remove('withcmd'); $('#ed').focus(); };
  const ow = { attempts: L.reflections || [], draft: '', busy: false, err: '' };
  const autoLines = (d) => d ? d.blocks.filter((b) => b.typeIt === false).flatMap((b) => Array.from({ length: b.endLine - b.startLine + 1 }, (_, k) => b.startLine + k)) : [];
  // ---- quiz: a bank of questions shown 3 at a time; New questions / Back / Reset; answers kept per question ----
  let bank = L.quiz || { questions: [], details: {}, canMore: false };
  const QK = `${key}:quiz`;
  const qsave = () => localStorage.setItem(QK, JSON.stringify(QZ));
  let QZ; try { QZ = JSON.parse(localStorage.getItem(QK) || 'null'); } catch { QZ = null; }
  if (!QZ || !Array.isArray(QZ.set)) QZ = { set: [], history: [], seen: [], answers: {} };
  const qById = (i) => bank.questions.find((q) => q.id === i);
  function ensureSet() {
    QZ.set = QZ.set.filter(qById);
    if (!QZ.set.length && bank.questions.length) { QZ.set = bank.questions.slice(0, 3).map((q) => q.id); QZ.seen = [...new Set([...QZ.seen, ...QZ.set])]; qsave(); }
  }
  ensureSet();
  let quizBusy = '';
  let saveT;
  const keyFor = (m) => (m === 'copy' ? key : `${key}:${m}`); // each mode keeps its own typing
  const savedGaps = (() => { try { return JSON.parse(localStorage.getItem(`${key}:gapset`) || 'null'); } catch { return null; } })();
  ED = new GhostEditor($('#ed'), {
    lines: L.lines, firstLine: lesson.startLine, typed: localStorage.getItem(key) || '',
    auto: autoLines(detail), gaps: savedGaps || detail?.gapLines || [],
    skipComments: localStorage.getItem('uv:skipComments') !== '0',
    onToast: toast,
    onGaps: (ed) => { localStorage.setItem(`${key}:gapset`, JSON.stringify([...ed.gaps])); localStorage.setItem(keyFor('gaps'), ed.typed); },
    onChange: (ed) => {
      const total = ed.target.length, ok = ed.correctCount();
      $('#stat').textContent = `${Math.round(100 * ok / total)}% typed · ${ed.accuracy()}% accuracy · ${ed.mode}`;
      const m = ed.mode; clearTimeout(saveT); saveT = setTimeout(() => localStorage.setItem(keyFor(m), ed.typed), 300);
      renderGapBar();
      renderCheck();
    },
    onLine: (n) => renderExplain(n),
    onComplete: () => { toast('Typed it all. Answer the checkpoint to finish the lesson.'); renderCheck(); },
  });

  function blockFor(n) { if (!detail) return null; let b = null; for (const x of detail.blocks) { if (x.startLine <= n) b = x; if (x.startLine <= n && x.endLine >= n) return x; } return b; }
  function factCard(n) {
    const f = L.facts?.[n]; if (!f) return '';
    const side = { 'front end': 'Front end', 'back end': 'Back end', 'front end and back end': 'Front end + back end', tooling: 'Developer tool', unknown: 'Not used directly in your code' }[f.side] || f.side;
    return `<div class="fact"><div class="fh"><span class="mono">${esc(f.name)}</span><span class="pside s-${esc(f.side.replace(/\W+/g, '-'))}">${esc(side)}${f.dev ? ' · dev only' : ''}</span></div>
      ${f.description ? `<p>${esc(f.description)}</p>` : ''}
      ${f.note ? `<p class="sub">${esc(f.note)}</p>` : ''}
      <div class="sub">${f.usedIn.length ? `Used in ${f.usedIn.map((u) => `<span class="mono">${esc(u)}</span>`).join(', ')}` : f.side === 'tooling' ? 'Used while building, not imported by your code.' : 'Not imported directly in your code (it may work behind the scenes).'}</div>
      ${f.addedBy ? `<div class="sub" style="margin-top:4px">Added with <span class="mono">${esc(f.addedBy)}</span>, so nobody typed this line by hand.</div>` : ''}</div>`;
  }
  // Command lessons: word by word, what the tool is, the files it creates, the packages it adds
  function cmdExtras(b) {
    if (lesson.kind !== 'commands') return '';
    const tick = (s) => esc(s).replace(/`([^`]+)`/g, '<span class="mono">$1</span>');
    const SIDE = { 'front end': 'Front end', 'back end': 'Back end', 'front end and back end': 'Front + back end', tooling: 'Developer tool', unknown: 'Not imported directly' };
    return `${b.tool ? `<section><div class="k">What ${esc(b.tool.name)} does for you</div><p>${tick(b.tool.what)}</p></section>` : ''}
      ${b.files?.length ? `<section><div class="k">${b.creates ? (b.files.length > 1 ? 'Files it creates' : 'File it creates') : (b.files.length > 1 ? 'Files it changes' : 'File it changes')}</div><div class="wbw">${b.files.map((f) => `<div><span class="mono">${esc(f.path)}</span><p>${tick(f.what)}</p></div>`).join('')}</div></section>` : ''}
      ${b.packages?.length ? `<section><div class="k">${b.packages.length > 1 ? 'The packages' : 'The package'}</div><div class="wbw">${b.packages.map((x) => `<div><span class="mono">${esc(x.name)}</span>${x.side ? ` <span class="pside s-${esc(x.side.replace(/\W+/g, '-'))}">${esc(SIDE[x.side] || x.side)}${x.dev ? ' · dev only' : ''}</span>` : ''}
          <p>${x.what ? esc(x.what) : '<span class="sub">No description from the package store.</span>'}${x.usedIn?.length ? `<br><span class="sub">Used in ${x.usedIn.map((u) => `<span class="mono">${esc(u)}</span>`).join(', ')}</span>` : ''}</p></div>`).join('')}</div></section>` : ''}`;
  }
  // "What is this function for": shown while the cursor is inside a function the explanation described.
  // The purpose and what it changes stay visible; inputs, result and callers fold away so the block explanation below stays in view.
  // Remembers whether "Inputs, result, used by" was opened, for as long as the same function stays selected.
  // Typing re-renders the panel on every keystroke, so without this the fold would snap shut each time.
  let fmoreKey = '', fmoreOpen = false;
  function functionCard(f, kind) {
    if (!f || kind === 'commands') return '';
    const key = `${f.name}:${f.startLine}-${f.endLine}`;
    if (key !== fmoreKey) { fmoreKey = key; fmoreOpen = false; }
    const none = (v) => (!v || /^(none|nothing|n\/a|-)\.?$/i.test(v.trim()) ? '' : v);
    const row = (k, v) => (v ? `<div class="fr"><span class="k">${k}</span><span>${esc(v)}</span></div>` : '');
    const ins = f.inputs?.length ? `<div class="fr"><span class="k">Takes</span><ul>${f.inputs.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>` : '';
    const by = f.calledBy?.length ? `<div class="fr"><span class="k">Used by</span><span>${f.calledBy.map((c) => `<span class="mono">${esc(c)}</span>`).join(', ')}</span></div>` : '';
    const more = ins + row('Gives back', f.returns) + by;
    return `<section class="fncard"><div class="fh"><span class="mono fname">${esc(f.name)}</span><span class="ex-lines">${lineLabel(f.startLine, f.endLine)}</span></div>
      <p class="fp"><span class="k">What it is for</span>${esc(f.purpose)}</p>${row('Changes outside itself', none(f.sideEffects))}
      ${more ? `<details class="fmore"${fmoreOpen ? ' open' : ''}><summary>Inputs, result, used by</summary>${more}</details>` : ''}</section>`;
  }
  function renderExplain(n) {
    const ex = $('#ex');
    const fc = factCard(n);
    if (!detail && fc) { ex.innerHTML = fc + `<div class="sub" style="margin:12px 0 6px">For every line of this file, explained:</div><button class="btn sm" id="explain">Explain this part</button><div class="err" id="exErr" style="margin-top:8px"></div>`; $('#explain').onclick = () => explain(false); return; }
    if (!detail) {
      const e = L.estimate || {};
      if (e.none) { ex.innerHTML = '<div class="explain-cta"><div class="big">No AI connected</div><p class="muted">Connect one to get explanations.</p><a class="btn pri" href="#/connect">Connect a free AI</a></div>'; return; }
      ex.innerHTML = `<div class="explain-cta"><div class="k">Explanations</div><div class="big">${e.free ? `Free <span class="sub" style="font-weight:400">· ${esc(NAME[e.provider])}${e.daily ? ` · ≈ ${pct(e.daily.jobPct)} of today` : ''}</span>` : `≈ ${e.weekly}% of your weekly ${NAME[e.provider]} limit`}</div>
        <p class="muted" style="margin:6px 0 12px;font-size:12.8px">${e.free ? esc(NAME[e.provider]) : NAME[e.provider]} reads this part and explains every block: what it does, why it's here, what breaks without it. It also unlocks Fill gaps, Recall and the checkpoint questions.</p>
        <div class="sub" style="margin:-4px 0 10px">${routeLine(L.order)}</div>
        ${budgetLine(L.budget, 'explain')}
        <button class="btn pri" id="explain">Explain this part</button><div class="err" id="exErr" style="margin-top:8px"></div></div>
        <p class="sub" style="margin-top:14px">You can start typing in Copy mode right away.</p>`;
      $('#explain').onclick = () => explain(false);
      return;
    }
    const b = blockFor(n);
    const fnc = functionAt(detail.functions, n);
    ED?.markRanges(b ? [b.startLine, b.endLine] : null, fnc ? [fnc.startLine, fnc.endLine] : null);
    if (!b) { ex.innerHTML = `<p class="ov">${esc(detail.overview)}</p>`; return; }
    const hid = ED && ED.hidden(n);
    const related = (b.related || []).map((r) => { const l = an.lessons.find((x) => x.path === r || x.path.endsWith('/' + r)); return l ? `<a href="#/p/${p.meta.id}/l/${l.id}">${esc(r)}</a>` : `<span>${esc(r)}</span>`; }).join('');
    ex.innerHTML = `${n === lesson.startLine || n === ED?.curLine() && ED.typed.length < 3 ? `<p class="ov">${esc(detail.overview)}</p>` : ''}
      ${functionCard(fnc, lesson.kind)}
      <div class="ex-lines">${lineLabel(b.startLine, b.endLine)}${b.typeIt === false ? ' · filled in for you' : ''}</div><h3>${esc(b.title)}</h3>
      ${ED && ED.mode !== 'copy' && b.typeIt !== false ? `<div class="spec"><div class="k">Write this</div>${esc(b.spec)}${hid ? `<div style="margin-top:6px"><button class="link" id="peek">Show me line ${n}</button></div>` : ''}</div>` : ''}
      <section><div class="k">What it does</div><p>${esc(b.what)}</p></section>
      ${cmdExtras(b)}
      <section><div class="k">Why it's here</div><p>${esc(b.why)}</p></section>
      <section><div class="k">${lesson.kind === 'commands' ? 'If you skip it' : 'If you delete it'}</div><p>${esc(b.ifRemoved)}</p></section>
      ${lesson.kind === 'commands' && b.parts?.length > 1 ? `<details class="wbwd"><summary>What each part of the command means</summary><div class="wbw">${b.parts.map((x) => `<div><span class="mono">${esc(x.text)}</span><p>${esc(x.what).replace(/`([^`]+)`/g, '<span class="mono">$1</span>')}</p></div>`).join('')}</div></details>` : ''}
      ${related ? `<section><div class="k">Connected to</div><div class="links">${related}</div></section>` : ''}${fc}`;
    const pk = $('#peek'); if (pk) pk.onclick = () => ED.reveal(n);
    const fm = ex.querySelector('details.fmore'); if (fm) fm.ontoggle = () => { fmoreOpen = fm.open; };
  }
  function renderCheck() {
    const ck = $('#ck'); if (!ck || !ED) return;
    const typedDone = ED.typed === ED.target;
    ensureSet();
    const quiz = QZ.set.map(qById).filter(Boolean);
    const allQuiz = quiz.every((q) => QZ.answers[q.id]?.right);
    const finished = typedDone && allQuiz && !!detail;
    if (finished && !p.progress[lesson.id]?.done) {
      p.progress[lesson.id] = { done: true };
      api('POST', `/api/projects/${p.meta.id}/progress`, { lessonId: lesson.id, done: true, mode: ED.mode, accuracy: ED.accuracy() }).catch(() => {});
    }
    const pctTyped = Math.round(100 * ED.correctCount() / ED.target.length);
    ck.innerHTML = `${finished || p.progress[lesson.id]?.done ? `<div class="banner">Lesson done.${next ? ` <a class="btn pri sm" href="#/p/${p.meta.id}/l/${next.id}">Next: ${esc(next.title)} →</a>` : ' That was the last one.'} <a class="link" href="#/p/${p.meta.id}/app?file=${encodeURIComponent(lesson.path)}">See where this fits in your app</a></div>` : ''}
      <div class="tasktyped ${typedDone ? 'done' : ''}" title="This fills up by itself as you type. You don’t need to click it.">
        <div>${typedDone ? '✓ You typed every line' : readOnly ? 'Optional here: type it for practice, or use “Mark as read” above' : `To finish this lesson, type every line${lesson.kind === 'commands' ? ' (every command)' : ''}${detail && quiz.length ? ' and answer the questions below' : ''}`}<span class="q"> · ${pctTyped}% typed</span></div>
        <div class="tbar"><i style="width:${pctTyped}%"></i></div></div>
      ${quiz.length ? quizBar() + quiz.map((q, i) => questionHtml(q, i)).join('')
        : readOnly ? '' : `<div class="q" style="font-size:12.8px">Checkpoint questions appear after you press “Explain this part”.</div>`}
      <div class="sub" style="margin-top:10px">Optional: <button class="link" id="toOw">explain it in your own words</button> and get a rating out of 10.</div>`;
    const to = $('#toOw'); if (to) to.onclick = () => showBottom('ow');
    renderOw();
    bindQuiz(quiz);
  }
  function quizBar() {
    const left = bank.questions.filter((q) => !QZ.seen.includes(q.id)).length;
    const canNew = left > 0 || bank.canMore;
    return `<div class="qbar"><span class="k">Questions</span><span class="sub">set ${QZ.history.length + 1} · ${QZ.seen.length} of ${bank.questions.length}${bank.canMore ? '+' : ''} seen</span>
      <button class="btn sm" id="qNew" ${canNew && !quizBusy ? '' : 'disabled'} title="${canNew ? 'Swap in different questions' : 'No more new questions for this part'}">${quizBusy === 'more' ? 'Writing new questions…' : '⟳ New questions'}</button>
      <button class="btn sm" id="qBack" ${QZ.history.length ? '' : 'disabled'} title="Go back to the previous questions">↶ Back</button>
      <button class="btn sm" id="qReset" title="Clear your answers and start this set again">Reset answers</button>
      ${!canNew ? '<span class="sub">No more new questions for this part.</span>' : ''}</div>`;
  }
  function questionHtml(q, i) {
    const a = QZ.answers[q.id] || { tried: [] };
    const tick = (s) => esc(s || '').replace(/`([^`]+)`/g, '<span class="mono">$1</span>');
    const lastWrong = !a.right && a.tried.length ? a.tried[a.tried.length - 1] : null;
    const linesLink = q.lines?.length ? `<button class="link" data-line="${q.lines[0]}">See line${q.lines.length > 1 ? 's' : ''} ${q.lines.slice(0, 4).join(', ')}${q.lines.length > 4 ? '…' : ''}</button>` : '';
    const det = bank.details[q.id];
    const why = (k) => q.whyWrong?.[k] || det?.whyWrong?.[k] || '';
    const hasWhy = q.options.some((_, k) => k !== q.answer && why(k));
    return `<div class="ck ${a.right ? 'done' : ''}"><span class="b qn" title="${a.right ? 'Answered' : 'Pick an answer below'}">${a.right ? '✓' : i + 1}</span><div class="qbody"><div class="qq">${tick(q.question)}</div>
      <div class="opts" data-q="${q.id}">${q.options.map((o, k) => `<button data-k="${k}" class="${a.right && k === q.answer ? 'right' : a.tried.includes(k) ? 'wrong' : ''}" ${a.right ? 'disabled' : ''}>${tick(o)}</button>`).join('')}</div>
      ${lastWrong != null ? `<div class="qfb bad"><b>Not that one.</b> ${why(lastWrong) ? tick(why(lastWrong)) + ' Try another answer.' : 'Try another answer.'}
        <div class="qact">${!why(lastWrong) && !det ? `<button class="link" data-deep="${q.id}">${quizBusy === q.id ? 'Explaining…' : 'Explain why'}</button>` : ''}<button class="link" data-show="${q.id}">Show me the answer</button></div></div>` : ''}
      ${a.right ? `<div class="qfb ok"><b>${a.tried.length ? 'Got it.' : 'Right.'}</b> ${tick(q.explain)}
        ${hasWhy ? `<div class="whyw"><div class="k">Why not the others</div>${q.options.map((o, k) => k === q.answer || !why(k) ? '' : `<div><span class="opt">${tick(o.length > 70 ? o.slice(0, 68) + '…' : o)}</span> ${tick(why(k))}</div>`).join('')}</div>` : ''}
        ${det ? `<div class="qdeep"><div class="k">In more detail</div><p>${tick(det.detail)}</p>${det.example ? `<p><span class="k2">Example from your code</span> ${tick(det.example)}</p>` : ''}${det.terms?.length ? `<div class="terms">${det.terms.map((t) => `<div><b>${tick(t.term)}</b> ${tick(t.meaning)}</div>`).join('')}</div>` : ''}<div class="sub" style="font-size:11px">by ${esc(NAME[det.provider] || det.provider || '')}${det.model ? ' · ' + esc(det.model) : ''}</div></div>` : ''}
        <div class="qact">${det ? '' : `<button class="link" data-deep="${q.id}">${quizBusy === q.id ? 'Explaining…' : 'Explain this in more detail'}</button>`}${linesLink}<button class="link" data-own="${q.id}">Explain it in your own words</button></div></div>` : ''}
      </div></div>`;
  }
  function bindQuiz(quiz) {
    const ck = $('#ck');
    $$('.opts', ck).forEach((o) => o.onclick = (e) => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      const q = qById(o.dataset.q), k = +b.dataset.k;
      const a = (QZ.answers[q.id] ||= { tried: [] });
      if (k === q.answer) a.right = true; else if (!a.tried.includes(k)) a.tried.push(k); else a.tried = [...a.tried.filter((x) => x !== k), k];
      qsave(); renderCheck();
    });
    $$('[data-show]', ck).forEach((b) => b.onclick = () => { const a = QZ.answers[b.dataset.show]; a.right = true; a.shown = true; qsave(); renderCheck(); });
    $$('[data-line]', ck).forEach((b) => b.onclick = () => { const n = +b.dataset.line; ED.inspect = n; ED.renderAll(); ED.rows[n - lesson.startLine]?.scrollIntoView({ block: 'center' }); renderExplain(n); });
    $$('[data-own]', ck).forEach((b) => b.onclick = () => { const q = qById(b.dataset.own); ow.retry = true; ow.draft = `${q.question.replace(/`/g, '')}\n`; showBottom('ow'); renderOw(); });
    $$('[data-deep]', ck).forEach((b) => b.onclick = async () => {
      const qid = b.dataset.deep; quizBusy = qid; renderCheck();
      try {
        const r = await api('POST', `/api/projects/${p.meta.id}/lessons/${lesson.id}/quiz/explain`, { qid });
        if (r.cached) { bank.details[qid] = r.cached; quizBusy = ''; return renderCheck(); }
        const j = await waitJob(r.job.id);
        if (j.status === 'done') bank.details[qid] = j.result; else toast(j.error || 'Couldn’t explain it.');
      } catch (e) { toast(e.message); }
      quizBusy = ''; renderCheck();
    });
    const nb = $('#qNew'); if (nb) nb.onclick = async () => {
      let fresh = bank.questions.filter((q) => !QZ.seen.includes(q.id));
      if (!fresh.length && bank.canMore) {
        quizBusy = 'more'; renderCheck();
        try {
          const r = await api('POST', `/api/projects/${p.meta.id}/lessons/${lesson.id}/quiz/more`, {});
          const j = await waitJob(r.job.id);
          if (j.status === 'done') { bank.questions.push(...j.result.questions); bank.canMore = j.result.questions.length > 0 && j.result.total < j.result.cap; if (!j.result.questions.length) toast('No more new questions for this part.'); }
          else toast(j.error || 'Couldn’t write new questions.');
        } catch (e) { toast(e.message); bank.canMore = !/most questions/.test(e.message) && bank.canMore; if (/most questions/.test(e.message)) bank.canMore = false; }
        quizBusy = '';
        fresh = bank.questions.filter((q) => !QZ.seen.includes(q.id));
      }
      if (!fresh.length) { toast('No more new questions for this part.'); return renderCheck(); }
      QZ.history.push(QZ.set);
      QZ.set = fresh.sort(() => Math.random() - 0.5).slice(0, 3).map((q) => q.id);
      QZ.seen = [...new Set([...QZ.seen, ...QZ.set])];
      qsave(); renderCheck();
    };
    const bb = $('#qBack'); if (bb) bb.onclick = () => { const prev = QZ.history.pop(); if (prev) { QZ.set = prev; qsave(); renderCheck(); } };
    const rb = $('#qReset'); if (rb) rb.onclick = () => { for (const i of QZ.set) delete QZ.answers[i]; qsave(); renderCheck(); };
  }
  async function waitJob(jid) { for (;;) { const j = await api('GET', `/api/jobs/${jid}`); if (j.status !== 'running') return j; await new Promise((r) => setTimeout(r, 1200)); } }
  function showBottom(which) {
    $$('.btabs [data-bt]').forEach((b) => b.classList.toggle('on', b.dataset.bt === which));
    $('#ck').hidden = which !== 'ck'; $('#owp').hidden = which !== 'ow';
    $('.wb-mid').classList.toggle('tall', which === 'ow');
    if (which === 'ow') setTimeout(() => $('#owIn')?.focus(), 20);
  }
  $$('.btabs [data-bt]').forEach((b) => b.onclick = () => showBottom(b.dataset.bt));
  function renderOw() {
    const el = $('#owp'); if (!el) return;
    el.innerHTML = ownWordsHtml(); bindOwnWords();
    const best = ow.attempts.length ? Math.max(...ow.attempts.map((a) => a.score)) : null;
    $('#owTab').innerHTML = `In your own words${best != null ? ` <span class="ow">✎ ${best}/10</span>` : ''}`;
  }
  // ---- "In your own words": optional, never blocks the lesson ----
  function ownWordsHtml() {
    const last = ow.attempts[ow.attempts.length - 1];
    const best = ow.attempts.length ? Math.max(...ow.attempts.map((a) => a.score)) : null;
    const band = (sc) => (sc >= 8 ? 'hi' : sc >= 5 ? 'mid' : 'lo');
    return `<div class="ownw">
      <div class="owh sub">Optional. ${ow.attempts.length ? `${ow.attempts.length} attempt${ow.attempts.length > 1 ? 's' : ''}, best ${best}/10.` : 'Explaining code in your own words is one of the best ways to understand and remember it.'}</div>
      ${last && !ow.retry ? `<div class="owres">
          <div class="owscore ${band(last.score)}">${last.score}<small>/10</small></div>
          <div><p class="owv">${esc(last.verdict)}</p>
            ${last.good.length ? `<div class="owl ok"><div class="k">You got</div>${last.good.map((g) => `<div>✓ ${esc(g)}</div>`).join('')}</div>` : ''}
            ${last.missing.length ? `<div class="owl miss"><div class="k">Missing</div>${last.missing.map((m) => `<div><b>${esc(m.point)}</b> <span class="sub">${esc(m.why)}</span></div>`).join('')}</div>` : ''}
            ${last.wrong.length ? `<div class="owl bad"><div class="k">Not quite</div>${last.wrong.map((w) => `<div>“${esc(w.said)}” → ${esc(w.actually)}</div>`).join('')}</div>` : ''}
            ${last.nextTry ? `<div class="sub" style="margin-top:6px">Tip: ${esc(last.nextTry)}</div>` : ''}
            <div class="sub" style="margin-top:4px;font-size:11.5px">Checked by ${esc(NAME[last.provider] || last.provider)}${last.model ? ' · ' + esc(MODEL[last.model] || last.model) : ''}${last.tier ? ` · ${last.tier} part, ${EFFORT[last.effort] || ''}` : ''}</div>
            <div class="inline" style="margin-top:8px"><button class="btn sm" id="owRetry">Try again</button>${next ? `<a class="link" href="#/p/${p.meta.id}/l/${next.id}">Next lesson →</a>` : ''}</div>
          </div></div>`
      : `<textarea class="tin owin" id="owIn" rows="3" placeholder="What does this part do, and why does your app need it? Write it like you’d explain it to a friend.">${esc(ow.draft)}</textarea>
        <div class="inline" style="margin-top:6px"><button class="btn sm" id="owGo" ${ow.busy ? 'disabled' : ''}>${ow.busy ? 'Checking…' : 'Check my understanding'}</button><span class="sub">The AI rates it out of 10 and tells you what’s missing. You can skip this and move on.</span></div>
        ${budgetLine(L.budget, 'reflect')}
        ${ow.err ? `<div class="err" style="margin-top:6px">${esc(ow.err)}</div>` : ''}`}
    </div>`;
  }
  function bindOwnWords() {
    const inp = $('#owIn'); if (inp) inp.oninput = () => { ow.draft = inp.value; };
    const rt = $('#owRetry'); if (rt) rt.onclick = () => { ow.retry = true; ow.draft = ow.attempts[ow.attempts.length - 1]?.text || ''; renderOw(); setTimeout(() => $('#owIn')?.focus(), 20); };
    const go = $('#owGo'); if (go) go.onclick = async () => {
      ow.draft = $('#owIn').value; ow.busy = true; ow.err = ''; renderOw();
      try {
        const r = await api('POST', `/api/projects/${p.meta.id}/lessons/${lesson.id}/reflect`, { text: ow.draft });
        const poll = async () => {
          const j = await api('GET', `/api/jobs/${r.job.id}`);
          if (j.status === 'running') return setTimeout(poll, 1200);
          ow.busy = false;
          if (j.status === 'done') { ow.attempts.push(j.result.attempt); ow.retry = false; ow.draft = ''; (p.ownWords ||= {})[lesson.id] = j.result.best; }
          else ow.err = j.error || 'Couldn’t check it.';
          renderOw();
        };
        poll();
      } catch (e) { ow.busy = false; ow.err = e.message; renderOw(); }
    };
  }
  // the command strip at the top of file lessons
  const cmdin = $('#cmdin');
  if (cmdin) {
    const norm = (x) => x.trim().replace(/\s+/g, ' ').replace(/\\/g, '/');
    const ckey = `uv:${p.meta.id}:${lesson.id}:cmd`;
    const check = () => { const ok = norm(cmdin.value) === norm(lesson.command.cmd); $('#cmdok').textContent = ok ? '✓' : ''; cmdin.classList.toggle('ok', ok); if (ok) localStorage.setItem(ckey, '1'); };
    if (localStorage.getItem(ckey)) { cmdin.value = lesson.command.cmd; check(); }
    cmdin.oninput = check;
    cmdin.onkeydown = (e) => { if (e.key === 'Enter') { check(); if (cmdin.classList.contains('ok')) $('#ed').focus(); else toast('Not quite: compare it with the grey text.'); } };
  }
  async function explain(force) {
    const btn = $('#explain'); if (btn) btn.disabled = true;
    try {
      const r = await api('POST', `/api/projects/${p.meta.id}/lessons/${lesson.id}/explain`, { force });
      pollJob(r.job.id, $('#ex'), async () => {
        const L2 = await api('GET', `/api/projects/${p.meta.id}/lessons/${lesson.id}`);
        detail = L2.detail; p.explained[lesson.id] = true; bank = L2.quiz || bank;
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
  $('#modes').onclick = (e) => { const b = e.target.closest('button'); if (!b || b.disabled) return; $$('#modes button').forEach((x) => x.classList.toggle('on', x === b)); localStorage.setItem(keyFor(ED.mode), ED.typed); ED.setMode(b.dataset.m, localStorage.getItem(keyFor(b.dataset.m)) || ''); renderGapBar(); };
  $('#reset').onclick = () => { localStorage.removeItem(keyFor(ED.mode)); ED.reset(); };
  // comments: read them (filled in for you) or type them
  const cbtn = $('#cmtToggle');
  if (cbtn) {
    const paint = () => { cbtn.textContent = ED.skipComments ? 'Comments: read' : 'Comments: type'; cbtn.title = ED.skipComments ? 'Comments are filled in for you; just read them. Click to type them too.' : 'You type the comments too. Click to have them filled in.'; };
    paint();
    cbtn.onclick = () => { ED.setSkipComments(!ED.skipComments); localStorage.setItem('uv:skipComments', ED.skipComments ? '1' : '0'); paint(); };
  }
  // Fill gaps bar: which gap, previous/next, a new random set, back to the previous set
  function renderGapBar() {
    const bar = $('#gapbar'); if (!bar) return;
    if (ED.mode !== 'gaps') { bar.hidden = true; $('.wb-mid').classList.toggle('withcmd', !!(lesson.command || (readOnly && $('#skipbar')))); return; }
    const g = ED.gapInfo();
    bar.hidden = false; $('.wb-mid').classList.add('withcmd');
    bar.innerHTML = g.count ? `<span><b>Gap ${g.cur + 1} of ${g.count}</b> <span class="sub">· ${g.filled} filled</span></span>
      <button class="btn sm" id="gPrev" ${g.cur <= 0 ? 'disabled' : ''} title="Go to the previous missing part">‹ Previous</button>
      <button class="btn sm" id="gNext" ${g.cur >= g.count - 1 ? 'disabled' : ''} title="Skip to the next missing part">Next ›</button>
      <span class="gsep"></span>
      <button class="btn sm" id="gRand" title="Hide different lines, picked at random">⟳ New random gaps</button>
      <button class="btn sm" id="gBack" ${g.canBack ? '' : 'disabled'} title="Go back to the gaps you had before, with what you typed">↶ Back</button>`
      : `<span class="sub">No missing lines here.</span><button class="btn sm" id="gRand">⟳ Random gaps</button>`;
    const on = (id, f) => { const el = $('#' + id); if (el) el.onclick = () => { f(); renderGapBar(); }; };
    on('gPrev', () => ED.jumpToGap(g.cur - 1));
    on('gNext', () => ED.jumpToGap(g.cur + 1));
    on('gRand', () => { if (!ED.randomGaps()) toast('This part is too short for random gaps.'); });
    on('gBack', () => ED.backGaps());
  }
  setModesEnabled();
  window.__unvibeEditor = ED;
  ED.after();
  setTimeout(() => $('#ed').focus(), 30);
}

// ---------------- connect a free AI ----------------
const GROUPS_FREE = [
  ['Free, no card needed', ['gemini', 'groq', 'nvidia', 'openrouter']],
  ['Runs on your own computer', ['ollama', 'lmstudio']],
  ['Other', ['nyo', 'huggingface', 'custom']],
];
function renderConnect(sel) {
  const st = S.state, f = st.providers.free || {};
  const cat = Object.fromEntries(S.catalog.map((p) => [p.id, p]));
  sel = sel && cat[sel] ? sel : (connectedFree(st)[0] || 'gemini');
  const dot = (id) => {
    const x = f[id] || {};
    if (x.connected) return '<i class="cd on" title="Connected"></i>';
    if (cat[id].kind === 'local' && x.running) return '<i class="cd run" title="Running, not connected"></i>';
    return '<i class="cd"></i>';
  };
  view.innerHTML = `<div class="conn">
    <aside class="clist">
      <div style="padding:0 16px 12px"><a class="link" href="#/settings">← Settings</a><h2 style="margin:10px 0 2px;font-size:17px">Connect a free AI</h2><div class="sub">Pick one. Each has step-by-step help.</div></div>
      ${GROUPS_FREE.map(([g, ids]) => `<div class="k" style="padding:12px 16px 4px">${g}</div>${ids.map((id) => `<a class="citem ${id === sel ? 'on' : ''}" href="#/connect/${id}">${dot(id)}<div><div class="cn">${esc(cat[id].name)}${st.settings.provider === id ? ' <span class="tag" style="color:var(--acc);border-color:var(--acc-line)">in use</span>' : ''}</div><div class="ct">${esc(cat[id].tagline)}</div></div></a>`).join('')}`).join('')}
    </aside>
    <section class="cdetail" id="cd"></section></div>`;
  renderConnectDetail(cat[sel]);
}

function renderConnectDetail(p) {
  const st = S.state, x = st.providers.free?.[p.id] || {};
  const inUse = st.settings.provider === p.id;
  const el = $('#cd');
  const facts = `<dl class="facts2">
    <dt>You need</dt><dd>${esc(p.needs)}</dd><dt>Free allowance</dt><dd>${esc(p.free)}</dd><dt>Your code</dt><dd>${esc(p.privacy)}</dd></dl>`;
  const connectedBox = () => `<div class="okbox">
      <div><b>● Connected</b> · model <select id="mdl" class="sel">${[...new Set([x.model, ...(x.models || [])])].filter(Boolean).map((m) => `<option ${m === x.model ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
      ${x.keyMasked ? `<span class="sub mono" style="margin-left:8px">key ${esc(x.keyMasked)}</span>` : ''}</div>
      ${x.usage?.daily ? `<div class="lims" style="max-width:360px"><span>Today</span><span class="bar"><i style="width:${Math.min(100, x.usage.daily.usedPct)}%"></i></span><span>${pct(x.usage.daily.usedPct)}</span></div>` : ''}
      <div class="inline" style="margin-top:10px">${inUse ? '<span class="btn" style="cursor:default">✓ Unvibe is using this AI</span>' : '<button class="btn pri" id="use">Use this AI</button>'}<a class="btn" href="#/settings">Done</a><button class="link" id="disc" style="color:var(--dim)">Disconnect</button></div>
    </div>`;
  const stepsList = (extraFirst) => `<ol class="steps2">${p.steps.map((t, i) => `<li><span>${esc(t)}</span>${i === 0 && extraFirst ? extraFirst : ''}</li>`).join('')}</ol>`;
  let body = '';
  if (p.kind === 'key') {
    body = stepsList(`<a class="btn sm" href="${esc(p.keyUrl)}" target="_blank" rel="noopener">${esc(p.keyUrlLabel)} ↗</a>`) +
      (x.connected ? connectedBox() : `<div class="keybox"><label class="k" for="key">Paste your key</label>
        <div class="urlin"><input id="key" type="password" autocomplete="off" spellcheck="false" placeholder="${esc(p.keyPrefix || '')}…"><button class="icon" id="show" title="Show or hide">show</button><button class="btn pri" id="go">Connect</button></div>
        <div class="sub" style="margin-top:6px">Saved only on this computer, in Unvibe’s data folder. It is sent only to ${esc(p.name)}.</div>
        <div id="cmsg" style="margin-top:8px"></div></div>`);
  } else if (p.kind === 'custom') {
    body = (x.connected ? connectedBox() : `<div class="keybox">
        <label class="k">Server address</label><input class="tin" id="base" placeholder="http://localhost:8080/v1" value="${esc(x.baseUrl || '')}">
        <label class="k" style="margin-top:10px">API key (if it needs one)</label><input class="tin" id="key" type="password" autocomplete="off">
        <label class="k" style="margin-top:10px">Model name</label><input class="tin" id="mname" placeholder="e.g. qwen2.5-coder-7b-instruct">
        <div style="margin-top:12px"><button class="btn pri" id="go">Connect</button></div><div id="cmsg" style="margin-top:8px"></div></div>`);
  } else if (p.kind === 'local') {
    const running = x.running;
    const installed = x.models || [];
    body = stepsList(`<a class="btn sm" href="${esc(p.downloadUrl)}" target="_blank" rel="noopener">${esc(p.keyUrlLabel)} ↗</a>`) +
      `<div class="keybox"><div class="inline"><span>${running ? `<b class="okc">● ${esc(p.name)} is running</b> · ${installed.length} model${installed.length === 1 ? '' : 's'} installed` : `<b class="err">○ ${esc(p.name)} isn’t running</b> <span class="sub">Install it and open it, then:</span>`}</span><button class="btn sm" id="recheck">Check again</button></div>
      ${running && p.recommended ? `<div style="margin-top:12px"><div class="k" style="margin-bottom:6px">Recommended models</div>${p.recommended.map((m) => `<div class="mrow"><div><span class="mono">${esc(m.id)}</span> <span class="sub">${esc(m.size)} · ${esc(m.note)}</span></div>${installed.includes(m.id) ? '<span class="okc">installed</span>' : `<button class="btn sm" data-pull="${esc(m.id)}">Download model</button>`}</div>`).join('')}<div id="pullMsg" class="sub" style="margin-top:6px"></div></div>` : ''}
      ${running && installed.length ? (x.connected ? connectedBox() : `<div style="margin-top:14px" class="inline"><label class="k" for="mdl2">Model</label><select id="mdl2" class="sel">${installed.map((m) => `<option ${p.recommended?.some((r) => r.id === m) ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select><button class="btn pri" id="go">Connect</button></div><div id="cmsg" style="margin-top:8px"></div>`) : ''}
      ${x.problem ? `<div class="err" style="margin-top:8px">${esc(x.problem)}</div>` : ''}</div>`;
  }
  el.innerHTML = `<div class="cwrap"><h2>${esc(p.name)}</h2><p class="muted" style="margin:2px 0 14px">${esc(p.tagline)}</p>${facts}${body}</div>`;

  const msg = (t, bad) => { const m = $('#cmsg'); if (m) m.innerHTML = `<span class="${bad ? 'err' : 'okc'}">${esc(t)}</span>`; };
  const after = async (text) => { toast(text); await refreshState(true); renderConnect(p.id); };
  const doConnect = async () => {
    const b = $('#go'); if (!b) return;
    const payload = p.kind === 'local' ? { model: $('#mdl2')?.value } : p.kind === 'custom' ? { baseUrl: $('#base').value, key: $('#key').value, model: $('#mname').value } : { key: $('#key').value };
    b.disabled = true; b.textContent = 'Checking…'; msg('Testing with a tiny request…');
    try { const r = await api('POST', `/api/free/${p.id}/connect`, payload); await after(`Connected to ${p.name} (${r.model}). Unvibe will use it.`); }
    catch (e) { msg(e.message, true); b.disabled = false; b.textContent = 'Connect'; }
  };
  const go = $('#go'); if (go) go.onclick = doConnect;
  const key = $('#key');
  if (key && p.kind === 'key') {
    key.focus();
    key.addEventListener('paste', () => setTimeout(() => { if (key.value.trim().length > 15) doConnect(); }, 50)); // paste = connect
    key.onkeydown = (e) => { if (e.key === 'Enter') doConnect(); };
    $('#show').onclick = () => { key.type = key.type === 'password' ? 'text' : 'password'; $('#show').textContent = key.type === 'password' ? 'show' : 'hide'; };
  }
  const use = $('#use'); if (use) use.onclick = async () => { S.state.settings = await api('POST', '/api/settings', { provider: p.id }); await after(`Unvibe will use ${p.name}.`); };
  const disc = $('#disc'); if (disc) disc.onclick = async () => { if (!confirm(`Disconnect ${p.name}? The saved key is deleted from this computer.`)) return; await api('POST', `/api/free/${p.id}/disconnect`); await after(`${p.name} disconnected.`); };
  const mdl = $('#mdl'); if (mdl) mdl.onchange = async () => { await api('POST', `/api/free/${p.id}/model`, { model: mdl.value }); await after(`Model changed to ${mdl.value}.`); };
  const re = $('#recheck'); if (re) re.onclick = async () => { re.disabled = true; re.textContent = 'Checking…'; await refreshState(true); renderConnect(p.id); };
  $$('[data-pull]').forEach((b) => b.onclick = async () => {
    $$('[data-pull]').forEach((x) => { x.disabled = true; });
    const r = await api('POST', '/api/free/ollama/pull', { model: b.dataset.pull });
    const tick = async () => {
      const j = await api('GET', `/api/jobs/${r.job.id}`);
      $('#pullMsg').textContent = `${b.dataset.pull}: ${j.steps[0].note || ''}`;
      if (j.status === 'running') return setTimeout(tick, 1000);
      if (j.status === 'error') { $('#pullMsg').innerHTML = `<span class="err">${esc(j.error)}</span>`; $$('[data-pull]').forEach((x) => { x.disabled = false; }); return; }
      await after(`${b.dataset.pull} downloaded. Now press Connect.`);
    };
    tick();
  });
}

route();
