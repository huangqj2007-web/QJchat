import React, { useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import { Check, Copy, PanelRight } from 'lucide-react';
import { AuthImage } from './AuthImage';
import { InlinePreviewBlock, normalizePreviewLanguage } from './InlinePreviewBlock';
import { useMediaContext } from './MediaContext';

interface MarkdownRendererProps {
  content: string;
  isStreaming?: boolean;
}

interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
}

/**
 * Custom remark plugin that fixes CommonMark's CJK flanking delimiter rule bug:
 * e.g. 这是**“重要概念”**的解释, **注意：**这里, 查看**（第一部分）**内容
 * Runs directly on AST text nodes so fenced code, inline code, and math nodes are untouched.
 */
function remarkCjkStrong() {
  const strongRe = /(?<!\*)\*\*(?!\s)((?:[^*]|\*(?!\*))+?)(?<!\s)\*\*(?!\*)/g;

  const transformNode = (node: MdastNode) => {
    if (!node || !Array.isArray(node.children)) return;
    if (node.type === 'code' || node.type === 'inlineCode' || node.type === 'math' || node.type === 'inlineMath') {
      return;
    }

    const nextChildren: MdastNode[] = [];
    for (const child of node.children) {
      if (child.type === 'text' && typeof child.value === 'string' && child.value.includes('**')) {
        const text = child.value;
        strongRe.lastIndex = 0;
        let lastIndex = 0;
        let match: RegExpExecArray | null;
        let matched = false;

        while ((match = strongRe.exec(text)) !== null) {
          matched = true;
          if (match.index > lastIndex) {
            nextChildren.push({ type: 'text', value: text.slice(lastIndex, match.index) });
          }
          nextChildren.push({
            type: 'strong',
            children: [{ type: 'text', value: match[1] }],
          });
          lastIndex = match.index + match[0].length;
        }

        if (matched) {
          if (lastIndex < text.length) {
            nextChildren.push({ type: 'text', value: text.slice(lastIndex) });
          }
          continue;
        }
      }

      transformNode(child);
      nextChildren.push(child);
    }

    node.children = nextChildren;
  };

  return (tree: MdastNode) => {
    transformNode(tree);
  };
}

/**
 * Convert LaTeX delimiters \(...\) and \[...\] outside fenced/inline code blocks into $...$ and $$...$$,
 * and wrap raw un-fenced <svg>...</svg> (including trailing unclosed <svg during streaming) into ```svg blocks
 * so raw SVG markup is never dumped into the reading stream.
 */
function preprocessMarkdown(markdown: string, isStreaming: boolean): string {
  // Split preserving closed fenced blocks, trailing unclosed fenced blocks, and inline code
  const segments = markdown.split(/(```[\s\S]*?(?:```|$)|`[^`\n]+`)/g);
  return segments
    .map((segment, idx) => {
      if (idx % 2 === 1) return segment;
      let out = segment
        .replace(/\\\[([\s\S]*?)\\\]/g, (_m, expr: string) => `\n$$\n${expr.trim()}\n$$\n`)
        .replace(/\\\(([^\n]+?)\\\)/g, (_m, expr: string) => `$${expr.trim()}$`);

      // Wrap complete raw <svg ...>...</svg> blocks
      out = out.replace(/<svg\b[\s\S]*?<\/svg>/gi, (svg) => `\n\`\`\`svg\n${svg}\n\`\`\`\n`);

      // While streaming, wrap trailing unclosed <svg ... so InlinePreviewBlock shows a loading card
      if (isStreaming && /<svg\b/i.test(out) && !/<\/svg>/i.test(out)) {
        out = out.replace(/(<svg\b[\s\S]*)$/i, '\n```svg\n$1');
      }
      return out;
    })
    .join('');
}

