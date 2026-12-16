// Minimal dependency-free Markdown renderer. All text is escaped before becoming HTML;
// only http(s)/mailto links are accepted; images and raw HTML are not interpreted.
// Supports: headings, bold/italic/strikethrough, `code`, ``` blocks, lists (nested, numbered, [ ] tasks),
// blockquotes, tables, horizontal rules and links. Usage: renderMarkdown(text) -> HTML string (<div class="md">).
(function (root) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const URL_RE = 'https?:\\/\\/[^\\s<>"]+|mailto:[^\\s<>")]+';
  const LINK_URL = 'https?:\\/\\/[^\\s<>")]+|mailto:[^\\s<>")]+'; // inside [text](url) the ")" closes the link

  function trimUrl(u) { // trailing punctuation is not part of the link
    const tail = (u.match(/[.,;:!?)\]]+$/) || [''])[0];
    return tail ? [u.slice(0, -tail.length), tail] : [u, ''];
  }

  function inline(src) {
    const slots = [];
    const hold = (html) => `\u0000${slots.push(html) - 1}\u0000`;
    let s = String(src);
    s = s.replace(/`([^`\n]+)`/g, (_, c) => hold(`<code>${esc(c)}</code>`));
    s = s.replace(new RegExp(`\\[([^\\]\\n]+)\\]\\((${LINK_URL})\\)`, 'g'), (_, t, u) =>
      hold(`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${inline(t)}</a>`));
    s = s.replace(new RegExp(URL_RE, 'g'), (u) => {
      const [url, tail] = trimUrl(u);
      return hold(`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`) + tail;
    });
    s = esc(s);
    s = s.replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '<strong>$1</strong>')
      .replace(/(?<![\w_])__(?=\S)(.+?)(?<=\S)__(?![\w_])/g, '<strong>$1</strong>')
      .replace(/(?<![\w*])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![\w*])/g, '<em>$1</em>')
      .replace(/(?<![\w_])_(?=[^\s_])(.+?)(?<=[^\s_])_(?![\w_])/g, '<em>$1</em>')
      .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, '<del>$1</del>');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => slots[Number(i)]);
  }

  const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  const isBlockStart = (l) => /^(#{1,6}\s|```|>|\s*([-*+]|\d+[.)])\s|(-{3,}|\*{3,}|_{3,})\s*$)/.test(l);
  const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  const isSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l) && l.includes('-');

  function renderList(lines) {
    let html = '';
    const stack = [];
    for (const l of lines) {
      const m = l.match(LIST_RE);
      if (!m) continue;
      const indent = m[1].replace(/\t/g, '    ').length;
      const type = /\d/.test(m[2]) ? 'ol' : 'ul';
      while (stack.length && indent < stack[stack.length - 1].indent) html += `</li></${stack.pop().type}>`;
      const top = stack[stack.length - 1];
      if (top && indent === top.indent) {
        if (top.type !== type) { html += `</li></${top.type}><${type}>`; top.type = type; } else html += '</li>';
      } else { html += `<${type}>`; stack.push({ indent, type }); }
      const task = m[3].match(/^\[( |x|X)\]\s+(.*)$/);
      html += task
        ? `<li class="task"><input type="checkbox" disabled${task[1] === ' ' ? '' : ' checked'}> ${inline(task[2])}`
        : `<li>${inline(m[3])}`;
    }
    while (stack.length) html += `</li></${stack.pop().type}>`;
    return html;
  }

  function blocks(text) {
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    let out = '';
    let i = 0;
    while (i < lines.length) {
      const l = lines[i];
      if (!l.trim()) { i++; continue; }
      const fence = l.match(/^```\s*([\w+-]*)/);
      if (fence) {
        const buf = [];
        i++;
        while (i < lines.length && !/^```\s*$/.test(lines[i])) buf.push(lines[i++]);
        i++; // closes the fence (or end of text)
        out += `<pre><code>${esc(buf.join('\n'))}</code></pre>`;
        continue;
      }
      const h = l.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
      if (h) { out += `<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`; i++; continue; }
      if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { out += '<hr>'; i++; continue; }
      if (/^>/.test(l)) {
        const buf = [];
        while (i < lines.length && /^>/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
        out += `<blockquote>${blocks(buf.join('\n'))}</blockquote>`;
        continue;
      }
      if (LIST_RE.test(l)) {
        const buf = [];
        while (i < lines.length && lines[i].trim() && (LIST_RE.test(lines[i]) || /^\s+\S/.test(lines[i]))) {
          if (LIST_RE.test(lines[i])) buf.push(lines[i]);
          else buf[buf.length - 1] += ' ' + lines[i].trim(); // indented continuation
          i++;
        }
        out += renderList(buf);
        continue;
      }
      if (l.includes('|') && i + 1 < lines.length && isSep(lines[i + 1])) {
        const head = cells(l);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(cells(lines[i++]));
        out += `<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${
          rows.map((r) => `<tr>${head.map((_, k) => `<td>${inline(r[k] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
        continue;
      }
      const buf = [];
      while (i < lines.length && lines[i].trim() && !(buf.length && isBlockStart(lines[i]))) buf.push(lines[i++]);
      out += `<p>${buf.map(inline).join('<br>')}</p>`;
    }
    return out;
  }

  function renderMarkdown(text) { return `<div class="md">${blocks(text)}</div>`; }

  if (typeof module !== 'undefined' && module.exports) module.exports = { renderMarkdown };
  else root.renderMarkdown = renderMarkdown;
})(typeof window !== 'undefined' ? window : globalThis);
