import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  Loader2,
  Maximize2,
  RotateCcw,
  X,
} from 'lucide-react';

export type PreviewableLanguage = 'html' | 'svg' | 'mermaid' | 'interactive-html';

export function normalizePreviewLanguage(lang: string): PreviewableLanguage | null {
  const lower = lang.trim().toLowerCase();
  if (lower === 'interactive-html' || lower === 'interactive' || lower === 'widget') {
    return 'interactive-html';
  }
  if (lower === 'html' || lower === 'htm') return 'html';
  if (lower === 'svg' || lower === 'xml+svg') return 'svg';
  if (lower === 'mermaid' || lower === 'mmd') return 'mermaid';
  return null;
}

export function hasInteractiveControls(html: string): boolean {
  return (
    /<input\b/i.test(html) ||
    /<select\b/i.test(html) ||
    /<canvas\b/i.test(html) ||
    /<button\b/i.test(html) ||
    /addEventListener\s*\(/i.test(html) ||
    /type\s*=\s*["']range["']/i.test(html)
  );
}

interface InlinePreviewBlockProps {
  language: PreviewableLanguage;
  rawText: string;
  codeChildren: React.ReactNode;
  isGenerating?: boolean;
  showCodeWhileGenerating?: boolean;
}

let mermaidInitialized = false;

async function renderMermaidSvg(id: string, source: string): Promise<string> {
  const mod = await import('mermaid');
  const mermaid = mod.default;
  if (!mermaidInitialized) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      fontFamily:
        '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
      themeVariables: {
        background: '#FAF8F5',
        primaryColor: '#EFECE6',
        primaryTextColor: '#2D2A26',
        primaryBorderColor: '#CFC8BC',
        lineColor: '#6E6961',
        secondaryColor: '#F2EFE9',
        tertiaryColor: '#FFFFFF',
        edgeLabelBackground: '#FAF8F5',
        clusterBkg: '#F2EFE9',
        clusterBorder: '#E6E0D6',
      },
    });
    mermaidInitialized = true;
  }
  const { svg } = await mermaid.render(id, source);
  return svg;
}

/**
 * Injects ResizeObserver + MutationObserver to report true document height to parent
 * (no fixed height, no internal scrollbars), plus a gentle light-theme guard that
 * neutralizes stray dark/black backgrounds into QJchat's warm off-white palette.
 */
