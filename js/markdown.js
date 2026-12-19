// Lightweight, XSS-safe Markdown renderer for deliverables and ticket comments

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderMarkdown(md) {
  if (!md) return "";
  const raw = String(md);
  const codeBlocks = [];

  // Extract fenced code blocks first
  let text = raw.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push(
      '<pre class="md-pre"><code class="md-code">' +
        (lang ? '<span class="md-lang">' + escapeHtml(lang) + '</span>' : '') +
        escapeHtml(code.trimEnd()) +
      '</code></pre>'
    );
    return "@@CODEBLOCK_" + idx + "@@";
  });

  text = escapeHtml(text);

  // Inline code
  text = text.replace(/`([^`\n]+)`/g, '<code class="md-inline">$1</code>');

  // Headings
  text = text.replace(/^### (.+)$/gm, '<h4 class="md-h4">$1</h4>');
  text = text.replace(/^## (.+)$/gm, '<h3 class="md-h3">$1</h3>');
  text = text.replace(/^# (.+)$/gm, '<h2 class="md-h2">$1</h2>');

  // Bold & Italic
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');

  // Blockquotes
  text = text.replace(/^&gt; (.+)$/gm, '<blockquote class="md-quote">$1</blockquote>');

  // Lists
  text = text.replace(/^[-*] (.+)$/gm, '<li class="md-li">$1</li>');
  text = text.replace(/^\d+\. (.+)$/gm, '<li class="md-li md-oli">$1</li>');
  text = text.replace(/(<li class="md-li[^>]*>[\s\S]*?<\/li>(\n|$))+/g, (m) => '<ul class="md-ul">' + m + '</ul>');

  // Links (only http/https)
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" class="md-link">$1</a>');

  // Paragraphs / line breaks
  text = text
    .split(/\n{2,}/)
    .map((block) => {
      const b = block.trim();
      if (!b) return "";
      if (/^<(h2|h3|h4|ul|pre|blockquote)/.test(b) || /^@@CODEBLOCK_\d+@@$/.test(b)) {
        return b;
      }
      return '<p class="md-p">' + b.replace(/\n/g, "<br/>") + "</p>";
    })
    .join("\n");

  // Restore code blocks
  text = text.replace(/@@CODEBLOCK_(\d+)@@/g, (_, idx) => codeBlocks[Number(idx)] || "");
  return text;
}
