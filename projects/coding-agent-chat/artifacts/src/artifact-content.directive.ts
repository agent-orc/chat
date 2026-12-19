import { Directive, TemplateRef, inject } from '@angular/core';
import type { ArtifactVersion, ChatArtifact } from 'coding-agent-chat/core';

/** Which slot of the panel a content template fills. */
export type ArtifactContentSlot = 'selected' | 'compare';

/** Template context of `cacArtifactContent`: one instance per shown version. */
export interface ArtifactContentContext {
  /** The version to render. */
  $implicit: ArtifactVersion;
  artifact: ChatArtifact;
  version: ArtifactVersion;
  /** `selected` for the chosen version, `compare` for the compared one. */
  slot: ArtifactContentSlot;
}

/**
 * Marks the host's content template inside `<cac-artifact-panel>`. The panel
 * stamps it once per shown version (twice while comparing); the host renders
 * the version there, typically in its own sandboxed frame:
 *
 * ```html
 * <cac-artifact-panel [artifacts]="artifacts">
 *   <ng-template cacArtifactContent let-version let-artifact="artifact">
 *     <my-sandboxed-frame [artifact]="artifact" [version]="version" />
 *   </ng-template>
 * </cac-artifact-panel>
 * ```
 */
@Directive({
  selector: 'ng-template[cacArtifactContent]',
  standalone: true,
})
export class ArtifactContentDirective {
  readonly template = inject<TemplateRef<ArtifactContentContext>>(TemplateRef);

  static ngTemplateContextGuard(
    _dir: ArtifactContentDirective,
    ctx: unknown,
  ): ctx is ArtifactContentContext {
    return true;
  }
}
