export interface MappedRange {
  start: number;
  end: number;
  text: string;
}

export interface HighlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function normalizeForMatch(input: string): { norm: string; toOrig: number[] } {
  let norm = '';
  const toOrig: number[] = [];
  let inSpace = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      if (!inSpace && norm.length > 0) {
        norm += ' ';
        toOrig.push(i);
        inSpace = true;
      }
    } else {
      norm += ch;
      toOrig.push(i);
      inSpace = false;
    }
  }
  if (norm.endsWith(' ')) {
    norm = norm.slice(0, -1);
    toOrig.pop();
  }
  return { norm, toOrig };
}

/**
 * Strips common Markdown syntax while recording each emitted plain character's
 * exact index in the original Markdown source string.
 */
function buildMarkdownPlainMap(markdown: string): { plain: string; srcIdx: number[] } {
  let plain = '';
  const srcIdx: number[] = [];
  const len = markdown.length;
  let i = 0;
  let atLineStart = true;
  let inFencedCode = false;

  const pushChar = (idx: number) => {
    plain += markdown[idx];
    srcIdx.push(idx);
  };

  while (i < len) {
    const ch = markdown[i];

    if (atLineStart) {
      // Skip leading indentation
      let j = i;
      while (j < len && (markdown[j] === ' ' || markdown[j] === '\t')) j += 1;

      // Fenced code block delimiter line
      if (markdown.startsWith('```', j)) {
        inFencedCode = !inFencedCode;
        const nl = markdown.indexOf('\n', j);
        if (nl === -1) break;
        i = nl + 1;
        continue;
      }

      if (!inFencedCode) {
        // Heading prefix: # .. ######
        const headingMatch = markdown.slice(j).match(/^#{1,6}[ \t]+/);
        if (headingMatch) {
          i = j + headingMatch[0].length;
          atLineStart = false;
          continue;
        }
        // Blockquote prefix
        if (markdown[j] === '>') {
          i = j + 1;
          if (markdown[i] === ' ') i += 1;
          continue;
        }
        // List prefix
        const listMatch = markdown.slice(j).match(/^(?:[-*+][ \t]+|\d+\.[ \t]+)/);
        if (listMatch) {
          i = j + listMatch[0].length;
          atLineStart = false;
          continue;
        }
      }
      atLineStart = false;
    }

    if (ch === '\n') {
      pushChar(i);
      i += 1;
      atLineStart = true;
      continue;
    }

    if (inFencedCode) {
      pushChar(i);
      i += 1;
      continue;
    }

    // Escaped character
    if (ch === '\\' && i + 1 < len && /[\\`*_{}[\]()#+\-.!|]/.test(markdown[i + 1])) {
      pushChar(i + 1);
      i += 2;
      continue;
    }

    // Images ![alt](url) -> skip
    if (ch === '!' && markdown[i + 1] === '[') {
      const closeBracket = markdown.indexOf(']', i + 2);
      if (closeBracket !== -1 && markdown[closeBracket + 1] === '(') {
        const closeParen = markdown.indexOf(')', closeBracket + 2);
        if (closeParen !== -1) {
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Links [label](url) -> emit label
    if (ch === '[') {
      const closeBracket = markdown.indexOf(']', i + 1);
      if (closeBracket !== -1 && markdown[closeBracket + 1] === '(') {
        const closeParen = markdown.indexOf(')', closeBracket + 2);
        if (closeParen !== -1 && !markdown.slice(i + 1, closeBracket).includes('\n')) {
          for (let k = i + 1; k < closeBracket; k += 1) {
            if (markdown.startsWith('**', k) || markdown.startsWith('__', k) || markdown.startsWith('~~', k)) {
              k += 1;
              continue;
            }
            if (markdown[k] === '`') continue;
            pushChar(k);
          }
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Two-char inline markers: **, __, ~~
    if (markdown.startsWith('**', i) || markdown.startsWith('__', i) || markdown.startsWith('~~', i)) {
      i += 2;
      continue;
    }

    // Single-char inline markers: `, *, _
    if (ch === '`' || ch === '*') {
      i += 1;
      continue;
    }
    if (ch === '_' && (i === 0 || !/\w/.test(markdown[i - 1]) || i + 1 >= len || !/\w/.test(markdown[i + 1]))) {
      i += 1;
      continue;
    }

    // Table pipe separator -> space
    if (ch === '|') {
      plain += ' ';
      srcIdx.push(i);
      i += 1;
      continue;
    }

    pushChar(i);
    i += 1;
  }

  return { plain, srcIdx };
}

function commonSuffixLen(a: string, b: string): number {
  let n = 0;
  const max = Math.min(a.length, b.length);
  while (n < max && a[a.length - 1 - n] === b[b.length - 1 - n]) n += 1;
  return n;
}

function commonPrefixLen(a: string, b: string): number {
  let n = 0;
  const max = Math.min(a.length, b.length);
  while (n < max && a[n] === b[n]) n += 1;
  return n;
}

function countOccurrences(str: string, sub: string): number {
  if (!sub) return 0;
  let count = 0;
  let pos = 0;
  while ((pos = str.indexOf(sub, pos)) !== -1) {
    count += 1;
    pos += sub.length;
  }
  return count;
}

/**
 * Expands [start, end) outward so wrapping or unbalanced inline Markdown
 * markers (**, __, ~~, `) stay intact instead of leaving orphan symbols.
 */
function expandToBalancedMarkdown(markdown: string, start: number, end: number): [number, number] {
  let s = start;
  let e = end;

  // Include directly wrapping double delimiters
  for (const delim of ['**', '__', '~~']) {
    if (markdown.slice(s - 2, s) === delim && markdown.slice(e, e + 2) === delim) {
      s -= 2;
      e += 2;
    }
  }
  // Include directly wrapping backtick or single asterisk
  for (const delim of ['`', '*']) {
    if (
      s > 0 &&
      e < markdown.length &&
      markdown[s - 1] === delim &&
      markdown[e] === delim &&
      markdown[s - 2] !== delim &&
      markdown[e + 1] !== delim
    ) {
      s -= 1;
      e += 1;
    }
  }

  // If slice has an odd count of `**` or `` ` ``, expand to nearest closing/opening token on same paragraph
  const paraStart = Math.max(0, markdown.lastIndexOf('\n\n', s - 1) + (markdown.lastIndexOf('\n\n', s - 1) === -1 ? 1 : 2));
  const nextDoubleNl = markdown.indexOf('\n\n', e);
  const paraEnd = nextDoubleNl === -1 ? markdown.length : nextDoubleNl;

  for (const delim of ['**', '__', '~~', '`']) {
    const slice = markdown.slice(s, e);
    if (countOccurrences(slice, delim) % 2 === 1) {
      const before = markdown.slice(paraStart, s);
      const after = markdown.slice(e, paraEnd);
      const openInBefore = before.lastIndexOf(delim);
      const closeInAfter = after.indexOf(delim);
      if (countOccurrences(before, delim) % 2 === 1 && openInBefore !== -1) {
        s = paraStart + openInBefore;
      } else if (closeInAfter !== -1) {
        e = e + closeInAfter + delim.length;
      }
    }
  }

  return [s, e];
}

/**
 * Maps a user's selection in the rendered Markdown preview (selected plain text
 * plus optional surrounding plain text anchors) back to the exact character
 * range inside the underlying Markdown source.
 */
export function mapPreviewSelectionToMarkdown(
  markdown: string,
  selectedText: string,
  beforeAnchor = '',
  afterAnchor = '',
): MappedRange | null {
  if (!markdown || !selectedText.trim()) return null;

  const { plain, srcIdx } = buildMarkdownPlainMap(markdown);
  const { norm: normPlain, toOrig } = normalizeForMatch(plain);
  const { norm: normSel } = normalizeForMatch(selectedText);
  if (!normSel) return null;

  const normBefore = normalizeForMatch(beforeAnchor).norm;
  const normAfter = normalizeForMatch(afterAnchor).norm;

  const findBestMatch = (needle: string): number => {
    const hits: number[] = [];
    let pos = 0;
    while ((pos = normPlain.indexOf(needle, pos)) !== -1) {
      hits.push(pos);
      pos += 1;
    }
    if (hits.length === 0) return -1;
    if (hits.length === 1) return hits[0];

    let bestPos = hits[0];
    let bestScore = -1;
    for (const hit of hits) {
      const leftCtx = normPlain.slice(Math.max(0, hit - 48), hit);
      const rightCtx = normPlain.slice(hit + needle.length, hit + needle.length + 48);
      const score = commonSuffixLen(leftCtx, normBefore) + commonPrefixLen(rightCtx, normAfter);
      if (score > bestScore) {
        bestScore = score;
        bestPos = hit;
      }
    }
    return bestPos;
  };

  let matchStart = findBestMatch(normSel);
  let matchEnd = matchStart !== -1 ? matchStart + normSel.length : -1;

  // Fallback for selections crossing complex elements (e.g. KaTeX): match head + tail tokens
  if (matchStart === -1 && normSel.length >= 10) {
    const probeLen = Math.min(14, Math.floor(normSel.length / 2));
    const head = normSel.slice(0, probeLen);
    const tail = normSel.slice(-probeLen);
    const hPos = findBestMatch(head);
    if (hPos !== -1) {
      const tPos = normPlain.indexOf(tail, hPos + head.length);
      if (tPos !== -1 && tPos - hPos <= normSel.length * 3) {
        matchStart = hPos;
        matchEnd = tPos + tail.length;
      }
    }
  }

  // Fallback: match the longest contiguous non-space chunk inside normSel and snap to line/sentence
  if (matchStart === -1) {
    const parts = normSel.split(' ').filter((p) => p.length >= 3).sort((a, b) => b.length - a.length);
    for (const part of parts) {
      const pPos = findBestMatch(part);
      if (pPos !== -1) {
        const plainStart = toOrig[pPos];
        const sIdx = srcIdx[plainStart];
        const lineStart = markdown.lastIndexOf('\n', sIdx) + 1;
        const nextNl = markdown.indexOf('\n', sIdx);
        const lineEnd = nextNl === -1 ? markdown.length : nextNl;
        return { start: lineStart, end: lineEnd, text: markdown.slice(lineStart, lineEnd) };
      }
    }
    return null;
  }

  const plainStart = toOrig[matchStart];
  const plainEndLast = toOrig[matchEnd - 1];
  if (plainStart === undefined || plainEndLast === undefined) return null;

  const rawStart = srcIdx[plainStart];
  const rawEnd = (srcIdx[plainEndLast] ?? markdown.length - 1) + 1;
  const [start, end] = expandToBalancedMarkdown(markdown, rawStart, rawEnd);
  return { start, end, text: markdown.slice(start, end) };
}

/**
 * Computes overlay highlight rectangles relative to `container` for a live DOM Range.
 */
export function getRelativeRangeRects(range: Range, container: HTMLElement): HighlightRect[] {
  const containerRect = container.getBoundingClientRect();
  const rawRects = Array.from(range.getClientRects());
  const out: HighlightRect[] = [];
  for (const r of rawRects) {
    if (r.width < 1 || r.height < 1) continue;
    out.push({
      top: r.top - containerRect.top,
      left: r.left - containerRect.left,
      width: r.width,
      height: r.height,
    });
  }
  return out;
}

/**
 * Collects surrounding plain text anchors immediately before/after a DOM Range
 * inside `container` to disambiguate duplicate selections.
 */
export function getSelectionAnchors(
  range: Range,
  container: HTMLElement,
  anchorLen = 40,
): { before: string; after: string } {
  try {
    const beforeRange = document.createRange();
    beforeRange.setStart(container, 0);
    beforeRange.setEnd(range.startContainer, range.startOffset);
    const before = beforeRange.toString().slice(-anchorLen);

    const afterRange = document.createRange();
    afterRange.setStart(range.endContainer, range.endOffset);
    afterRange.setEnd(container, container.childNodes.length);
    const after = afterRange.toString().slice(0, anchorLen);

    return { before, after };
  } catch {
    return { before: '', after: '' };
  }
}

/**
 * Finds a plain text snippet (derived from a Markdown source slice) inside the
 * rendered preview DOM container and returns its relative overlay rectangles.
 * Used to keep highlights aligned across re-renders and container resizes.
 */
export function findPreviewRectsForMarkdownSlice(
  container: HTMLElement,
  markdown: string,
  start: number,
  end: number,
): HighlightRect[] {
  const slice = markdown.slice(start, end);
  const { plain: targetPlain } = buildMarkdownPlainMap(slice);
  const { norm: normTarget } = normalizeForMatch(targetPlain);
  if (!normTarget) return [];

  const beforePlain = buildMarkdownPlainMap(markdown.slice(Math.max(0, start - 60), start)).plain;
  const afterPlain = buildMarkdownPlainMap(markdown.slice(end, Math.min(markdown.length, end + 60))).plain;
  const normBefore = normalizeForMatch(beforePlain).norm;
  const normAfter = normalizeForMatch(afterPlain).norm;

  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest('[data-qj-ui="true"], button, iframe, script, style, .katex-mathml')) {
        return NodeFilter.FILTER_REJECT;
      }
      return node.nodeValue && node.nodeValue.length > 0
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP;
    },
  });

  const nodes: Array<{ node: Text; offset: number }> = [];
  let flat = '';
  let current = walker.nextNode();
  while (current) {
    const t = current as Text;
    const val = t.nodeValue || '';
    for (let k = 0; k < val.length; k += 1) {
      flat += val[k];
      nodes.push({ node: t, offset: k });
    }
    current = walker.nextNode();
  }

  const { norm: normFlat, toOrig } = normalizeForMatch(flat);
  const hits: number[] = [];
  let pos = 0;
  while ((pos = normFlat.indexOf(normTarget, pos)) !== -1) {
    hits.push(pos);
    pos += 1;
  }
  if (hits.length === 0) return [];

  let best = hits[0];
  let bestScore = -1;
  for (const hit of hits) {
    const leftCtx = normFlat.slice(Math.max(0, hit - 48), hit);
    const rightCtx = normFlat.slice(hit + normTarget.length, hit + normTarget.length + 48);
    const score = commonSuffixLen(leftCtx, normBefore) + commonPrefixLen(rightCtx, normAfter);
    if (score > bestScore) {
      bestScore = score;
      best = hit;
    }
  }

  const startEntry = nodes[toOrig[best]];
  const endEntry = nodes[toOrig[best + normTarget.length - 1]];
  if (!startEntry || !endEntry) return [];

  try {
    const r = document.createRange();
    r.setStart(startEntry.node, startEntry.offset);
    r.setEnd(endEntry.node, endEntry.offset + 1);
    return getRelativeRangeRects(r, container);
  } catch {
    return [];
  }
}
