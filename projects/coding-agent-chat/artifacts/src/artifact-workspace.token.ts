import { InjectionToken } from '@angular/core';

/** What a panel inside `<cac-artifact-workspace>` may ask of the workspace. */
export interface ArtifactWorkspaceHandle {
  /** Bring the conversation into view (switches the tab below 700 px). */
  showConversation(): void;
  /** Bring the artifact panel into view (switches the tab below 700 px). */
  showArtifacts(): void;
}

/**
 * Provided by `<cac-artifact-workspace>` to its projected content, so a
 * panel can reveal the conversation before a click comment focuses the
 * composer. Absent when the panel is used on its own.
 */
export const ARTIFACT_WORKSPACE = new InjectionToken<ArtifactWorkspaceHandle>('ARTIFACT_WORKSPACE');
