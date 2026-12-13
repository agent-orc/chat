/**
 * Mermaid diagrams for rendered markdown.
 *
 * A ```mermaid fence renders first as its plain source (`<pre data-lang="mermaid">`).
 * After the markdown is in the DOM, {@link renderMermaidBlocks} loads Mermaid
 * lazily (only when a page actually contains a diagram), renders each block to
 * SVG and keeps the source one click away in a "Diagram source" disclosure.
 * When the loader yields nothing or a diagram fails to parse, the source stays
 * as the visible fallback.
 *
 * Colours come from the theme's CSS custom properties: their current values
 * seed Mermaid's theme variables, and the generated SVG references the same
 * `var(--studio-*)` tokens so a later light/dark switch repaints it without a
 * re-render.
 *
 * Pure DOM code without Angular so it stays testable with a fake loader.
 */

/** The part of the Mermaid API the renderer uses. */
export interface MermaidApi {
  initialize(config: Record<string, unknown>): void;
  render(id: string, text: string): Promise<{ svg: string }>;
}

/** Resolves the Mermaid API on first use; resolving `null` disables diagrams. */
export type MermaidLoader = () => Promise<MermaidApi | null>;

/** `data-mermaid-state` values on the source `<pre>` and the rendered figure. */
export type MermaidBlockState = 'loading' | 'rendered' | 'error';

export const MERMAID_STATE_ATTR = 'data-mermaid-state';
const MERMAID_SELECTOR = `pre[data-lang="mermaid"]:not([${MERMAID_STATE_ATTR}])`;

/** CSS custom property → Mermaid theme variable(s) it seeds. */
const THEME_VARIABLE_SOURCES: readonly (readonly [string, readonly string[]])[] = [
  ['--studio-bg-elevated', ['background', 'mainBkg', 'primaryColor', 'nodeBkg']],
  ['--studio-bg-surface', ['secondaryColor', 'tertiaryColor', 'clusterBkg']],
  ['--studio-fg', ['primaryTextColor', 'secondaryTextColor', 'tertiaryTextColor', 'textColor']],
  ['--studio-fg-dim', ['lineColor', 'primaryBorderColor', 'nodeBorder', 'clusterBorder']],
  ['--studio-accent', ['activationBorderColor']],
  ['--font-ui', ['fontFamily']],
];

/**
 * CSS appended to each diagram. It references the theme tokens directly, so
 * the inline SVG follows a theme switch without re-rendering.
 */
export const MERMAID_THEME_CSS = [
  '.node rect, .node circle, .node ellipse, .node polygon, .node path { fill: var(--studio-bg-elevated); stroke: var(--studio-fg-dim); }',
  '.cluster rect { fill: var(--studio-bg-surface); stroke: var(--studio-fg-dim); }',
  '.flowchart-link, .edgePath .path, .messageLine0, .messageLine1, .relation { stroke: var(--studio-fg-dim); }',
  '.arrowheadPath, marker path { fill: var(--studio-fg-dim); stroke: var(--studio-fg-dim); }',
  'text, .label, .nodeLabel, .edgeLabel, .messageText, .actor { fill: var(--studio-fg); color: var(--studio-fg); }',
  '.edgeLabel, .edgeLabel rect, .labelBkg { background-color: var(--studio-bg-elevated); fill: var(--studio-bg-elevated); }',
].join('\n');

/** Mermaid theme variables seeded from the current values of the theme tokens. */
export function mermaidThemeVariables(style: Pick<CSSStyleDeclaration, 'getPropertyValue'>): {
  variables: Record<string, string>;
  darkMode: boolean;
} {
  const variables: Record<string, string> = {};
  for (const [property, targets] of THEME_VARIABLE_SOURCES) {
    const value = style.getPropertyValue(property).trim();
    if (!value) continue;
    for (const target of targets) variables[target] = value;
  }
  const background = variables['background'];
  const darkMode = background ? isDarkColor(background) : false;
  return { variables, darkMode };
}

/** Rough luminance test for `#rgb`, `#rrggbb` and `rgb()/rgba()` colours. */
export function isDarkColor(color: string): boolean {
  const rgb = parseColor(color);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
}

