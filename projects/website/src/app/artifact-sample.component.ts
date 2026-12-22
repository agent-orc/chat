import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import {
  ArtifactContentDirective,
  ArtifactPanelComponent,
  ArtifactWorkspaceComponent,
} from 'coding-agent-chat/artifacts';
import { ChatComponent } from 'coding-agent-chat/composer';
import { ConversationViewComponent } from 'coding-agent-chat/conversation';
import type {
  ArtifactActionInvoked,
  ArtifactPanelAction,
  ChatSubmitEvent,
  ConversationEvent,
} from 'coding-agent-chat/core';

// Fixtures and the sandboxed host frame of the Conversation Lab scenario
// "Artifacts next to the chat", reused as they are.
import {
  LAB_ARTIFACTS,
  LAB_ARTIFACT_EVENTS,
  LabArtifactFrameComponent,
} from '../../../conversation-lab/src/app/lab-artifacts';
import { userTurnEvent } from './demo-fixtures';

/**
 * The page's artifact sample. `workspace` puts the conversation and
 * `<cac-artifact-panel>` side by side (tabs below 700 px); `panel` shows the
 * panel alone for the entry-point explorer. The page renders it only inside
 * `@defer` blocks, so the artifacts entry point stays out of the initial
 * bundle.
 */
@Component({
  selector: 'site-artifact-sample',
  imports: [
    ArtifactContentDirective,
    ArtifactPanelComponent,
    ArtifactWorkspaceComponent,
    ChatComponent,
    ConversationViewComponent,
    LabArtifactFrameComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (layout() === 'workspace') {
      <cac-artifact-workspace class="demo-workspace" [artifactCount]="artifacts.length">
        <div class="demo-workspace__chat" cacWorkspaceConversation>
          <cac-conversation-view
            [events]="events()"
            [isRunning]="false"
            [virtualised]="true"
            bodyMaxHeight="100%"
          />
          <cac-chat
            #chat
            [messages]="[]"
            placeholder="Comment on the artifact. Enter to send."
            emptyState=""
            submitLabel="Send"
            bodyMaxHeight="5rem"
            [allowAttachments]="false"
            (submitMessage)="onSubmit($event)"
          />
        </div>
        <cac-artifact-panel
          #panel
          cacWorkspaceArtifacts
          [artifacts]="artifacts"
          [actions]="actions"
          [commentTarget]="chat"
          (actionInvoked)="onAction($event)"
        >
          <ng-template cacArtifactContent let-version let-artifact="artifact">
            <app-lab-artifact-frame
              [artifact]="artifact"
              [version]="version"
              (elementClicked)="panel.insertComment($event)"
            />
          </ng-template>
        </cac-artifact-panel>
      </cac-artifact-workspace>
    } @else {
      <cac-artifact-panel [artifacts]="artifacts">
        <ng-template cacArtifactContent let-version let-artifact="artifact">
          <app-lab-artifact-frame [artifact]="artifact" [version]="version" />
        </ng-template>
      </cac-artifact-panel>
    }
  `,
  styles: `
    :host {
      display: block;
      height: 100%;
    }
  `,
})
export class ArtifactSampleComponent {
  readonly layout = input<'workspace' | 'panel'>('workspace');

  protected readonly artifacts = LAB_ARTIFACTS;
  protected readonly actions: readonly ArtifactPanelAction[] = [
    { id: 'docs', label: 'Take into docs', title: 'Copy this version into the project docs' },
    { id: 'wiki', label: 'Open in wiki', title: 'Open the wiki page of this artifact' },
  ];
  protected readonly events = signal<readonly ConversationEvent[]>(LAB_ARTIFACT_EVENTS);

  protected onSubmit(submit: ChatSubmitEvent): void {
    const text = submit.text.trim();
    if (text.length === 0) return;
    this.events.update((list) => [...list, userTurnEvent(text)]);
  }

  /** Host actions only leave a status line in this sample. */
  protected onAction(action: ArtifactActionInvoked): void {
    const artifact = LAB_ARTIFACTS.find((a) => a.id === action.artifactId);
    const label = this.actions.find((a) => a.id === action.actionId)?.label ?? 'Action';
    const count = this.events().length;
    this.events.update((list) => [
      ...list,
      {
        id: `artifact-action-${count}`,
        kind: 'system.status',
        timestamp: new Date().toISOString(),
        rawRange: { source: 'website-demo.artifacts', start: count, end: count },
        severity: 'info',
        category: 'artifact-action',
        label,
        explanation: `${artifact?.name ?? action.artifactId} ${action.versionId ?? ''}`.trim(),
      },
    ]);
  }
}
