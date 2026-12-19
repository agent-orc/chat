import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  contentChild,
  inject,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ParticipantAvatarComponent } from 'coding-agent-chat/shared';
import {
  artifactCommentLine,
  artifactKindLabel,
  defaultCompareVersion,
  normalizeArtifactElementRef,
  resolveArtifactSelection,
  type ArtifactActionInvoked,
  type ArtifactCommentRequested,
  type ArtifactCommentTarget,
  type ArtifactCompareSelected,
  type ArtifactElementRef,
  type ArtifactPanelAction,
  type ArtifactSelected,
  type ArtifactSelection,
  type ArtifactVersion,
  type ArtifactVersionSelected,
  type ChatArtifact,
} from 'coding-agent-chat/core';

import {
  ArtifactContentDirective,
  type ArtifactContentContext,
  type ArtifactContentSlot,
} from '../artifact-content.directive';
import { ARTIFACT_WORKSPACE } from '../artifact-workspace.token';

/** One content slot of the panel: a version and its role. */
export interface ArtifactPanelSlot {
  version: ArtifactVersion;
  slot: ArtifactContentSlot;
  context: ArtifactContentContext;
}

/**
 * Artifacts next to the conversation (prototypes, work apps, reports): a
 * list with kind, owner and version count, version chips, a side-by-side
 * comparison of two versions, header actions provided by the host, and a
 * content slot per shown version that the host fills through
 * `cacArtifactContent` (the library never renders artifact HTML itself).
 *
 * Selection works controlled or on its own: `activeArtifact`,
 * `activeVersion` and `compareVersion` set it, and the panel reports every
 * user choice through `artifactSelected`, `versionSelected` and
 * `compareSelected` while keeping it locally until the inputs change.
 *
 * Click comments: the host's frame posts an element reference and the host
 * calls {@link insertComment}; the panel puts `Comment on <label>: ` into
 * `commentTarget` (for example a `<cac-chat>`), focuses it, and emits
 * `commentRequested`.
 */
