// The guide: a 3D helper bot on every project page. It answers questions about this one project only.
// syncGuide(ctx) is called by the router on project pages; hideGuide() everywhere else.
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NAMES = { claude: 'Claude', codex: 'ChatGPT' };

let G = null; // { pid, name, api, toast, lessonId, open, busy, hist, bots: { small, big } }

// tiny, safe markdown: paragraphs, lists, **bold**, `code`
function md(text) {
  const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  const out = []; let list = null;
  for (const raw of String(text).split('\n')) {
    const line = raw.trimEnd();
    const li = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (li) { if (!list) { list = []; out.push(list); } list.push(li[1]); continue; }
    list = null;
    if (line.trim()) out.push(line);
    else out.push('');
  }
  let html = '', para = [];
  const flush = () => { if (para.length) { html += `<p>${para.map(inline).join('<br>')}</p>`; para = []; } };
  for (const b of out) {
    if (Array.isArray(b)) { flush(); html += `<ul>${b.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`; }
    else if (b === '') flush(); else para.push(b);
  }
  flush(); return html;
}

async function bot3d(canvas, fallback, opts = {}) {
  try {
    const { mountGuide } = await import('/vendor/guide3d.js');
    return await mountGuide(canvas, { url: '/guide.glb', ...opts });
  } catch {
    canvas.replaceWith(Object.assign(document.createElement('img'), { src: '/guide-avatar.png', alt: '', className: fallback }));
    return { face() {}, wave() {}, think() {}, dispose() {} };
  }
}

function shell() {
  let root = $('#guideRoot');
  if (root) return root;
  root = document.createElement('div'); root.id = 'guideRoot';
  root.innerHTML = `
    <button class="gfab" id="gFab" aria-label="Open the guide" title="Ask the guide about this project"><canvas id="gFabCanvas"></canvas><span class="gbubble" id="gBubble" hidden></span></button>
    <aside class="gpanel" id="gPanel" hidden aria-label="Guide">
      <header class="ghead">
        <canvas id="gBigCanvas" class="gbig"></canvas>
        <div class="gtitle"><div class="gname">Guide</div><div class="sub" id="gScope"></div></div>
        <div class="gtools"><button class="link" id="gClear">New chat</button><button class="gx" id="gClose" aria-label="Close the guide">✕</button></div>
      </header>
      <div class="gfocus" id="gFocus"></div>
      <div class="gmsgs" id="gMsgs" aria-live="polite"></div>
      <div class="gquick" id="gQuick"></div>
      <form class="gform" id="gForm">
        <textarea id="gQ" rows="2" maxlength="1200" placeholder="Ask about this project…" aria-label="Your question"></textarea>
        <button class="btn pri" id="gSend" type="submit">Ask</button>
      </form>
      <div class="gcost sub" id="gCost"></div>
    </aside>`;
  document.body.appendChild(root);
  return root;
}

function quickList() {
  const q = [
    ['Where is the front end?', 'Where is the front end of this project, and which files should I start with?'],
    ['How is the API set up?', 'How is the API set up in this project? Walk me through a request from the screen to the server and back.'],
    ['Only the back end', 'Teach me only the back end of this project. Make me a short focus path.'],
    ['What changed?', null, 'changes'],
  ];
  if (G.lessonId) q.unshift(['This lesson, simpler', `Explain lesson ${G.lessonId} more simply.`, 'simpler']);
  return q;
}

function renderFocus() {
  const f = G.hist?.focus || [];
  $('#gFocus').innerHTML = f.length ? `<div class="k">Your focus paths</div>${f.slice(0, 4).map((x) => `<a class="fchip" href="#/p/${G.pid}/path?focus=${x.id}">${esc(x.title)} <span>${x.lessonIds.length}</span></a>`).join('')}` : '';
}

