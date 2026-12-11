// A small Markdown renderer for the docs pages. No dependencies, no browser globals, so `node --test` can import it.
// Everything is HTML-escaped first; only the syntax below turns into tags. Supported:
//   # headings (## and ### get ids for "On this page"), paragraphs, - and 1. lists, > quotes,
//   > [!NOTE] / [!TIP] / [!WARNING] callouts, ``` code blocks, `code`, **bold**, *italic*, [links](url),
//   | tables |, --- rules, and <!-- live:name --> placeholders the page fills in (e.g. the live changelog).

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function slug(text) {
  return text.toLowerCase().replace(/<[^>]+>/g, '').replace(/&[a-z]+;/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section';
}

// Links: only http(s), mailto, in-site paths, ?p= page links and #anchors. Anything else (javascript:…) becomes plain text.
const safeHref = (u) => (/^(https?:\/\/|mailto:|\/(?!\/)|\?p=|#)/i.test(u) ? u : null);

function inline(raw) {
  // Pull code spans out first so nothing inside them is formatted.
  const codes = [];
  let s = raw.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  s = esc(s);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, url) => {
    const href = safeHref(url.replace(/&amp;/g, '&'));
    if (!href) return text;
    const ext = /^https?:/i.test(href);
    return `<a href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${text}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\w)/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[+i])}</code>`);
}

const CALLOUTS = { NOTE: 'Note', TIP: 'Tip', WARNING: 'Watch out' };

export function render(md) {
  const lines = String(md).replace(/\r\n?/g, '\n').split('\n');
  const out = [], headings = [], used = new Set();
  let title = '', i = 0;
  const uniq = (id) => { let s = id, n = 2; while (used.has(s)) s = `${id}-${n++}`; used.add(s); return s; };

  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {                                   // code block
      const lang = line.slice(3).trim().replace(/[^\w-]/g, '');
      const buf = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]); i++) buf.push(lines[i]);
      i++;
      out.push(`<pre${lang ? ` data-lang="${lang}"` : ''}><code>${esc(buf.join('\n'))}</code></pre>`);
      continue;
    }
    const live = /^<!--\s*live:([\w-]+)\s*-->$/.exec(line.trim());
    if (live) { out.push(`<div class="live" data-live="${live[1]}"></div>`); i++; continue; }
    const h = /^(#{1,3})\s+(.+?)\s*#*$/.exec(line);
    if (h) {
      const level = h[1].length, html = inline(h[2]);
      if (level === 1) { if (!title) title = h[2].replace(/[`*]/g, ''); out.push(`<h1>${html}</h1>`); }
      else { const id = uniq(slug(h[2])); headings.push({ level, id, text: h[2].replace(/[`*]/g, '') }); out.push(`<h${level} id="${id}">${html}</h${level}>`); }
      i++; continue;
    }
    if (/^---+\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
    if (/^>\s?/.test(line)) {                                  // quote or callout
      const buf = [];
      for (; i < lines.length && /^>\s?/.test(lines[i]); i++) buf.push(lines[i].replace(/^>\s?/, ''));
      const c = /^\[!(NOTE|TIP|WARNING)\]\s*$/.exec(buf[0] || '');
      if (c) out.push(`<aside class="callout ${c[1].toLowerCase()}"><p class="callout-title">${CALLOUTS[c[1]]}</p>${render(buf.slice(1).join('\n')).html}</aside>`);
      else out.push(`<blockquote>${render(buf.join('\n')).html}</blockquote>`);
      continue;
    }
    if (/^\|.*\|\s*$/.test(line) && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {   // table
      const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
      const head = cells(line);
      const rows = [];
      for (i += 2; i < lines.length && /^\|.*\|\s*$/.test(lines[i]); i++) rows.push(cells(lines[i]));
      out.push(`<div class="table"><table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    const li = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(line);
    if (li) {                                                  // list (one level, continuation lines indented)
      const ordered = /\d/.test(li[2]);
      const items = [];
      while (i < lines.length) {
        const m = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(lines[i]);
        if (m && /\d/.test(m[2]) === ordered && m[1].length < li[1].length + 2) { items.push([m[3]]); i++; continue; }   // same indent as the first item (always true for it, so the parser moves on)
        if (items.length && lines[i].search(/\S/) >= li[1].length + 2) { items[items.length - 1].push(lines[i].trim()); i++; continue; }
        break;
      }
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.map((it) => `<li>${it.some((l) => /^```/.test(l)) ? render(it.join('\n')).html : inline(it.join(' '))}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const buf = [];                                            // paragraph
    for (; i < lines.length && lines[i].trim() && !/^(#{1,3}\s|```|>|\s*([-*]|\d+\.)\s|\|.*\|\s*$|---+\s*$|<!--\s*live:)/.test(lines[i]); i++) buf.push(lines[i].trim());
    if (!buf.length) { out.push(`<p>${inline(line.trim())}</p>`); i++; continue; }
    out.push(`<p>${inline(buf.join(' '))}</p>`);
  }
  return { html: out.join('\n'), headings, title };
}

// Plain text of a page, for search.
export const words = (s) => String(s).toLowerCase().replace(/[#>*`|_-]+/g, ' ').split(/\s+/).filter(Boolean);
export function plainText(md) {
  return String(md).replace(/```[\s\S]*?```/g, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[#>*`|_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}