@Component({
  selector: 'cac-artifact-panel',
  standalone: true,
  imports: [NgTemplateOutlet, ParticipantAvatarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './artifact-panel.component.html',
  styleUrl: './artifact-panel.component.scss',
})
export class ArtifactPanelComponent {
  readonly artifacts = input<readonly ChatArtifact[]>([]);
  /** Id of the shown artifact; null or unknown shows the first one. */
  readonly activeArtifact = input<string | null>(null);
  /** Id of the shown version; null or unknown shows the newest one. */
  readonly activeVersion = input<string | null>(null);
  /** Id of the version shown side by side; null turns comparison off. */
  readonly compareVersion = input<string | null>(null);
  /** Header actions of the host (for example `Take into docs`, `Open in wiki`). */
  readonly actions = input<readonly ArtifactPanelAction[]>([]);
  /** Where click comments go; `<cac-chat>` implements it. */
  readonly commentTarget = input<ArtifactCommentTarget | null>(null);
  readonly emptyLabel = input<string>('No artifacts yet.');

  readonly artifactSelected = output<ArtifactSelected>();
  readonly versionSelected = output<ArtifactVersionSelected>();
  readonly compareSelected = output<ArtifactCompareSelected>();
  readonly commentRequested = output<ArtifactCommentRequested>();
  readonly actionInvoked = output<ArtifactActionInvoked>();

  readonly content = contentChild(ArtifactContentDirective);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly workspace = inject(ARTIFACT_WORKSPACE, { optional: true });

  private readonly artifactId = linkedSignal<string | null>(() => this.activeArtifact());
  private readonly versionId = linkedSignal<string | null>(() => this.activeVersion());
  private readonly compareId = linkedSignal<string | null>(() => this.compareVersion());

  readonly selection = computed<ArtifactSelection>(() =>
    resolveArtifactSelection(this.artifacts(), {
      artifactId: this.artifactId(),
      versionId: this.versionId(),
      compareVersionId: this.compareId(),
    }),
  );
  readonly comparing = computed(() => this.selection().compare !== null);
  readonly canCompare = computed(() => (this.selection().artifact?.versions.length ?? 0) > 1);
  /** Versions offered as comparison partners: all but the shown one. */
  readonly compareCandidates = computed<readonly ArtifactVersion[]>(() => {
    const { artifact, version } = this.selection();
    return artifact ? artifact.versions.filter((v) => v.id !== version?.id) : [];
  });
  /** Shown versions oldest first, so a comparison reads before → after. */
  readonly slots = computed<readonly ArtifactPanelSlot[]>(() => {
    const { artifact, version, compare } = this.selection();
    if (!artifact || !version) return [];
    const make = (v: ArtifactVersion, slot: ArtifactContentSlot): ArtifactPanelSlot => ({
      version: v,
      slot,
      context: { $implicit: v, artifact, version: v, slot },
    });
    const slots = [make(version, 'selected')];
    if (!compare) return slots;
    const index = (v: ArtifactVersion) => artifact.versions.findIndex((x) => x.id === v.id);
    return index(compare) < index(version)
      ? [make(compare, 'compare'), ...slots]
      : [...slots, make(compare, 'compare')];
  });

  kindLabel(kind: ChatArtifact['kind']): string {
    return artifactKindLabel(kind);
  }

  versionCount(artifact: ChatArtifact): string {
    const n = artifact.versions.length;
    return n === 1 ? '1 version' : `${n} versions`;
  }

  formatDate(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleString(undefined, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  slotLabel(slot: ArtifactPanelSlot): string {
    return slot.slot === 'compare' ? 'Compared' : 'Shown';
  }

  // ── Selection ────────────────────────────────────────────────────────────

  selectArtifact(artifactId: string): void {
    if (artifactId === this.selection().artifact?.id) return;
    this.artifactId.set(artifactId);
    this.versionId.set(null);
    this.compareId.set(null);
    this.artifactSelected.emit({ artifactId });
  }

  /** Show `versionId`; choosing the compared version swaps the two. */
  selectVersion(versionId: string): void {
    const { artifact, version, compare } = this.selection();
    if (!artifact || versionId === version?.id) return;
    if (!artifact.versions.some((v) => v.id === versionId)) return;
    this.versionId.set(versionId);
    this.versionSelected.emit({ artifactId: artifact.id, versionId });
    if (compare?.id === versionId && version) {
      this.compareId.set(version.id);
      this.compareSelected.emit({ artifactId: artifact.id, versionId: version.id });
    }
  }

  /** Compare with `versionId`; null turns comparison off. */
  selectCompare(versionId: string | null): void {
    const { artifact, version, compare } = this.selection();
    if (!artifact || versionId === version?.id) return;
    if ((compare?.id ?? null) === versionId) return;
    if (versionId !== null && !artifact.versions.some((v) => v.id === versionId)) return;
    this.compareId.set(versionId);
    this.compareSelected.emit({ artifactId: artifact.id, versionId });
  }

  toggleCompare(): void {
    const { artifact, version } = this.selection();
    if (!artifact || !version) return;
    if (this.comparing()) {
      this.selectCompare(null);
      return;
    }
    const partner = defaultCompareVersion(artifact, version.id);
    if (partner) this.selectCompare(partner.id);
  }

  invokeAction(action: ArtifactPanelAction): void {
    const { artifact, version } = this.selection();
    if (!artifact || action.disabled) return;
    this.actionInvoked.emit({
      actionId: action.id,
      artifactId: artifact.id,
      versionId: version?.id ?? null,
    });
  }

  // ── Click comments ───────────────────────────────────────────────────────

  /**
   * Turn an element reference from the host's frame into a composer line
   * `Comment on <label>: `: reveal the conversation (inside a narrow
   * workspace), add the line to {@link commentTarget} and focus it, and emit
   * `commentRequested`. Returns false and does nothing for an invalid
   * reference or when no artifact is shown.
   */
  insertComment(ref: ArtifactElementRef | unknown): boolean {
    const element = normalizeArtifactElementRef(ref);
    const { artifact, version } = this.selection();
    if (!element) return false;
    const artifactId = element.artifactId ?? artifact?.id;
    const versionId = element.versionId ?? version?.id;
    if (!artifactId || !versionId) return false;
    const text = artifactCommentLine(element);
    this.workspace?.showConversation();
    this.commentTarget()?.insertDraftLine(text);
    this.commentRequested.emit({ artifactId, versionId, ref: element, text });
    return true;
  }

  // ── Keyboard ─────────────────────────────────────────────────────────────

  /** Arrow keys, Home and End move the focus through the artifact list. */
  onListKeydown(event: KeyboardEvent, index: number): void {
    const target = this.targetIndex(event, index, this.artifacts().length, 'vertical');
    if (target === null) return;
    event.preventDefault();
    this.focusIn('[data-testid="artifact-item"]', target);
  }

  /** Arrow keys, Home and End choose the neighbouring version (radio group). */
  onVersionKeydown(event: KeyboardEvent, index: number): void {
    const versions = this.selection().artifact?.versions ?? [];
    const target = this.targetIndex(event, index, versions.length, 'horizontal');
    if (target === null) return;
    event.preventDefault();
    this.selectVersion(versions[target].id);
    this.focusIn('[data-testid="artifact-version"]', target);
  }

  /** Arrow keys, Home and End choose the neighbouring comparison partner. */
  onCompareKeydown(event: KeyboardEvent, index: number): void {
    const candidates = this.compareCandidates();
    const target = this.targetIndex(event, index, candidates.length, 'horizontal');
    if (target === null) return;
    event.preventDefault();
    this.selectCompare(candidates[target].id);
    this.focusIn('[data-testid="artifact-compare-version"]', target);
  }

  /** Escape leaves the comparison. */
  onEscape(event: Event): void {
    if (!this.comparing()) return;
    event.preventDefault();
    this.selectCompare(null);
    this.host.nativeElement.querySelector<HTMLElement>('[data-testid="artifact-compare"]')?.focus();
  }

  private targetIndex(
    event: KeyboardEvent,
    index: number,
    count: number,
    axis: 'vertical' | 'horizontal',
  ): number | null {
    if (count === 0) return null;
    const [prev, next] =
      axis === 'vertical' ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    switch (event.key) {
      case prev:
        return (index - 1 + count) % count;
      case next:
        return (index + 1) % count;
      case 'Home':
        return 0;
      case 'End':
        return count - 1;
      default:
        return null;
    }
  }

  private focusIn(selector: string, index: number): void {
    this.host.nativeElement.querySelectorAll<HTMLElement>(selector)[index]?.focus();
  }
}
