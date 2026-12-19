/**
 * Artifacts next to the chat: prototypes, work apps and reports the chat
 * produced, each with its versions. The library shows the list, the version
 * switch, the comparison and the click comments; the host stores the
 * artifacts and renders their content in its own (sandboxed) frame. No
 * Angular, no DOM.
 */
import type { ChatParticipant } from './chat-participant';

/** What an artifact is: a work app, a report or a prototype. */
export type ArtifactKind = 'app' | 'report' | 'prototype';

/** One version of an artifact. */
export interface ArtifactVersion {
  /** Stable id (for example `v3`). */
  id: string;
  /** Visible label of the version chip (for example `v3`). */
  label: string;
  /** ISO timestamp of the version. */
  createdAt: string;
}

/** An artifact with its versions, oldest first. */
export interface ChatArtifact {
  id: string;
  name: string;
  kind: ArtifactKind;
  /** Who made the artifact (a person or a team member). */
  owner: ChatParticipant;
  /** Versions ordered oldest first; the last one is the newest. */
  versions: readonly ArtifactVersion[];
}

/**
 * A reference to an element inside the host's artifact frame, posted by the
 * frame when the user clicks an element to comment on it. At least one of
 * `dataRef`, `selector` or `label` is set.
 */
export interface ArtifactElementRef {
  /** Value of the element's `data-ref` attribute, when it has one. */
  dataRef?: string;
  /** CSS selector of the element, when the frame computed one. */
  selector?: string;
  /** Human label of the element (its text or accessible name). */
  label: string;
  /** Artifact the element belongs to; defaults to the active artifact. */
  artifactId?: string;
  /** Version the element belongs to; defaults to the active version. */
  versionId?: string;
}

/** A host-provided action in the panel header (for example `Take into docs`). */
export interface ArtifactPanelAction {
  id: string;
  label: string;
  /** Tooltip and accessible description. */
  title?: string;
  disabled?: boolean;
}

/** Emitted when the user picks an artifact in the list. */
export interface ArtifactSelected {
  artifactId: string;
}

/** Emitted when the user picks the shown version of an artifact. */
export interface ArtifactVersionSelected {
  artifactId: string;
  versionId: string;
}

/** Emitted when comparison changes; `versionId` null means comparison is off. */
export interface ArtifactCompareSelected {
  artifactId: string;
  versionId: string | null;
}

/** Emitted when a click comment went into the composer. */
export interface ArtifactCommentRequested {
  artifactId: string;
  versionId: string;
  ref: ArtifactElementRef;
  /** The line put into the composer, `Comment on <label>: `. */
  text: string;
}

/** Emitted when the user invokes a host header action. */
export interface ArtifactActionInvoked {
  actionId: string;
  artifactId: string;
  versionId: string | null;
}

/**
 * Where a click comment goes: anything that can add a prefilled line to a
 * composer draft and focus it. `<cac-chat>` implements it.
 */
export interface ArtifactCommentTarget {
  insertDraftLine(line: string): void;
}

/** The resolved selection of the panel. */
export interface ArtifactSelection {
  artifact: ChatArtifact | null;
  version: ArtifactVersion | null;
  /** Version shown side by side with {@link version}; null when not comparing. */
  compare: ArtifactVersion | null;
}

/** Requested ids; null or unknown ids fall back to the defaults. */
export interface ArtifactSelectionRequest {
  artifactId?: string | null;
  versionId?: string | null;
  compareVersionId?: string | null;
}

/** Widest workspace (px) at which the panel is a tab next to the conversation. */
export const ARTIFACT_WORKSPACE_TABS_MAX_WIDTH = 699;

/** How the workspace places conversation and panel. */
export type ArtifactWorkspaceLayout = 'split' | 'tabs';

/** Longest element label put into a comment line. */
export const ARTIFACT_COMMENT_LABEL_MAX = 80;

const KIND_LABELS: Record<ArtifactKind, string> = {
  app: 'App',
  report: 'Report',
  prototype: 'Prototype',
};