function renderMsgs() {
  const box = $('#gMsgs'), list = G.hist?.messages || [];
  if (!list.length && !G.busy) {
    box.innerHTML = `<div class="gempty"><b>Hi! I’m your guide for ${esc(G.name)}.</b><p>Ask me where things are, why the code is written a certain way, or to make you a short path through just the part you care about. I only know this project.</p></div>`;
  } else {
    box.innerHTML = list.map((m) => m.role === 'you' ? `<div class="gm you">${esc(m.text)}</div>` : `<div class="gm bot ${m.offTopic ? 'off' : ''}">
        <div class="gtext">${md(m.text)}</div>
        ${m.files?.length ? `<div class="gfiles">${m.files.map((f) => `<a class="gfile" ${f.lesson ? `href="#/p/${G.pid}/l/${f.lesson}"` : ''} title="${esc(f.why)}"><span class="mono">${esc(f.path)}${f.lines ? ':' + esc(f.lines) : ''}</span>${f.lesson ? `<span class="gl">${esc(f.lesson)}</span>` : ''}</a>`).join('')}</div>` : ''}
        ${m.focus ? `<a class="gfocusmade" href="#/p/${G.pid}/path?focus=${m.focus.id}"><b>Focus path ready:</b> ${esc(m.focus.title)} · ${m.focus.lessonIds.length} lessons <span>Open</span></a>` : ''}
        ${m.followUps?.length ? `<div class="gfu">${m.followUps.map((x) => `<button class="gchip" data-ask="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : ''}
        ${m.by ? `<div class="gby">${esc(NAMES[m.by.provider] || m.by.provider)}${m.by.model ? ' · ' + esc(m.by.model) : ''}</div>` : ''}
      </div>`).join('') + (G.busy ? `<div class="gm bot thinking"><span></span><span></span><span></span> ${esc(G.busy)}</div>` : '');
  }
  box.scrollTop = box.scrollHeight;
  $('#gQuick').innerHTML = quickList().map(([label, q, kind]) => `<button class="gchip" data-q="${esc(q || '')}" data-kind="${kind || ''}">${esc(label)}</button>`).join('');
}

let costTimer = 0;
function updateCost() {
  clearTimeout(costTimer);
  costTimer = setTimeout(async () => {
    const q = $('#gQ').value.trim();
    try {
      const e = await G.api('POST', `/api/projects/${G.pid}/guide/estimate`, { question: q || 'Where is the front end?', lessonId: G.lessonId });
      if (e.none) { $('#gCost').innerHTML = 'No AI connected. <a class="link" href="#/settings">Set one up</a>'; return; }
      const est = e.estimate || {};
      const cost = est.free ? (est.daily ? `≈ ${est.daily.jobPct}% of today’s free requests` : 'free') : est.weekly != null ? `≈ ${est.weekly}% of your weekly ${esc(e.name)} limit` : '';
      $('#gCost').innerHTML = `${esc(e.name)}${e.model ? ' ' + esc(e.model) : ''} · ${cost} per question`;
    } catch { $('#gCost').textContent = ''; }
  }, 350);
}

async function send(question, { kind, simpler } = {}) {
  if (G.busy) return;
  const q = (question || '').trim();
  if (!q && kind !== 'changes') return;
  G.busy = kind === 'changes' ? 'Comparing versions…' : 'Thinking…';
  G.hist.messages = [...(G.hist.messages || []), { role: 'you', text: kind === 'changes' ? 'What changed since I scanned this project?' : q }];
  $('#gQ').value = ''; renderMsgs();
  G.bots.big?.think(true); G.bots.small?.think(true);
  let ok = false;
  try {
    const r = await G.api('POST', `/api/projects/${G.pid}/guide/ask`, { question: q, kind, simpler, lessonId: G.lessonId });
    if (r.job) {
      for (;;) { const j = await G.api('GET', `/api/jobs/${r.job.id}`); if (j.status !== 'running') { if (j.status !== 'done') throw new Error(j.error || 'The guide couldn’t answer.'); break; } await new Promise((res) => setTimeout(res, 1100)); }
    }
    ok = true;
  } catch (e) { G.toast(e.message); }
  G.busy = '';
  G.hist = await G.api('GET', `/api/projects/${G.pid}/guide`).catch(() => G.hist);
  renderFocus(); renderMsgs();
  window.dispatchEvent(new CustomEvent('unvibe-focus', { detail: { pid: G.pid, focus: G.hist.focus || [] } }));
  const last = G.hist.messages[G.hist.messages.length - 1];
  for (const b of [G.bots.big, G.bots.small]) { b?.think(false); b?.face(!ok ? 'surprised' : last?.offTopic ? 'wink' : 'happy'); }
  setTimeout(() => { G.bots.big?.face('code'); G.bots.small?.face('code'); }, 2600);
}

function setOpen(open) {
  G.open = open; localStorage.setItem('uv:guideOpen', open ? '1' : '');
  $('#gPanel').hidden = !open; $('#gFab').hidden = open;
  document.body.classList.toggle('guide-open', open);
  if (open) {
    if (!G.bots.big) bot3d($('#gBigCanvas'), 'gbig', { close: true }).then((b) => { G.bots.big = b; b.wave(); });
    else G.bots.big.wave();
    renderMsgs(); updateCost(); setTimeout(() => $('#gQ').focus(), 50);
  }
}

export async function syncGuide({ api, toast, project, lessonId }) {
  const root = shell(); root.hidden = false;
  const pid = project.meta.id;
  const fresh = !G || G.pid !== pid;
  G = { ...(G || { bots: {} }), api, toast, lessonId: lessonId || null, pid, name: project.meta.name };
  $('#gScope').textContent = `Only knows ${project.meta.name}`;
  if (!G.bots.small) bot3d($('#gFabCanvas'), 'gfabimg').then((b) => { G.bots.small = b; });
  if (fresh) {
    G.busy = '';
    G.hist = await api('GET', `/api/projects/${pid}/guide`).catch(() => ({ messages: [], focus: [] }));
    const seen = localStorage.getItem('uv:guideHi');
    const bub = $('#gBubble');
    if (!seen) { bub.textContent = `Hi! Ask me anything about ${project.meta.name}.`; bub.hidden = false; setTimeout(() => { bub.hidden = true; }, 7000); localStorage.setItem('uv:guideHi', '1'); }
  }
  renderFocus();
  if (!root.dataset.bound) {
    root.dataset.bound = '1';
    $('#gFab').onclick = () => setOpen(true);
    $('#gClose').onclick = () => setOpen(false);
    $('#gClear').onclick = async () => { G.hist = await G.api('POST', `/api/projects/${G.pid}/guide/clear`); renderMsgs(); };
    $('#gForm').onsubmit = (e) => { e.preventDefault(); send($('#gQ').value); };
    $('#gQ').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send($('#gQ').value); } };
    $('#gQ').oninput = updateCost;
    $('#gPanel').onclick = (e) => {
      const c = e.target.closest('[data-ask],[data-q]'); if (!c) return;
      if (c.dataset.ask) return send(c.dataset.ask);
      const kind = c.dataset.kind;
      send(c.dataset.q, { kind: kind === 'changes' ? 'changes' : undefined, simpler: kind === 'simpler' });
    };
  }
  setOpen(localStorage.getItem('uv:guideOpen') === '1' ? true : (G.open && !fresh));
}

export function hideGuide() {
  const root = $('#guideRoot'); if (!root) return;
  root.hidden = true; document.body.classList.remove('guide-open');
}
