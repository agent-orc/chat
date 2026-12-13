import { InjectionToken } from '@angular/core';
import type { MermaidApi, MermaidLoader } from './mermaid-diagram';

/**
 * Host seam: how `<cac-markdown>` loads Mermaid for ```mermaid fences.
 *
 * The default imports the `mermaid` package dynamically, so bundlers split it
 * into its own chunk that is fetched only when a rendered message contains a
 * diagram. Provide `() => Promise.resolve(null)` to keep diagrams as source
 * (for example under a CSP that forbids Mermaid's inline styles), or a custom
 * loader to serve Mermaid from elsewhere.
 */
export const CAC_MERMAID_LOADER = new InjectionToken<MermaidLoader>('CAC_MERMAID_LOADER', {
  providedIn: 'root',
  factory: (): MermaidLoader => loadMermaidPackage,
});

/** Default loader: dynamic import of the `mermaid` package. */
export function loadMermaidPackage(): Promise<MermaidApi | null> {
  return import('mermaid').then((module) => module.default as unknown as MermaidApi);
}