function buildSeamlessRuntimeScript(widgetId: string): string {
  return `<script>
(function(){
  var id = ${JSON.stringify(widgetId)};
  var last = 0;

  function parseRgb(str){
    if (!str || str === 'transparent') return null;
    var m = str.match(/rgba?\\(\\s*(\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)(?:\\s*,\\s*([\\d.]+))?\\s*\\)/i);
    if (!m) return null;
    var a = m[4] !== undefined ? parseFloat(m[4]) : 1;
    if (a < 0.35) return null;
    return [parseInt(m[1],10), parseInt(m[2],10), parseInt(m[3],10), a];
  }

  function luminance(r, g, b){
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }

  function enforceWarmLightTheme(){
    try {
      document.documentElement.style.setProperty('background', '#FAF8F5', 'important');
      if (document.body) {
        document.body.style.setProperty('background', '#FAF8F5', 'important');
        document.body.style.setProperty('color', '#2D2A26', 'important');
      }
      var containers = document.querySelectorAll('body > *, main, section, article, .card, .panel, .container, .wrapper, .box, [class*="card"], [class*="panel"]');
      for (var i = 0; i < containers.length; i++) {
        var el = containers[i];
        var tag = el.tagName ? el.tagName.toLowerCase() : '';
        if (tag === 'button' || tag === 'input' || tag === 'svg' || tag === 'script' || tag === 'style') continue;
        var cs = getComputedStyle(el);
        var bg = parseRgb(cs.backgroundColor);
        if (bg && luminance(bg[0], bg[1], bg[2]) < 0.24) {
          el.style.setProperty('background', el.parentElement === document.body ? '#FAF8F5' : '#FFFFFF', 'important');
          el.style.setProperty('border-color', '#E6E0D6', 'important');
          var fg = parseRgb(cs.color);
          if (fg && luminance(fg[0], fg[1], fg[2]) > 0.72) {
            el.style.setProperty('color', '#2D2A26', 'important');
          }
        }
      }
      var textEls = document.querySelectorAll('h1,h2,h3,h4,p,span,label,div,li,td,th');
      for (var j = 0; j < textEls.length; j++) {
        var t = textEls[j];
        if (t.closest('button')) continue;
        var tcs = getComputedStyle(t);
        var tbg = parseRgb(tcs.backgroundColor);
        if (tbg && luminance(tbg[0], tbg[1], tbg[2]) < 0.25) continue;
        var tfg = parseRgb(tcs.color);
        if (tfg && luminance(tfg[0], tfg[1], tfg[2]) > 0.82) {
          t.style.setProperty('color', '#2D2A26', 'important');
        }
      }
    } catch (e) {}
  }

  function measureHeight(){
    try {
      var body = document.body;
      var html = document.documentElement;
      if (!body || !html) return 0;
      var h = Math.max(body.scrollHeight, body.offsetHeight, html.scrollHeight);
      var rectMax = 0;
      var kids = body.children;
      for (var i = 0; i < kids.length; i++) {
        var k = kids[i];
        if (k.tagName === 'SCRIPT' || k.tagName === 'STYLE') continue;
        var r = k.getBoundingClientRect();
        if (r.bottom > rectMax) rectMax = r.bottom;
      }
      var pb = parseFloat(getComputedStyle(body).paddingBottom || '0') || 0;
      if (rectMax > 0) h = Math.max(h, Math.ceil(rectMax + pb));
      return h;
    } catch (e) { return 0; }
  }

  function send(force){
    var h = measureHeight();
    if (h > 0 && (force || Math.abs(h - last) > 1)) {
      last = h;
      window.parent.postMessage({ type: 'qj-widget-height', widgetId: id, height: h }, '*');
    }
  }

  function init(){
    enforceWarmLightTheme();
    send(true);
    if (typeof ResizeObserver !== 'undefined' && document.body) {
      var ro = new ResizeObserver(function(){ requestAnimationFrame(function(){ send(false); }); });
      ro.observe(document.body);
      ro.observe(document.documentElement);
    }
    if (typeof MutationObserver !== 'undefined' && document.body) {
      var mo = new MutationObserver(function(){
        requestAnimationFrame(function(){ send(false); });
      });
      mo.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
    }
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
  window.addEventListener('load', function(){
    enforceWarmLightTheme();
    send(true);
    setTimeout(function(){ send(false); }, 150);
    setTimeout(function(){ send(false); }, 450);
  });
})();
</script>`;
}