/** Visible label of an artifact kind; unknown kinds read `Artifact`. */
export function artifactKindLabel(kind: ArtifactKind | string): string {
  return (KIND_LABELS as Record<string, string>)[kind] ?? 'Artifact';
}

/** The newest version of an artifact, or null when it has none. */
export function newestArtifactVersion(artifact: ChatArtifact): ArtifactVersion | null {
  const versions = artifact.versions ?? [];
  return versions.length > 0 ? versions[versions.length - 1] : null;
}

/**
 * The version offered for comparison with `versionId`: the one before it, or
 * the one after it when `versionId` is the oldest. Null with fewer than two
 * versions.
 */
export function defaultCompareVersion(
  artifact: ChatArtifact,
  versionId: string,
): ArtifactVersion | null {
  const versions = artifact.versions ?? [];
  if (versions.length < 2) return null;
  const index = versions.findIndex((v) => v.id === versionId);
  if (index < 0) return versions[versions.length - 2];
  return index > 0 ? versions[index - 1] : versions[1];
}

/**
 * Resolve requested ids against the artifact list. An unknown or missing
 * artifact id selects the first artifact; an unknown or missing version id
 * selects the newest version; a compare id that is unknown or equal to the
 * active version turns comparison off.
 */
export function resolveArtifactSelection(
  artifacts: readonly ChatArtifact[],
  request: ArtifactSelectionRequest,
): ArtifactSelection {
  const artifact = artifacts.find((a) => a.id === request.artifactId) ?? artifacts[0] ?? null;
  if (!artifact) return { artifact: null, version: null, compare: null };
  const versions = artifact.versions ?? [];
  const version =
    versions.find((v) => v.id === request.versionId) ?? newestArtifactVersion(artifact);
  const compare =
    version && request.compareVersionId && request.compareVersionId !== version.id
      ? (versions.find((v) => v.id === request.compareVersionId) ?? null)
      : null;
  return { artifact, version, compare };
}

/** `split` from 700 px of workspace width, `tabs` below it; `split` while unmeasured. */
export function artifactWorkspaceLayout(width: number | null): ArtifactWorkspaceLayout {
  return width !== null && width > 0 && width <= ARTIFACT_WORKSPACE_TABS_MAX_WIDTH
    ? 'tabs'
    : 'split';
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

/**
 * Validate an element reference posted by a host frame. Returns null for
 * anything that is not an object with at least a label, `data-ref` or
 * selector; the label falls back to the `data-ref`, then the selector.
 */
export function normalizeArtifactElementRef(value: unknown): ArtifactElementRef | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  const dataRef = cleanText(raw['dataRef']);
  const selector = cleanText(raw['selector']);
  const label = cleanText(raw['label']) || dataRef || selector;
  if (!label) return null;
  const ref: ArtifactElementRef = { label };
  if (dataRef) ref.dataRef = dataRef;
  if (selector) ref.selector = selector;
  const artifactId = cleanText(raw['artifactId']);
  const versionId = cleanText(raw['versionId']);
  if (artifactId) ref.artifactId = artifactId;
  if (versionId) ref.versionId = versionId;
  return ref;
}

/** The composer line for a click comment: `Comment on <label>: `. */
export function artifactCommentLine(ref: ArtifactElementRef): string {
  let label = cleanText(ref.label) || cleanText(ref.dataRef) || cleanText(ref.selector);
  if (!label) label = 'element';
  if (label.length > ARTIFACT_COMMENT_LABEL_MAX) {
    label = `${label.slice(0, ARTIFACT_COMMENT_LABEL_MAX - 1).trimEnd()}…`;
  }
  return `Comment on ${label}: `;
}

/**
 * Append a line to a composer draft: an empty draft becomes the line, any
 * other draft keeps its text and gets the line on a new line of its own.
 */
export function appendDraftLine(draft: string, line: string): string {
  if (draft.trim().length === 0) return line;
  return draft.endsWith('\n') ? `${draft}${line}` : `${draft}\n${line}`;
}
