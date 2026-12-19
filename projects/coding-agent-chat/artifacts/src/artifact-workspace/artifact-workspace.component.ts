import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  forwardRef,
  inject,
  input,
  model,
  signal,
} from '@angular/core';
import { artifactWorkspaceLayout, type ArtifactWorkspaceLayout } from 'coding-agent-chat/core';

import { ARTIFACT_WORKSPACE, type ArtifactWorkspaceHandle } from '../artifact-workspace.token';

/** The pane shown while the workspace is narrower than 700 px. */
export type ArtifactWorkspaceTab = 'conversation' | 'artifacts';

let nextWorkspaceId = 0;

/**
 * Places the conversation and the artifact panel side by side; below 700 px
 * of its own width the two become tabs (`Conversation`, `Artifacts`). Both
 * panes stay rendered in either layout, so the draft, scroll position and
 * the host's frames survive a tab switch.
 *
 * ```html
 * <cac-artifact-workspace>
 *   <div cacWorkspaceConversation>… <cac-chat #chat /></div>
 *   <cac-artifact-panel cacWorkspaceArtifacts [commentTarget]="chat" … />
 * </cac-artifact-workspace>
 * ```
 *
 * A panel inside the workspace switches to the conversation tab before a
 * click comment focuses the composer.
 */
@Component({
  selector: 'cac-artifact-workspace',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './artifact-workspace.component.html',
  styleUrl: './artifact-workspace.component.scss',
  providers: [
    { provide: ARTIFACT_WORKSPACE, useExisting: forwardRef(() => ArtifactWorkspaceComponent) },
  ],
})
export class ArtifactWorkspaceComponent implements ArtifactWorkspaceHandle {
  readonly conversationLabel = input<string>('Conversation');
  readonly artifactsLabel = input<string>('Artifacts');
  /** Count shown on the Artifacts tab; hidden when null. */
  readonly artifactCount = input<number | null>(null);
  /** Pane shown in the tab layout; two-way bindable as `[(tab)]`. */
  readonly tab = model<ArtifactWorkspaceTab>('conversation');

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Measured width of the workspace in px; null until measured. */
  readonly width = signal<number | null>(null);
  readonly layout = computed<ArtifactWorkspaceLayout>(() => artifactWorkspaceLayout(this.width()));
  readonly tabs = computed(() => this.layout() === 'tabs');

  private readonly idBase = `cac-artifact-workspace-${nextWorkspaceId++}`;
  readonly conversationTabId = `${this.idBase}-conversation-tab`;
  readonly artifactsTabId = `${this.idBase}-artifacts-tab`;
  readonly conversationPaneId = `${this.idBase}-conversation`;
  readonly artifactsPaneId = `${this.idBase}-artifacts`;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.host.nativeElement;
      this.width.set(el.getBoundingClientRect().width || null);
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver((entries) => {
        const entry = entries[entries.length - 1];
        if (entry) this.width.set(entry.contentRect.width);
      });
      observer.observe(el);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  showConversation(): void {
    this.tab.set('conversation');
  }

  showArtifacts(): void {
    this.tab.set('artifacts');
  }

  /** True when the pane is hidden by the tab layout. */
  hidden(pane: ArtifactWorkspaceTab): boolean {
    return this.tabs() && this.tab() !== pane;
  }

  /** Arrow keys, Home and End move between the two tabs and activate them. */
  onTabKeydown(event: KeyboardEvent): void {
    let next: ArtifactWorkspaceTab | null = null;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
        next = this.tab() === 'conversation' ? 'artifacts' : 'conversation';
        break;
      case 'Home':
        next = 'conversation';
        break;
      case 'End':
        next = 'artifacts';
        break;
      default:
        return;
    }
    event.preventDefault();
    this.tab.set(next);
    const id = next === 'conversation' ? this.conversationTabId : this.artifactsTabId;
    this.host.nativeElement.querySelector<HTMLElement>(`#${id}`)?.focus();
  }
}
