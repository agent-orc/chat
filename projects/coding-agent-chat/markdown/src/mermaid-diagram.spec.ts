import { describe, expect, it, vi } from 'vitest';

import { markdownToHtml } from './markdown-utils';
import {
  isDarkColor,
  mermaidDiagramType,
  mermaidThemeVariables,
  renderMermaidBlocks,
  type MermaidApi,
} from './mermaid-diagram';

const SOURCE =
  'flowchart LR\n  A[Start] --> B{Ok?}\n  B --> C[Done]\n  C --> D\n  D --> E\n  E --> F';

function mount(markdown: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = markdownToHtml(markdown, { codeLineNumbers: true });
  document.body.append(host);
  return host;
}

function fakeMermaid(overrides: Partial<MermaidApi> = {}): MermaidApi & {
  initialize: ReturnType<typeof vi.fn>;
  render: ReturnType<typeof vi.fn>;
} {
  return {
    initialize: vi.fn(),
    render: vi.fn(async (id: string) => ({ svg: `<svg id="${id}"><text>ok</text></svg>` })),
    ...overrides,
  } as never;
}

describe('mermaid fences', () => {
  it('render as plain source even with line numbers, so the text is the diagram source', () => {
    const host = mount('```mermaid\n' + SOURCE + '\n```');
    const pre = host.querySelector('pre[data-lang="mermaid"]')!;
    expect(pre.querySelector('.md-code-num')).toBeNull();
    expect(pre.textContent).toBe(SOURCE);
    host.remove();
  });

  it('loads Mermaid lazily, renders an accessible diagram and keeps the source', async () => {
    const host = mount('Intro\n\n```mermaid\n' + SOURCE + '\n```');
    const mermaid = fakeMermaid();
    const loader = vi.fn(async () => mermaid);

    expect(await renderMermaidBlocks(host, loader)).toBe(1);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(mermaid.render).toHaveBeenCalledWith(expect.stringMatching(/^cac-mermaid-/), SOURCE);
    const config = mermaid.initialize.mock.calls[0][0] as Record<string, unknown>;
    expect(config['securityLevel']).toBe('strict');
    expect(config['startOnLoad']).toBe(false);
    expect(String(config['themeCSS'])).toContain('var(--studio-fg)');

    const figure = host.querySelector('figure.cac-mermaid')!;
    const diagram = figure.querySelector('[role="img"]')!;
    expect(diagram.getAttribute('aria-label')).toBe('Mermaid flowchart diagram');
    expect(diagram.querySelector('svg')).not.toBeNull();
    const details = figure.querySelector('details.cac-mermaid__source')!;
    expect(details.querySelector('summary')?.textContent).toBe('Diagram source');
    expect(details.querySelector('pre')?.textContent).toBe(SOURCE);

    // Already-rendered blocks are not rendered twice.
    expect(await renderMermaidBlocks(host, loader)).toBe(0);
    expect(mermaid.render).toHaveBeenCalledTimes(1);
    host.remove();
  });

  it('never calls the loader for markdown without a diagram', async () => {
    const host = mount('```ts\nconst a = 1;\n```');
    const loader = vi.fn(async () => fakeMermaid());
    expect(await renderMermaidBlocks(host, loader)).toBe(0);
    expect(loader).not.toHaveBeenCalled();
    host.remove();
  });

  it('keeps the source as fallback when a diagram fails', async () => {
    const host = mount('```mermaid\nnot a diagram\n```');
    const mermaid = fakeMermaid({
      render: vi.fn(async () => {
        throw new Error('Parse error');
      }),
    });
    expect(await renderMermaidBlocks(host, async () => mermaid)).toBe(0);
    const pre = host.querySelector('pre[data-lang="mermaid"]')!;
    expect(pre.getAttribute('data-mermaid-state')).toBe('error');
    expect(pre.textContent).toBe('not a diagram');
    expect(host.querySelector('figure')).toBeNull();
    host.remove();
  });

  it('keeps the source and retries later when Mermaid is unavailable', async () => {
    const host = mount('```mermaid\n' + SOURCE + '\n```');
    const failing = vi.fn(async () => {
      throw new Error('chunk failed');
    });
    expect(await renderMermaidBlocks(host, failing)).toBe(0);
    const pre = host.querySelector('pre[data-lang="mermaid"]')!;
    expect(pre.hasAttribute('data-mermaid-state')).toBe(false);

    expect(await renderMermaidBlocks(host, async () => null)).toBe(0);
    expect(await renderMermaidBlocks(host, async () => fakeMermaid())).toBe(1);
    host.remove();
  });
});

describe('mermaid theme', () => {
  it('seeds Mermaid theme variables from the CSS custom properties', () => {
    const values: Record<string, string> = {
      '--studio-bg-elevated': '#1e1e2e',
      '--studio-fg': ' #e2e8f0',
      '--font-ui': 'Inter, sans-serif',
    };
    const { variables, darkMode } = mermaidThemeVariables({
      getPropertyValue: (name: string) => values[name] ?? '',
    });
    expect(variables['primaryColor']).toBe('#1e1e2e');
    expect(variables['primaryTextColor']).toBe('#e2e8f0');
    expect(variables['fontFamily']).toBe('Inter, sans-serif');
    expect(variables['lineColor']).toBeUndefined();
    expect(darkMode).toBe(true);
  });

  it('detects light and dark colours', () => {
    expect(isDarkColor('#ffffff')).toBe(false);
    expect(isDarkColor('#0f0f1a')).toBe(true);
    expect(isDarkColor('rgb(250, 250, 250)')).toBe(false);
    expect(isDarkColor('var(--x)')).toBe(false);
  });

  it('names the diagram type from its first keyword', () => {
    expect(mermaidDiagramType('%% comment\n\nsequenceDiagram\n A->>B: hi')).toBe('sequenceDiagram');
    expect(mermaidDiagramType('')).toBe('diagram');
  });
});
