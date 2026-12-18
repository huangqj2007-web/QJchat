import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ChatMessage } from '../api';

function sanitizeFilename(title: string): string {
  return (title || 'QJchat对话')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 50) || 'QJchat对话';
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportChatAsMarkdown(
  title: string,
  messages: ChatMessage[],
  includeReasoning: boolean,
): void {
  const lines: string[] = [`# ${title || 'QJchat 对话'}`, ''];
  const exportedAt = new Date().toLocaleString('zh-CN');
  lines.push(`> 导出时间：${exportedAt}`, '');

  for (const msg of messages) {
    if (msg.role === 'system') continue;
    const roleLabel =
      msg.role === 'user'
        ? '## 用户'
        : `## AI${msg.model ? `（${msg.model}）` : ''}`;
    lines.push(roleLabel, '');

    if (msg.role === 'user' && msg.quote) {
      const q = msg.quote
        .trim()
        .split('\n')
        .map((l) => `> ${l}`)
        .join('\n');
      lines.push('> **引用内容**', q, '');
    }

    if (msg.role === 'assistant' && includeReasoning && msg.reasoning?.trim()) {
      lines.push('<details>', '<summary>思考过程</summary>', '', msg.reasoning.trim(), '', '</details>', '');
    }

    if (msg.content?.trim()) {
      lines.push(msg.content.trim(), '');
    }

    lines.push('---', '');
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  triggerDownload(blob, `${sanitizeFilename(title)}.md`);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderMarkdownToWordHtml(md: string): string {
  const cleaned = md.replace(/```interactive-html[\s\S]*?```/gi, '*[此处为互动图解，请在 QJchat 中查看或导出 HTML]*');
  return renderToStaticMarkup(
    React.createElement(ReactMarkdown, { remarkPlugins: [remarkGfm] }, cleaned),
  );
}

/**
 * Exports the entire conversation as a Word/WPS-compatible `.doc` file (HTML-to-Word format)
 * preserving headings, bold text, lists, code blocks, and bordered tables.
 */
export function exportChatAsWordDoc(
  title: string,
  messages: ChatMessage[],
  includeReasoning: boolean,
): void {
  const exportedAt = new Date().toLocaleString('zh-CN');
  const bodyParts: string[] = [
    `<h1 class="doc-title">${escapeHtml(title || 'QJchat 对话')}</h1>`,
    `<p class="doc-meta">导出时间：${escapeHtml(exportedAt)}</p>`,
  ];

  for (const msg of messages) {
    if (msg.role === 'system') continue;
    const isUser = msg.role === 'user';
    const label = isUser ? '用户' : `AI${msg.model ? `（${msg.model}）` : ''}`;

    bodyParts.push(`<div class="msg ${isUser ? 'msg-user' : 'msg-ai'}">`);
    bodyParts.push(`<p class="msg-role">${escapeHtml(label)}</p>`);

    if (isUser && msg.quote) {
      bodyParts.push(
        `<div class="quote-box"><strong>引用：</strong>${escapeHtml(msg.quote).replace(/\n/g, '<br/>')}</div>`,
      );
    }

    if (!isUser && includeReasoning && msg.reasoning?.trim()) {
      bodyParts.push(
        `<div class="reasoning-box"><p class="reasoning-title">思考过程</p>${renderMarkdownToWordHtml(msg.reasoning)}</div>`,
      );
    }

    if (msg.content?.trim()) {
      if (isUser) {
        bodyParts.push(`<p>${escapeHtml(msg.content).replace(/\n/g, '<br/>')}</p>`);
      } else {
        bodyParts.push(`<div class="md-body">${renderMarkdownToWordHtml(msg.content)}</div>`);
      }
    }

    bodyParts.push('</div>');
  }

  const html = `<!doctype html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title || 'QJchat 对话')}</title>
<style>
  body {
    font-family: "PingFang SC", "Microsoft YaHei", "SimSun", sans-serif;
    font-size: 10.5pt;
    line-height: 1.65;
    color: #24221F;
  }
  .doc-title {
    font-size: 18pt;
    font-weight: bold;
    margin: 0 0 6pt 0;
    color: #24221F;
  }
  .doc-meta {
    font-size: 9pt;
    color: #6E6961;
    margin: 0 0 16pt 0;
    border-bottom: 1pt solid #E6E0D6;
    padding-bottom: 6pt;
  }
  .msg {
    margin: 0 0 14pt 0;
    padding: 8pt 10pt;
    border-bottom: 0.75pt solid #EFECE6;
  }
  .msg-user {
    background-color: #F4F1EB;
  }
  .msg-role {
    font-size: 9.5pt;
    font-weight: bold;
    color: #2D2A26;
    margin: 0 0 4pt 0;
  }
  .quote-box {
    border-left: 2.5pt solid #CFC8BC;
    padding: 3pt 8pt;
    margin: 4pt 0 6pt 0;
    color: #6E6961;
    font-size: 9.5pt;
  }
  .reasoning-box {
    background-color: #FAF8F5;
    border: 0.75pt solid #E6E0D6;
    padding: 6pt 8pt;
    margin: 4pt 0 8pt 0;
    color: #5C574F;
    font-size: 9pt;
  }
  .reasoning-title {
    font-weight: bold;
    margin: 0 0 3pt 0;
  }
  h1 { font-size: 15pt; font-weight: bold; margin: 10pt 0 5pt; }
  h2 { font-size: 13pt; font-weight: bold; margin: 9pt 0 4pt; }
  h3 { font-size: 11.5pt; font-weight: bold; margin: 8pt 0 3pt; }
  p { margin: 4pt 0; }
  ul, ol { margin: 4pt 0; padding-left: 18pt; }
  li { margin: 2pt 0; }
  table { border-collapse: collapse; width: 100%; margin: 8pt 0; font-size: 9.5pt; }
  th { border: 1pt solid #CFC8BC; background-color: #F3F0EA; font-weight: bold; padding: 4pt 6pt; text-align: left; }
  td { border: 1pt solid #CFC8BC; padding: 4pt 6pt; text-align: left; vertical-align: top; }
  pre { background-color: #F3F0EA; border: 0.75pt solid #E4DFD5; padding: 6pt 8pt; font-family: Consolas, Menlo, monospace; font-size: 9pt; white-space: pre-wrap; }
  code { background-color: #F3F0EA; font-family: Consolas, Menlo, monospace; font-size: 9pt; padding: 1pt 2pt; }
  blockquote { border-left: 2.5pt solid #CFC8BC; padding: 2pt 8pt; color: #6E6961; margin: 6pt 0; }
</style>
</head>
<body>
${bodyParts.join('\n')}
</body>
</html>`;

  const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
  triggerDownload(blob, `${sanitizeFilename(title)}.doc`);
}