function parseColor(color: string): [number, number, number] | null {
  const value = color.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value);
  if (hex) {
    const digits = hex[1].length === 3 ? [...hex[1]].map((d) => d + d).join('') : hex[1];
    return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16)) as [number, number, number];
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(value);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return null;
}

/** First keyword of the diagram (`flowchart`, `sequenceDiagram`, ...) for its accessible name. */
export function mermaidDiagramType(source: string): string {
  for (const line of source.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('%%') || trimmed === '---') continue;
    return trimmed.split(/\s+/, 1)[0] ?? 'diagram';
  }
  return 'diagram';
}

let mermaidIdCounter = 0;
const loads = new WeakMap<MermaidLoader, Promise<MermaidApi | null>>();

/** Load Mermaid once per loader; a failed load resolves to `null` and is retried next time. */
function loadOnce(loader: MermaidLoader): Promise<MermaidApi | null> {
  let pending = loads.get(loader);
  if (!pending) {
    pending = loader().catch(() => {
      loads.delete(loader);
      return null;
    });
    loads.set(loader, pending);
  }
  return pending;
}

/**
 * Render every unprocessed ```mermaid block below `host`. Resolves with the
 * number of diagrams rendered. Blocks stay as source when Mermaid is
 * unavailable (state removed so a later pass can retry) or the diagram
 * fails (state `error`).
 */
export async function renderMermaidBlocks(
  host: HTMLElement,
  loader: MermaidLoader,
): Promise<number> {
  const blocks = Array.from(host.querySelectorAll<HTMLPreElement>(MERMAID_SELECTOR));
  if (!blocks.length) return 0;
  for (const block of blocks) block.setAttribute(MERMAID_STATE_ATTR, 'loading');

  const mermaid = await loadOnce(loader);
  if (!mermaid) {
    for (const block of blocks) block.removeAttribute(MERMAID_STATE_ATTR);
    return 0;
  }

  const view = host.ownerDocument.defaultView;
  const theme = view
    ? mermaidThemeVariables(view.getComputedStyle(host))
    : { variables: {}, darkMode: false };
  try {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      darkMode: theme.darkMode,
      themeVariables: theme.variables,
      themeCSS: MERMAID_THEME_CSS,
    });
  } catch {
    for (const block of blocks) block.setAttribute(MERMAID_STATE_ATTR, 'error');
    return 0;
  }

  let rendered = 0;
  for (const block of blocks) {
    // A re-render may have replaced the markdown while Mermaid loaded.
    if (!block.isConnected) continue;
    const source = block.textContent ?? '';
    try {
      const { svg } = await mermaid.render(`cac-mermaid-${++mermaidIdCounter}`, source);
      if (!block.isConnected) continue;
      replaceWithDiagram(block, svg, source);
      rendered++;
    } catch {
      block.setAttribute(MERMAID_STATE_ATTR, 'error');
      block.setAttribute('title', 'Diagram could not be rendered; showing its source');
    }
  }
  return rendered;
}

function replaceWithDiagram(block: HTMLPreElement, svg: string, source: string): void {
  const doc = block.ownerDocument;
  const figure = doc.createElement('figure');
  figure.className = 'cac-mermaid';
  figure.setAttribute(MERMAID_STATE_ATTR, 'rendered');

  const diagram = doc.createElement('div');
  diagram.className = 'cac-mermaid__diagram';
  diagram.setAttribute('role', 'img');
  diagram.setAttribute('aria-label', `Mermaid ${mermaidDiagramType(source)} diagram`);
  // Mermaid's strict security level sanitises labels and drops scripts and
  // click handlers before it returns the SVG.
  diagram.innerHTML = svg;

  const details = doc.createElement('details');
  details.className = 'cac-mermaid__source';
  const summary = doc.createElement('summary');
  summary.textContent = 'Diagram source';
  block.setAttribute(MERMAID_STATE_ATTR, 'rendered');
  block.replaceWith(figure);
  details.append(summary, block);
  figure.append(diagram, details);
}