function buildSandboxSrcDoc(
  language: 'html' | 'svg' | 'interactive-html',
  rawText: string,
  widgetId: string,
): string {
  const runtimeScript = buildSeamlessRuntimeScript(widgetId);

  if (language === 'svg') {
    return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>
  :root { color-scheme: light; }
  html, body {
    margin: 0;
    padding: 16px;
    box-sizing: border-box;
    background: #FAF8F5 !important;
    color: #2D2A26 !important;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden !important;
    height: auto !important;
    min-height: 0 !important;
  }
  svg {
    max-width: 100%;
    height: auto;
    display: block;
  }
</style>
</head>
<body>${rawText}${runtimeScript}</body>
</html>`;
  }

  const trimmed = rawText.trim();
  const baseWarmStyle = `<style>
  :root { color-scheme: light; }
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0 !important;
    padding: 0;
    background: #FAF8F5 !important;
    background-color: #FAF8F5 !important;
    color: #2D2A26 !important;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    overflow: hidden !important;
    height: auto !important;
    min-height: 0 !important;
    max-height: none !important;
    max-width: 100% !important;
  }
  canvas, svg, img { max-width: 100%; height: auto; }
  input[type="range"] { accent-color: #2D2A26; }
</style>`;

  if (/^<!doctype/i.test(trimmed) || /^<html/i.test(trimmed)) {
    let doc = rawText;
    if (/<\/head>/i.test(doc)) {
      doc = doc.replace(/<\/head>/i, `${baseWarmStyle}</head>`);
    } else if (/<body/i.test(doc)) {
      doc = doc.replace(/<body/i, `<head><meta charset="utf-8" />${baseWarmStyle}</head><body`);
    }
    if (/<\/body>/i.test(doc)) {
      doc = doc.replace(/<\/body>/i, `${runtimeScript}</body>`);
    } else {
      doc = `${doc}${runtimeScript}`;
    }
    return doc;
  }

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
${baseWarmStyle}
</head>
<body style="padding:14px 16px;">${rawText}${runtimeScript}</body>
</html>`;
}

export const InlinePreviewBlock: React.FC<InlinePreviewBlockProps> = ({
  language,
  rawText,
  codeChildren,
  isGenerating = false,
  showCodeWhileGenerating = false,
}) => {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const isInteractive =
    language === 'interactive-html' || (language === 'html' && hasInteractiveControls(rawText));
  const shouldDefaultPreview = language === 'mermaid' || language === 'svg' || isInteractive;

  const [mode, setMode] = useState<'code' | 'preview'>(shouldDefaultPreview ? 'preview' : 'code');
  const [peekCode, setPeekCode] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const [iframeHeight, setIframeHeight] = useState<number>(isInteractive ? 360 : 280);
  const [debouncedHtml, setDebouncedHtml] = useState<string>(rawText);
  const [elapsedSec, setElapsedSec] = useState<number>(1);
  const startedAtRef = useRef<number>(Date.now());
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [isNearViewport, setIsNearViewport] = useState<boolean>(true);
  const [forceAwake, setForceAwake] = useState<boolean>(false);

  // Sleep far-offscreen interactive/html/svg iframes to keep long chats smooth
  useEffect(() => {
    if (language === 'mermaid' || mode !== 'preview' || isGenerating || fullscreen) return;
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setIsNearViewport(entry.isIntersecting);
        if (entry.isIntersecting) {
          setForceAwake(false);
        }
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [language, mode, isGenerating, fullscreen]);

  const widgetId = `qj-w-${reactId}-${resetKey}`;

  // When a streaming interactive/html/svg block finishes, transition smoothly into preview
  const prevGeneratingRef = useRef(isGenerating);
  useEffect(() => {
    if (isGenerating && !prevGeneratingRef.current) {
      startedAtRef.current = Date.now();
      setElapsedSec(1);
      setPeekCode(false);
    }
    if (!isGenerating && prevGeneratingRef.current) {
      setPeekCode(false);
      setDebouncedHtml(rawText);
      if (shouldDefaultPreview) {
        setMode('preview');
      }
    }
    prevGeneratingRef.current = isGenerating;
  }, [isGenerating, rawText, shouldDefaultPreview]);

  // Live elapsed timer for the restrained loading card
  useEffect(() => {
    if (!isGenerating) return;
    const timer = window.setInterval(() => {
      setElapsedSec(Math.max(1, Math.floor((Date.now() - startedAtRef.current) / 1000)));
    }, 500);
    return () => window.clearInterval(timer);
  }, [isGenerating]);

  // Debounce HTML/SVG srcDoc updates during streaming so incomplete <script> tags don't emit SyntaxErrors
  useEffect(() => {
    if (language === 'mermaid') return;
    if (isGenerating) return;
    const openCount = (rawText.match(/<script\b/gi) || []).length;
    const closeCount = (rawText.match(/<\/script>/gi) || []).length;
    if (openCount > closeCount) return;
    const timer = window.setTimeout(() => {
      setDebouncedHtml(rawText);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [language, rawText, isGenerating]);

  // Safe postMessage listener for seamless sandboxed iframe auto-height (no internal scrollbars!)
  useEffect(() => {
    if (language === 'mermaid' || mode !== 'preview' || isGenerating) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as { type?: string; widgetId?: string; height?: number } | null;
      if (
        data?.type === 'qj-widget-height' &&
        data.widgetId === widgetId &&
        typeof data.height === 'number'
      ) {
        const clamped = Math.min(6000, Math.max(120, Math.ceil(data.height) + 2));
        setIframeHeight(clamped);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [language, mode, widgetId, isGenerating]);

  // Mermaid rendering
  const [mermaidSvg, setMermaidSvg] = useState<string | null>(null);
  const [mermaidError, setMermaidError] = useState<string | null>(null);
  const [mermaidLoading, setMermaidLoading] = useState(false);

  useEffect(() => {
    if (language !== 'mermaid' || mode !== 'preview' || isGenerating) return;
    let cancelled = false;
    setMermaidLoading(true);
    setMermaidError(null);

    const timer = window.setTimeout(async () => {
      try {
        const svg = await renderMermaidSvg(`qj-mmd-${reactId}-${Date.now()}`, rawText);
        if (!cancelled) {
          setMermaidSvg(svg);
          setMermaidError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setMermaidError(err instanceof Error ? err.message : 'Mermaid 语法解析失败');
          setMermaidSvg(null);
        }
      } finally {
        if (!cancelled) {
          setMermaidLoading(false);
        }
      }
    }, 160);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [language, mode, rawText, reactId, isGenerating]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleDownload = () => {
    let content = rawText;
    let filename = 'qjchat-preview.html';
    let mime = 'text/html;charset=utf-8';

    if (language === 'svg') {
      filename = 'qjchat-preview.svg';
      mime = 'image/svg+xml;charset=utf-8';
    } else if (language === 'mermaid') {
      if (mermaidSvg && mode === 'preview') {
        content = mermaidSvg;
        filename = 'qjchat-diagram.svg';
        mime = 'image/svg+xml;charset=utf-8';
      } else {
        filename = 'qjchat-diagram.mmd';
        mime = 'text/plain;charset=utf-8';
      }
    } else if (isInteractive) {
      filename = 'qjchat-interactive-widget.html';
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Hide raw code stream by default while generating (unless user opted in or clicked "查看源码")
  if (isGenerating && !showCodeWhileGenerating && !peekCode) {
    const label =
      language === 'svg'
        ? `正在生成画面 · ${elapsedSec}s`
        : language === 'mermaid'
          ? `正在绘制图表 · ${elapsedSec}s`
          : `正在构建互动图解 · ${elapsedSec}s`;
    return (
      <div className="my-3 rounded-2xl bg-[#F4F1EB] border border-[#E6E0D6] px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="qj-breathe inline-block w-2 h-2 rounded-full bg-[#2D2A26] shrink-0" />
          <span className="text-xs font-medium text-[#2D2A26] tabular-nums truncate">{label}</span>
        </div>
        <button
          type="button"
          onClick={() => setPeekCode(true)}
          className="px-2.5 py-1 rounded-lg text-[11px] text-[#6E6961] hover:text-[#2D2A26] hover:bg-[#E6E0D6]/70 transition-colors shrink-0 cursor-pointer"
        >
          查看源码
        </button>
      </div>
    );
  }

  // If streaming & user explicitly enabled live code or clicked "查看源码"
  if (isGenerating) {
    return (
      <div className="my-3 rounded-2xl bg-[#F3F0EA] border border-[#E6E0D6] overflow-hidden max-w-full">
        <div className="flex items-center justify-between px-3 py-1.5 border-b border-[#E6E0D6] text-xs text-[#6E6961]">
          <span className="inline-flex items-center gap-2">
            <span className="qj-breathe inline-block w-1.5 h-1.5 rounded-full bg-[#2D2A26]" />
            <span>正在生成 {language} · {elapsedSec}s</span>
          </span>
          {peekCode && !showCodeWhileGenerating && (
            <button
              type="button"
              onClick={() => setPeekCode(false)}
              className="px-2 py-0.5 rounded-md text-[11px] hover:bg-[#E6E0D6]/70 cursor-pointer"
            >
              隐藏源码
            </button>
          )}
        </div>
        <div className="overflow-x-auto max-h-[300px] overflow-y-auto p-3.5 text-[12px] leading-relaxed font-mono">
          <pre className="m-0 bg-transparent">{codeChildren}</pre>
        </div>
      </div>
    );
  }

  const renderPreviewSurface = (isFull: boolean) => {
    if (language === 'mermaid') {
      if (mermaidLoading && !mermaidSvg) {
        return (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#6E6961] bg-[#FAF8F5]">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>正在渲染图表…</span>
          </div>
        );
      }
      if (mermaidError) {
        return (
          <div className="bg-[#FAF8F5]">
            <div className="px-3.5 py-2 bg-[#B07D2B]/10 border-b border-[#B07D2B]/20 text-xs text-[#8A5F1B] flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                <AlertTriangle className="w-3.5 h-3.5 text-[#B07D2B] shrink-0" />
                <span className="truncate">图表语法暂无法渲染，已回退显示源码</span>
              </span>
              <button
                type="button"
                onClick={() => setMode('code')}
                className="text-[11px] underline shrink-0 cursor-pointer"
              >
                切回源码
              </button>
            </div>
            <div className="overflow-x-auto p-3.5 text-[13px] leading-relaxed font-mono bg-[#F3F0EA]">
              <pre className="m-0 bg-transparent">{codeChildren}</pre>
            </div>
          </div>
        );
      }
      return (
        <div
          className={`w-full overflow-x-auto bg-[#FAF8F5] flex items-center justify-center p-4 ${
            isFull ? 'min-h-[70vh]' : 'min-h-[140px]'
          }`}
        >
          <div
            className="qj-mermaid-svg max-w-full [&>svg]:max-w-full [&>svg]:h-auto"
            dangerouslySetInnerHTML={{ __html: mermaidSvg || '' }}
          />
        </div>
      );
    }

    // Strict sandbox iframe: allow-scripts ONLY (no allow-same-origin, no cookies/storage access)
    const effectiveLang = language === 'svg' ? 'svg' : language;
    const openCount = (rawText.match(/<script\b/gi) || []).length;
    const closeCount = (rawText.match(/<\/script>/gi) || []).length;
    if (openCount > closeCount) {
      return (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#6E6961] bg-[#FAF8F5]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>正在构建互动图解…</span>
        </div>
      );
    }

    if (!isFull && !isNearViewport && !forceAwake) {
      return (
        <div
          style={{ height: `${Math.max(120, iframeHeight)}px` }}
          className="w-full bg-[#F7F4EE] flex flex-col items-center justify-center gap-2 text-xs text-[#6E6961] px-4 text-center"
        >
          <span>该{isInteractive ? '互动图解' : '预览'}已自动休眠以保持长对话流畅</span>
          <button
            type="button"
            onClick={() => setForceAwake(true)}
            className="px-3 py-1 rounded-full bg-[#FFFFFF] border border-[#E6E0D6] hover:bg-[#EFECE6] text-[#24221F] text-[11px] font-medium cursor-pointer"
          >
            立即唤醒
          </button>
        </div>
      );
    }

    return (
      <iframe
        key={resetKey}
        ref={isFull ? undefined : iframeRef}
        title={isInteractive ? 'qjchat-interactive-widget' : `qjchat-${language}-preview`}
        sandbox="allow-scripts"
        scrolling={isFull ? 'yes' : 'no'}
        srcDoc={buildSandboxSrcDoc(effectiveLang, debouncedHtml || rawText, widgetId)}
        style={isFull ? undefined : { height: `${iframeHeight}px`, overflow: 'hidden' }}
        className={`w-full border-0 bg-[#FAF8F5] block transition-[height] duration-150 ${
          isFull ? 'h-[82vh]' : ''
        }`}
      />
    );
  };

  return (
    <>
      <div
        ref={containerRef}
        className="my-3 rounded-2xl bg-[#FAF8F5] border border-[#E6E0D6] overflow-hidden max-w-full"
      >
        {/* Quiet, minimal top toolbar */}
        <div
          data-qj-ui="true"
          className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#F4F1EB]/75 border-b border-[#E6E0D6]/80 text-[11px] text-[#6E6961]"
        >
          <div className="inline-flex items-center bg-[#EAE5DC]/90 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setMode('preview')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium transition-colors cursor-pointer ${
                mode === 'preview'
                  ? 'bg-[#FFFFFF] text-[#2D2A26] shadow-2xs'
                  : 'text-[#6E6961] hover:text-[#2D2A26]'
              }`}
            >
              <Eye className="w-3 h-3" />
              <span>预览</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('code')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium transition-colors cursor-pointer ${
                mode === 'code'
                  ? 'bg-[#FFFFFF] text-[#2D2A26] shadow-2xs'
                  : 'text-[#6E6961] hover:text-[#2D2A26]'
              }`}
            >
              <Code2 className="w-3 h-3" />
              <span>源码</span>
            </button>
          </div>

          <div className="flex items-center gap-0.5">
            {isInteractive && mode === 'preview' && (
              <button
                type="button"
                onClick={() => setResetKey((k) => k + 1)}
                title="重置"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md hover:bg-[#E6E0D6]/70 text-[#6E6961] hover:text-[#2D2A26] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span className="hidden sm:inline">重置</span>
              </button>
            )}
            {mode === 'preview' && (
              <button
                type="button"
                onClick={() => setFullscreen(true)}
                title="全屏"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md hover:bg-[#E6E0D6]/70 text-[#6E6961] hover:text-[#2D2A26] cursor-pointer"
              >
                <Maximize2 className="w-3 h-3" />
                <span className="hidden sm:inline">全屏</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownload}
              title="下载文件"
              aria-label="下载文件"
              className="p-1 rounded-md hover:bg-[#E6E0D6]/70 text-[#6E6961] hover:text-[#2D2A26] cursor-pointer"
            >
              <Download className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={handleCopy}
              title="复制源码"
              aria-label="复制源码"
              className="p-1 rounded-md hover:bg-[#E6E0D6]/70 text-[#6E6961] hover:text-[#2D2A26] cursor-pointer"
            >
              {copied ? <Check className="w-3 h-3 text-[#2E7D5B]" /> : <Copy className="w-3 h-3" />}
            </button>
          </div>
        </div>

        {/* Body */}
        {mode === 'code' ? (
          <div className="overflow-x-auto p-3.5 text-[13px] leading-relaxed font-mono bg-[#F3F0EA]">
            <pre className="m-0 bg-transparent">{codeChildren}</pre>
          </div>
        ) : (
          renderPreviewSurface(false)
        )}
      </div>

      {/* Fullscreen Modal */}
      {fullscreen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#24221F]/45 backdrop-blur-[2px] p-3 sm:p-6"
          onClick={() => setFullscreen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-6xl max-h-[92vh] bg-[#FAF8F5] border border-[#E6E0D6] rounded-2xl shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E6E0D6] bg-[#F4F1EB]">
              <span className="text-xs font-medium text-[#2D2A26]">
                {isInteractive ? '互动图解 · 全屏' : `${language.toUpperCase()} 预览`}
              </span>
              <div className="flex items-center gap-1.5">
                {isInteractive && (
                  <button
                    type="button"
                    onClick={() => setResetKey((k) => k + 1)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs text-[#6E6961] hover:text-[#2D2A26] hover:bg-[#E6E0D6]/70 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>重置</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs text-[#6E6961] hover:text-[#2D2A26] hover:bg-[#E6E0D6]/70 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>下载</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFullscreen(false)}
                  aria-label="退出全屏"
                  className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#2D2A26] hover:bg-[#E6E0D6]/70 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-[#FAF8F5]">{renderPreviewSurface(true)}</div>
          </div>
        </div>
      )}
    </>
  );
};
