/*
 * Public API surface of coding-agent-chat/artifacts
 *
 * Artifacts next to the conversation: `<cac-artifact-panel>` (list, version
 * chips, side-by-side compare, host header actions, click comments into the
 * composer) and `<cac-artifact-workspace>` (conversation and panel side by
 * side, tabs below 700 px). The library never renders artifact HTML: the
 * host fills the `cacArtifactContent` template, for example with its own
 * sandboxed frame. The model and pure helpers live in
 * `coding-agent-chat/core`.
 */

export * from './artifact-content.directive';
export * from './artifact-workspace.token';
export * from './artifact-workspace/artifact-workspace.component';
export * from './artifact-panel/artifact-panel.component';
