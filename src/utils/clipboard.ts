/**
 * Strips Markdown formatting tokens into clean, readable plain text while
 * preserving paragraph breaks, code block contents, and tabular separation.
 */
export function stripMarkdownToPlainText(markdown: string): string {
  if (!markdown) return '';
  const codeBlocks: string[] = [];

  // Temporarily protect fenced code block bodies (removing only the ``` fences)
  let text = markdown.replace(/```[^\n]*\n([\s\S]*?)```/g, (_m, body: string) => {
    const idx = codeBlocks.length;
    codeBlocks.push(body.replace(/\n$/, ''));
    return `\u0000CODEBLOCK_${idx}\u0000`;
  });

  // Images -> alt text (if any); links -> label
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');

  // Inline code
  text = text.replace(/`([^`\n]+)`/g, '$1');

  // Headings, blockquotes, horizontal rules
  text = text.replace(/^[ \t]*#{1,6}[ \t]+/gm, '');
  text = text.replace(/^[ \t]*>[ \t]?/gm, '');
  text = text.replace(/^[ \t]*[-*_]{3,}[ \t]*$/gm, '');

  // Tables: remove separator rows, convert pipes to tabs
  text = text.replace(/^[ \t]*\|?(?:[ \t]*:?-{3,}:?[ \t]*\|)+[ \t]*:?-{3,}:?[ \t]*\|?[ \t]*$/gm, '');
  text = text.replace(/^[ \t]*\|(.+)\|[ \t]*$/gm, (_m, row: string) =>
    row
      .split('|')
      .map((cell) => cell.trim())
      .join('\t'),
  );

  // Unordered list markers -> clean bullet
  text = text.replace(/^([ \t]*)[-*+][ \t]+/gm, '$1• ');

  // Bold / italic / strikethrough markers
  text = text.replace(/\*\*([\s\S]+?)\*\*/g, '$1');
  text = text.replace(/__([\s\S]+?)__/g, '$1');
  text = text.replace(/~~([\s\S]+?)~~/g, '$1');
  text = text.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '$1');
  text = text.replace(/(?<![\w])_([^_\n]+)_(?![\w])/g, '$1');

  // Remaining stray HTML tags (outside code blocks)
  text = text.replace(/<\/?[a-zA-Z][^>]*>/g, '');

  // Restore fenced code block bodies
  text = text.replace(/\u0000CODEBLOCK_(\d+)\u0000/g, (_m, idx: string) => codeBlocks[Number(idx)] ?? '');

  // Normalize excessive blank lines & trailing spaces
  return text
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Copies a rendered Markdown container as dual-MIME clipboard data:
 * - text/html: styled HTML for Word / WPS (headings, bold, lists, tables, code)
 * - text/plain: clean plain text with Markdown markers (#, **, `, etc.) stripped
 */
export async function copyElementAsRichText(
  element: HTMLElement,
  markdownSource: string,
): Promise<boolean> {
  const clone = element.cloneNode(true) as HTMLElement;

  // Strip UI-only toolbars/buttons (copy, table copy, preview switcher, image hover overlays)
  clone.querySelectorAll('[data-qj-ui="true"], button').forEach((el) => el.remove());

  // Replace sandboxed iframes with a calm placeholder note
  clone.querySelectorAll('iframe').forEach((iframe) => {
    const note = document.createElement('p');
    note.textContent = '[此处为互动图解/预览内容，请在 QJchat 中查看或导出 HTML]';
    note.setAttribute('style', 'color:#6E6961;font-style:italic;font-size:10pt;');
    iframe.replaceWith(note);
  });

  // Apply crisp inline styles so Word/WPS preserves hierarchy & table borders cleanly
  clone.querySelectorAll('h1').forEach((el) => {
    el.setAttribute('style', 'font-size:16pt;font-weight:bold;color:#24221F;margin:14pt 0 6pt;');
  });
  clone.querySelectorAll('h2').forEach((el) => {
    el.setAttribute('style', 'font-size:13.5pt;font-weight:bold;color:#24221F;margin:12pt 0 5pt;');
  });
  clone.querySelectorAll('h3').forEach((el) => {
    el.setAttribute('style', 'font-size:11.5pt;font-weight:bold;color:#24221F;margin:10pt 0 4pt;');
  });
  clone.querySelectorAll('p').forEach((el) => {
    if (!el.getAttribute('style')) {
      el.setAttribute('style', 'margin:5pt 0;line-height:1.65;color:#24221F;');
    }
  });
  clone.querySelectorAll('ul, ol').forEach((el) => {
    el.setAttribute('style', 'margin:5pt 0;padding-left:20pt;line-height:1.6;');
  });
  clone.querySelectorAll('li').forEach((el) => {
    el.setAttribute('style', 'margin:2.5pt 0;');
  });
  clone.querySelectorAll('blockquote').forEach((el) => {
    el.setAttribute(
      'style',
      'margin:8pt 0;padding:4pt 10pt;border-left:3pt solid #CFC8BC;color:#6E6961;',
    );
  });
  clone.querySelectorAll('table').forEach((el) => {
    el.setAttribute(
      'style',
      'border-collapse:collapse;width:100%;margin:8pt 0;font-size:9.5pt;',
    );
  });
  clone.querySelectorAll('th').forEach((el) => {
    el.setAttribute(
      'style',
      'border:1px solid #CFC8BC;background-color:#F3F0EA;font-weight:bold;padding:5pt 7pt;text-align:left;color:#24221F;',
    );
  });
  clone.querySelectorAll('td').forEach((el) => {
    el.setAttribute(
      'style',
      'border:1px solid #CFC8BC;padding:5pt 7pt;text-align:left;vertical-align:top;color:#24221F;',
    );
  });
  clone.querySelectorAll('pre').forEach((el) => {
    el.setAttribute(
      'style',
      'background-color:#F3F0EA;border:1px solid #E4DFD5;padding:8pt;font-family:Consolas,Menlo,monospace;font-size:9pt;white-space:pre-wrap;margin:6pt 0;',
    );
  });
  clone.querySelectorAll(':not(pre) > code').forEach((el) => {
    el.setAttribute(
      'style',
      'background-color:#F3F0EA;font-family:Consolas,Menlo,monospace;font-size:9pt;padding:1pt 3pt;',
    );
  });

  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body style="font-family:'PingFang SC','Microsoft YaHei',sans-serif;font-size:10.5pt;color:#24221F;">${clone.innerHTML}</body></html>`;
  const plainText = markdownSource.trim()
    ? stripMarkdownToPlainText(markdownSource)
    : (clone.textContent || '').trim();

  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof ClipboardItem !== 'undefined') {
    try {
      const item = new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plainText], { type: 'text/plain' }),
      });
      await navigator.clipboard.write([item]);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  // Fallback for browsers blocking ClipboardItem: intercept copy event to provide both MIME types
  try {
    const onCopy = (e: ClipboardEvent) => {
      e.preventDefault();
      e.clipboardData?.setData('text/html', html);
      e.clipboardData?.setData('text/plain', plainText);
    };
    document.addEventListener('copy', onCopy, { once: true });
    const ok = document.execCommand('copy');
    document.removeEventListener('copy', onCopy);
    if (ok) return true;
  } catch {
    // ignore
  }

  return false;
}