function getTrailingUnclosedFenceBody(markdown: string): string | null {
  const fenceMatches = Array.from(markdown.matchAll(/(?:^|\n)```([a-zA-Z0-9_+-]*)[ \t]*\r?\n?/g));
  if (fenceMatches.length % 2 === 0) return null;
  const last = fenceMatches[fenceMatches.length - 1];
  const start = (last.index ?? 0) + last[0].length;
  return markdown.slice(start).replace(/\n$/, '');
}

function extractTextFromChildren(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractTextFromChildren).join('');
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractTextFromChildren(node.props.children);
  }
  return '';
}

const CodeBlock: React.FC<{
  language: string;
  rawText: string;
  isGenerating?: boolean;
  showCodeWhileGenerating?: boolean;
  children: React.ReactNode;
}> = ({ language, rawText, isGenerating, showCodeWhileGenerating, children }) => {
  const { onOpenCanvas } = useMediaContext();
  const [copied, setCopied] = useState(false);

  const previewLang = normalizePreviewLanguage(language);
  if (previewLang) {
    return (
      <InlinePreviewBlock
        language={previewLang}
        rawText={rawText}
        codeChildren={children}
        isGenerating={isGenerating}
        showCodeWhileGenerating={showCodeWhileGenerating}
      />
    );
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback
    }
  };

  return (
    <div className="my-3.5 rounded-xl bg-[#F3F0EA] border border-[#E4DFD5] overflow-hidden max-w-full">
      <div
        data-qj-ui="true"
        className="flex items-center justify-between px-3.5 py-2 border-b border-[#E4DFD5]/80 text-xs text-[#6E6961]"
      >
        <span className="font-mono lowercase select-none">{language || 'code'}</span>
        <div className="flex items-center gap-1">
          {rawText.length >= 160 && (
            <button
              type="button"
              onClick={() =>
                onOpenCanvas({
                  content: rawText,
                  kind: 'code',
                  language: language || 'text',
                  title: `${language || 'code'} 代码`,
                })
              }
              title="在画布中打开"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md hover:bg-[#E6E1D8]/70 text-[#6E6961] hover:text-[#24221F] transition-colors cursor-pointer"
            >
              <PanelRight className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">画布</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md hover:bg-[#E6E1D8]/70 text-[#6E6961] hover:text-[#24221F] transition-colors cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#2E7D5B]" />
                <span className="text-[#2E7D5B]">已复制</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>复制</span>
              </>
            )}
          </button>
        </div>
      </div>
      <div className="overflow-x-auto p-3.5 text-[13px] leading-relaxed font-mono">
        <pre className="m-0 bg-transparent">{children}</pre>
      </div>
    </div>
  );
};

const TableBlock: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const tableRef = useRef<HTMLTableElement>(null);
  const [copied, setCopied] = useState(false);

  const handleCopyTable = async () => {
    const table = tableRef.current;
    if (!table) return;
    const rows = Array.from(table.querySelectorAll('tr'));
    const tsv = rows
      .map((tr) =>
        Array.from(tr.querySelectorAll('th, td'))
          .map((cell) => (cell.textContent || '').replace(/\s+/g, ' ').trim())
          .join('\t'),
      )
      .join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="my-4 w-full rounded-xl border border-[#E4DFD5] bg-[#FFFFFF]/60 overflow-hidden">
      <div
        data-qj-ui="true"
        className="flex items-center justify-end px-2.5 py-1 bg-[#F3F0EA]/70 border-b border-[#E4DFD5]/70"
      >
        <button
          type="button"
          onClick={handleCopyTable}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E1D8]/70 transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-[#2E7D5B]" />
              <span className="text-[#2E7D5B]">已复制表格</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>复制表格</span>
            </>
          )}
        </button>
      </div>
      <div className="w-full overflow-x-auto">
        <table ref={tableRef} className="qj-table">
          {children}
        </table>
      </div>
    </div>
  );
};

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = React.memo(
  ({ content, isStreaming = false }) => {
    const { showCodeWhileGenerating } = useMediaContext();
    const processed = useMemo(
      () => preprocessMarkdown(content, isStreaming),
      [content, isStreaming],
    );
    const unclosedBody = useMemo(
      () => (isStreaming ? getTrailingUnclosedFenceBody(processed) : null),
      [isStreaming, processed],
    );

    return (
      <div className="qj-markdown">
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkMath, remarkCjkStrong]}
          rehypePlugins={[rehypeKatex, [rehypeHighlight, { detect: true, ignoreMissing: true }]]}
          components={{
            pre({ children }) {
              const childArray = React.Children.toArray(children);
              const firstChild = childArray[0];
              if (React.isValidElement<{ className?: string; children?: React.ReactNode }>(firstChild)) {
                const className = firstChild.props.className || '';
                const match = /language-([\w+-]+)/.exec(className);
                const language = match ? match[1] : '';
                const rawText = extractTextFromChildren(firstChild.props.children).replace(/\n$/, '');
                const isBlockGenerating =
                  unclosedBody !== null && rawText.trim() === unclosedBody.trim();
                return (
                  <CodeBlock
                    language={language}
                    rawText={rawText}
                    isGenerating={isBlockGenerating}
                    showCodeWhileGenerating={showCodeWhileGenerating}
                  >
                    {firstChild}
                  </CodeBlock>
                );
              }
              return <pre className="overflow-x-auto">{children}</pre>;
            },
          table({ children }) {
            return <TableBlock>{children}</TableBlock>;
          },
          a({ href, children }) {
            return (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          },
          img({ src, alt }) {
            if (!src) return null;
            return <AuthImage src={src} alt={alt || '图片'} />;
          },
        }}
      >
        {processed}
      </ReactMarkdown>
    </div>
  );
  },
);

MarkdownRenderer.displayName = 'MarkdownRenderer';
