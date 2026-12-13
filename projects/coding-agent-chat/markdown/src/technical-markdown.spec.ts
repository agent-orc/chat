// Covers the technical-block pre-pass upstreamed from the Studio's
// install-time patch: unfenced CLI diffs and raw markup are fenced before GFM
// parsing, while prose, lists and existing fences stay untouched.
import { describe, expect, it } from 'vitest';
import { markdownToHtml } from './markdown-utils';
import { normalizeAutodetectedLanguage, protectTechnicalMarkdown } from './technical-markdown';

const GIT_DIFF = [
  'diff --git a/src/app.ts b/src/app.ts',
  'index 1111111..2222222 100644',
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -1,2 +1,2 @@',
  ' const a = 1;',
  '-const b = 2;',
  '+const b = 3;',
].join('\n');

describe('protectTechnicalMarkdown', () => {
  it('fences an unfenced git diff and stops at the following prose', () => {
    const out = protectTechnicalMarkdown(`Here is the change:\n\n${GIT_DIFF}\nDone.`);
    expect(out).toBe(`Here is the change:\n\n\`\`\`diff-autodetected\n${GIT_DIFF}\n\`\`\`\nDone.`);
  });

  it('fences a bare unified diff with headers and a hunk', () => {
    const diff = '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new';
    expect(protectTechnicalMarkdown(diff)).toBe('```diff-autodetected\n' + diff + '\n```');
  });

  it('keeps multi-file diffs separated by blank lines in one fence', () => {
    const two = `${GIT_DIFF}\n\n${GIT_DIFF.replaceAll('app.ts', 'b.ts')}`;
    const out = protectTechnicalMarkdown(two);
    expect(out.match(/```diff-autodetected/g)).toHaveLength(1);
    expect(out.endsWith('\n```')).toBe(true);
  });

  it('fences raw block markup up to its closing tag', () => {
    const svg = '<svg viewBox="0 0 10 10">\n  <rect width="10" height="10"/>\n</svg>';
    expect(protectTechnicalMarkdown(`Icon:\n${svg}\nafter`)).toBe(
      'Icon:\n```html-autodetected\n' + svg + '\n```\nafter',
    );
  });

  it('leaves existing fences, prose and Markdown lists byte-for-byte unchanged', () => {
    const source = [
      '```diff',
      GIT_DIFF,
      '```',
      '',
      '- a list item',
      '+ another item',
      '',
      'Inline <div> is prose here.',
      '~~~',
      '<div>inside a tilde fence</div>',
      '~~~',
    ].join('\n');
    expect(protectTechnicalMarkdown(source)).toBe(source);
    expect(protectTechnicalMarkdown('')).toBe('');
  });

  it('lengthens the synthetic fence past backtick runs inside the block', () => {
    const diff = '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-```old\n+````new';
    expect(protectTechnicalMarkdown(diff).startsWith('`````diff-autodetected\n')).toBe(true);
  });

  it('preserves CRLF line endings', () => {
    const out = protectTechnicalMarkdown('intro\r\n--- a/x\r\n+++ b/x\r\n@@ -1 +1 @@\r\n-a\r\n+b');
    expect(out).toBe(
      'intro\r\n```diff-autodetected\r\n--- a/x\r\n+++ b/x\r\n@@ -1 +1 @@\r\n-a\r\n+b\r\n```',
    );
  });

  it('maps the synthetic languages back to highlighter languages', () => {
    expect(normalizeAutodetectedLanguage('diff-autodetected')).toBe('diff');
    expect(normalizeAutodetectedLanguage('html-autodetected')).toBe('html');
    expect(normalizeAutodetectedLanguage('ts')).toBe('ts');
    expect(normalizeAutodetectedLanguage(null)).toBeNull();
  });
});

describe('markdownToHtml with technical blocks', () => {
  it('renders an unfenced diff as a highlighted diff code block, not lists and rules', () => {
    const html = markdownToHtml(`Patch:\n\n${GIT_DIFF}`);
    expect(html).toContain('hljs-addition');
    expect(html).toContain('hljs-deletion');
    expect(html).not.toContain('<hr');
    expect(html).not.toContain('<ul');
    expect(html).not.toContain('autodetected');
  });

  it('renders raw markup as visible highlighted source instead of escaped prose', () => {
    const html = markdownToHtml('<div class="card">\n  <p>Hello</p>\n</div>');
    expect(html).toContain('hljs-tag');
    expect(html).toContain('<pre');
    expect(html).not.toContain('autodetected');
  });
});
