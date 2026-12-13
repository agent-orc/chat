/**
 * Fence recognizable CLI diffs and raw HTML/SVG before GFM parsing.
 *
 * Coding-agent CLIs often print unified diffs and raw markup without a code
 * fence. Sent through GFM unchanged, a diff's `+`/`-` lines become lists and
 * `---` lines become rules, and markup collapses into escaped prose. This
 * pre-pass wraps such blocks in a synthetic fence (`diff-autodetected` or
 * `html-autodetected`) that the code renderer maps back to `diff` / `html`.
 *
 * Existing fenced blocks pass through byte-for-byte. Starts deliberately
 * require a git header, a complete unified-diff header, a hunk header with
 * change evidence, or a block-level markup tag at the start of a line, so
 * ordinary prose and Markdown lists are never fenced.
 */
export function protectTechnicalMarkdown(markdown: string): string {
  if (!markdown) return markdown;
  const newline = markdown.includes('\r\n') ? '\r\n' : '\n';
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let activeFence: TechnicalFence | null = null;
  for (let index = 0; index < lines.length;) {
    const line = lines[index];
    if (activeFence) {
      out.push(line);
      if (isFenceClose(line, activeFence)) activeFence = null;
      index++;
      continue;
    }
    const openingFence = fenceOpening(line);
    if (openingFence) {
      activeFence = openingFence;
      out.push(line);
      index++;
      continue;
    }
    if (isUnfencedDiffStart(lines, index)) {
      const end = findUnfencedDiffEnd(lines, index);
      appendFence(out, lines.slice(index, end), DIFF_AUTODETECTED);
      index = end;
      continue;
    }
    const markupRoot = technicalMarkupRoot(lines, index);
    if (markupRoot) {
      const end = findTechnicalMarkupEnd(lines, index, markupRoot);
      appendFence(out, lines.slice(index, end), HTML_AUTODETECTED);
      index = end;
      continue;
    }
    out.push(line);
    index++;
  }
  return out.join(newline);
}

/** Fence info string marking an automatically fenced unified diff. */
export const DIFF_AUTODETECTED = 'diff-autodetected';
/** Fence info string marking automatically fenced raw HTML / SVG markup. */
export const HTML_AUTODETECTED = 'html-autodetected';

/** Map the synthetic fence languages back to the highlighter's language ids. */
export function normalizeAutodetectedLanguage(lang: string | null): string | null {
  if (lang === DIFF_AUTODETECTED) return 'diff';
  if (lang === HTML_AUTODETECTED) return 'html';
  return lang;
}

interface TechnicalFence {
  marker: '`' | '~';
  length: number;
}

function fenceOpening(line: string): TechnicalFence | null {
  const match = /^ {0,3}(`{3,}|~{3,})[^\n]*$/.exec(line);
  if (!match) return null;
  // A backtick fence's info string may not contain backticks (CommonMark).
  if (match[1][0] === '`' && line.slice(line.indexOf(match[1]) + match[1].length).includes('`'))
    return null;
  return { marker: match[1][0] as '`' | '~', length: match[1].length };
}

function isFenceClose(line: string, fence: TechnicalFence): boolean {
  const marker = fence.marker === '~' ? '~' : '`';
  return new RegExp(`^ {0,3}${marker}{${fence.length},}[ \\t]*$`).test(line);
}

function isUnfencedDiffStart(lines: readonly string[], index: number): boolean {
  const line = lines[index] ?? '';
  if (isGitDiffHeader(line)) return true;
  if (
    /^--- (?:\S|$)/.test(line) &&
    /^\+\+\+ (?:\S|$)/.test(lines[index + 1] ?? '') &&
    lines.slice(index + 2, index + 7).some(isUnifiedDiffHunk)
  ) {
    return true;
  }
  if (!isUnifiedDiffHunk(line)) return false;
  return lines.slice(index + 1, index + 7).some((candidate) => /^[ +\-]/.test(candidate));
}

function isGitDiffHeader(line: string): boolean {
  return /^diff --git (?:"[^"]+"|\S+) (?:"[^"]+"|\S+)(?:\s.*)?$/.test(line);
}

function isUnifiedDiffHunk(line: string): boolean {
  return /^@{2,3} .* @{2,3}(?: .*)?$/.test(line);
}

function isDiffMetadata(line: string): boolean {
  return /^(?:index |old mode |new mode |deleted file mode |new file mode |similarity index |dissimilarity index |rename from |rename to |copy from |copy to |--- |\+\+\+ |Binary files |GIT binary patch$|literal \d+$|delta \d+$)/.test(
    line,
  );
}

function findUnfencedDiffEnd(lines: readonly string[], start: number): number {
  let index = start;
  let sawHunk = false;
  while (index < lines.length) {
    const line = lines[index];
    if (isGitDiffHeader(line) || isDiffMetadata(line)) {
      index++;
      continue;
    }
    if (isUnifiedDiffHunk(line)) {
      sawHunk = true;
      index++;
      continue;
    }
    if (sawHunk && /^[ +\-]/.test(line)) {
      index++;
      continue;
    }
    if (sawHunk && /^\\ No newline at end of file$/.test(line)) {
      index++;
      continue;
    }
    if (line === '') {
      // Blank lines between two file sections of one multi-file diff.
      let next = index + 1;
      while (next < lines.length && lines[next] === '') next++;
      if (next < lines.length && isGitDiffHeader(lines[next])) {
        index = next;
        continue;
      }
    }
    break;
  }
  return Math.max(index, start + 1);
}

const MARKUP_ROOT_RE =
  /^<(svg|html|head|body|main|header|footer|section|article|aside|nav|div|table|thead|tbody|tfoot|tr|ul|ol|li|style|script|template|form|figure|picture|details|summary|pre|h[1-6])(?:\s|>|\/)/i;

function technicalMarkupRoot(lines: readonly string[], index: number): string | null {
  const trimmed = (lines[index] ?? '').trimStart();
  if (/^<\?xml\b/i.test(trimmed) && /^<svg\b/i.test((lines[index + 1] ?? '').trimStart()))
    return 'svg';
  if (/^<!doctype\s+html\b/i.test(trimmed)) return 'html';
  const match = MARKUP_ROOT_RE.exec(trimmed);
  return match ? match[1].toLowerCase() : null;
}

function findTechnicalMarkupEnd(lines: readonly string[], start: number, root: string): number {
  const closing = new RegExp(`</${root}\\s*>`, 'i');
  const searchLimit = Math.min(lines.length, start + 500);
  for (let index = start; index < searchLimit; index++) {
    if (closing.test(lines[index])) return index + 1;
  }
  // No closing tag nearby: take the contiguous indented continuation only.
  let end = start + 1;
  while (
    end < lines.length &&
    lines[end] !== '' &&
    (/^\s+</.test(lines[end]) || /^\s{2,}\S/.test(lines[end]))
  ) {
    end++;
  }
  return end;
}

function appendFence(target: string[], source: readonly string[], language: string): void {
  const runs = source.join('\n').match(/`+/g) ?? [];
  const longest = runs.reduce((max, run) => Math.max(max, run.length), 0);
  const fence = '`'.repeat(Math.max(3, longest + 1));
  target.push(fence + language, ...source, fence);
}
