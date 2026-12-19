// Artifact panel: selection (artifact list, version chips, keyboard), side by
// side comparison with the host's content template, header actions, and
// click comments that go into the composer.

import { Component, signal, viewChild } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import type {
  ArtifactActionInvoked,
  ArtifactCommentRequested,
  ArtifactCompareSelected,
  ArtifactSelected,
  ArtifactVersionSelected,
  ChatArtifact,
} from 'coding-agent-chat/core';
import { ChatComponent } from 'coding-agent-chat/composer';

import { ArtifactContentDirective } from '../artifact-content.directive';
import { ArtifactWorkspaceComponent } from '../artifact-workspace/artifact-workspace.component';
import { ArtifactPanelComponent } from './artifact-panel.component';

const ada = { id: 'member-ada', name: 'Ada Lovelace', kind: 'agent' as const };
const owner = { id: 'owner', name: 'Olga Owner', kind: 'person' as const };

const board: ChatArtifact = {
  id: 'board',
  name: 'Task board prototype',
  kind: 'prototype',
  owner: ada,
  versions: [
    { id: 'v1', label: 'v1', createdAt: '2026-12-17T09:00:00.000Z' },
    { id: 'v2', label: 'v2', createdAt: '2026-12-18T09:00:00.000Z' },
    { id: 'v3', label: 'v3', createdAt: '2026-12-19T09:00:00.000Z' },
  ],
};
const report: ChatArtifact = {
  id: 'report',
  name: 'Sprint report',
  kind: 'report',
  owner,
  versions: [{ id: 'r1', label: 'v1', createdAt: '2026-12-19T10:00:00.000Z' }],
};

/** Host with the content template, a real composer and the workspace. */
@Component({
  standalone: true,
  imports: [
    ArtifactPanelComponent,
    ArtifactContentDirective,
    ArtifactWorkspaceComponent,
    ChatComponent,
  ],
  template: `
    <cac-artifact-workspace [(tab)]="tab">
      <div cacWorkspaceConversation>
        <cac-chat #chat [allowAttachments]="false" />
      </div>
      <cac-artifact-panel
        cacWorkspaceArtifacts
        [artifacts]="artifacts()"
        [activeArtifact]="activeArtifact()"
        [activeVersion]="activeVersion()"
        [actions]="actions"
        [commentTarget]="withTarget() ? chat : null"
        (artifactSelected)="log.push(['artifact', $event])"
        (versionSelected)="log.push(['version', $event])"
        (compareSelected)="log.push(['compare', $event])"
        (commentRequested)="log.push(['comment', $event])"
        (actionInvoked)="log.push(['action', $event])"
      >
        <ng-template cacArtifactContent let-version let-artifact="artifact" let-slot="slot">
          <div
            class="fake-frame"
            data-testid="fake-frame"
            [attr.data-slot]="slot"
            [attr.data-version]="version.id"
          >
            {{ artifact.name }} {{ version.label }}
          </div>
        </ng-template>
      </cac-artifact-panel>
    </cac-artifact-workspace>
  `,
})
class HostComponent {
  readonly artifacts = signal<readonly ChatArtifact[]>([board, report]);
  readonly activeArtifact = signal<string | null>(null);
  readonly activeVersion = signal<string | null>(null);
  readonly withTarget = signal(true);
  readonly tab = signal<'conversation' | 'artifacts'>('conversation');
  readonly actions = [
    { id: 'docs', label: 'Take into docs' },
    { id: 'wiki', label: 'Open in wiki', disabled: true },
  ];
  readonly log: [
    string,
    (
      | ArtifactSelected
      | ArtifactVersionSelected
      | ArtifactCompareSelected
      | ArtifactCommentRequested
      | ArtifactActionInvoked
    ),
  ][] = [];
  readonly panel = viewChild.required(ArtifactPanelComponent);
  readonly workspace = viewChild.required(ArtifactWorkspaceComponent);
}

async function render(): Promise<ComponentFixture<HostComponent>> {
  const fixture = TestBed.createComponent(HostComponent);
  await fixture.whenStable();
  return fixture;
}

const root = (f: ComponentFixture<HostComponent>) => f.nativeElement as HTMLElement;
const all = (f: ComponentFixture<HostComponent>, id: string) =>
  Array.from(root(f).querySelectorAll<HTMLElement>(`[data-testid="${id}"]`));
const one = (f: ComponentFixture<HostComponent>, id: string) =>
  root(f).querySelector<HTMLElement>(`[data-testid="${id}"]`);

function key(el: HTMLElement, k: string): void {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}

describe('ArtifactPanelComponent', () => {
  describe('selection', () => {
    it('lists each artifact with kind, owner and versions and shows the newest version', async () => {
      const f = await render();
      const items = all(f, 'artifact-item');
      const parts = (item: HTMLElement) =>
        ['.artifacts__kind', '.artifacts__item-name', '.artifacts__owner', '.artifacts__item-meta']
          .map((sel) => item.querySelector(sel)?.textContent?.trim())
          .map((text, i) => (i === 3 ? text?.split('·').pop() : text));
      expect(items.map(parts)).toEqual([
        ['Prototype', 'Task board prototype', 'Ada Lovelace', '3 versions'],
        ['Report', 'Sprint report', 'Olga Owner', '1 version'],
      ]);
      expect(items[0].querySelector('[data-testid="participant-avatar"]')).not.toBeNull();
      expect(items[0].getAttribute('aria-current')).toBe('true');
      expect(one(f, 'artifact-title')?.textContent?.trim()).toBe('Task board prototype');
      const checked = all(f, 'artifact-version').filter(
        (c) => c.getAttribute('aria-checked') === 'true',
      );
      expect(checked.map((c) => c.dataset['versionId'])).toEqual(['v3']);
      expect(all(f, 'fake-frame').map((x) => [x.dataset['slot'], x.dataset['version']])).toEqual([
        ['selected', 'v3'],
      ]);
    });

    it('selects an artifact and a version and reports both', async () => {
      const f = await render();
      all(f, 'artifact-version')[0].click();
      await f.whenStable();
      expect(all(f, 'fake-frame')[0].dataset['version']).toBe('v1');

      all(f, 'artifact-item')[1].click();
      await f.whenStable();
      expect(one(f, 'artifact-title')?.textContent?.trim()).toBe('Sprint report');
      expect(all(f, 'fake-frame')[0].dataset['version']).toBe('r1');
      expect(f.componentInstance.log).toEqual([
        ['version', { artifactId: 'board', versionId: 'v1' }],
        ['artifact', { artifactId: 'report' }],
      ]);
    });

    it('follows the host inputs and falls back for unknown ids', async () => {
      const f = await render();
      f.componentInstance.activeArtifact.set('board');
      f.componentInstance.activeVersion.set('v2');
      await f.whenStable();
      expect(all(f, 'fake-frame')[0].dataset['version']).toBe('v2');
      f.componentInstance.activeVersion.set('gone');
      await f.whenStable();
      expect(all(f, 'fake-frame')[0].dataset['version']).toBe('v3');
    });

    it('moves through the list and the version radio group with the keyboard', async () => {
      const f = await render();
      const items = all(f, 'artifact-item');
      items[0].focus();
      key(items[0], 'ArrowDown');
      expect(document.activeElement).toBe(items[1]);
      key(items[1], 'Home');
      expect(document.activeElement).toBe(items[0]);

      const chips = all(f, 'artifact-version');
      expect(chips.map((c) => c.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);
      key(chips[2], 'ArrowLeft');
      await f.whenStable();
      expect(document.activeElement).toBe(chips[1]);
      expect(chips[1].getAttribute('aria-checked')).toBe('true');
      key(chips[1], 'End');
      await f.whenStable();
      expect(chips[2].getAttribute('aria-checked')).toBe('true');
      expect(f.componentInstance.log).toEqual([
        ['version', { artifactId: 'board', versionId: 'v2' }],
        ['version', { artifactId: 'board', versionId: 'v3' }],
      ]);
    });
  });

  describe('compare', () => {
    it('shows two content slots side by side, oldest first', async () => {
      const f = await render();
      const toggle = one(f, 'artifact-compare')!;
      expect(toggle.getAttribute('aria-pressed')).toBe('false');
      toggle.click();
      await f.whenStable();

      expect(toggle.getAttribute('aria-pressed')).toBe('true');
      expect(one(f, 'artifact-slots')?.classList).toContain('artifacts__slots--compare');
      expect(all(f, 'fake-frame').map((x) => [x.dataset['slot'], x.dataset['version']])).toEqual([
        ['compare', 'v2'],
        ['selected', 'v3'],
      ]);
      expect(all(f, 'artifact-compare-version').map((c) => c.dataset['versionId'])).toEqual([
        'v1',
        'v2',
      ]);
      expect(f.componentInstance.log).toEqual([
        ['compare', { artifactId: 'board', versionId: 'v2' }],
      ]);
    });

    it('changes the partner, swaps when the compared version is chosen, and leaves with Escape', async () => {
      const f = await render();
      one(f, 'artifact-compare')!.click();
      await f.whenStable();
      all(f, 'artifact-compare-version')[0].click(); // v1
      await f.whenStable();
      expect(all(f, 'fake-frame').map((x) => x.dataset['version'])).toEqual(['v1', 'v3']);

      all(f, 'artifact-version')[0].click(); // show v1: compare becomes v3
      await f.whenStable();
      expect(all(f, 'fake-frame').map((x) => [x.dataset['slot'], x.dataset['version']])).toEqual([
        ['selected', 'v1'],
        ['compare', 'v3'],
      ]);

      key(one(f, 'artifact-version')!, 'Escape');
      await f.whenStable();
      expect(all(f, 'fake-frame').map((x) => x.dataset['version'])).toEqual(['v1']);
      expect(
        f.componentInstance.log.map(([kind, e]) => [
          kind,
          (e as { versionId: string | null }).versionId,
        ]),
      ).toEqual([
        ['compare', 'v2'],
        ['compare', 'v1'],
        ['version', 'v1'],
        ['compare', 'v3'],
        ['compare', null],
      ]);
    });

    it('disables comparison for an artifact with one version', async () => {
      const f = await render();
      all(f, 'artifact-item')[1].click();
      await f.whenStable();
      expect((one(f, 'artifact-compare') as HTMLButtonElement).disabled).toBe(true);
    });
  });

  it('emits header actions with the shown artifact and version', async () => {
    const f = await render();
    const [docs, wiki] = all(f, 'artifact-action') as HTMLButtonElement[];
    expect(wiki.disabled).toBe(true);
    docs.click();
    expect(f.componentInstance.log).toEqual([
      ['action', { actionId: 'docs', artifactId: 'board', versionId: 'v3' }],
    ]);
  });

  describe('comment insertion', () => {
    it('puts "Comment on <label>: " into the composer, focuses it and reports it', async () => {
      const f = await render();
      const ok = f.componentInstance
        .panel()
        .insertComment({ dataRef: 'cta', label: 'Start trial' });
      await f.whenStable();

      expect(ok).toBe(true);
      const textarea = root(f).querySelector('textarea')!;
      expect(textarea.value).toBe('Comment on Start trial: ');
      expect(document.activeElement).toBe(textarea);
      expect(textarea.selectionStart).toBe(textarea.value.length);
      expect(f.componentInstance.log).toEqual([
        [
          'comment',
          {
            artifactId: 'board',
            versionId: 'v3',
            ref: { dataRef: 'cta', label: 'Start trial' },
            text: 'Comment on Start trial: ',
          },
        ],
      ]);
    });

    it('appends a second comment on a new line and keeps the ref artifact and version', async () => {
      const f = await render();
      const panel = f.componentInstance.panel();
      panel.insertComment({ label: 'Header' });
      panel.insertComment({ selector: 'main > h1', artifactId: 'board', versionId: 'v1' });
      await f.whenStable();
      expect(root(f).querySelector('textarea')!.value).toBe(
        'Comment on Header: \nComment on main > h1: ',
      );
      const last = f.componentInstance.log.at(-1)![1] as ArtifactCommentRequested;
      expect([last.artifactId, last.versionId]).toEqual(['board', 'v1']);
    });

    it('switches a narrow workspace back to the conversation tab', async () => {
      const f = await render();
      f.componentInstance.workspace().width.set(390);
      f.componentInstance.tab.set('artifacts');
      await f.whenStable();
      expect(
        one(f, 'artifact-workspace-conversation')?.classList.contains('workspace__pane--hidden'),
      ).toBe(true);

      f.componentInstance.panel().insertComment({ dataRef: 'cta', label: 'Start trial' });
      await f.whenStable();
      expect(f.componentInstance.tab()).toBe('conversation');
      expect(
        one(f, 'artifact-workspace-conversation')?.classList.contains('workspace__pane--hidden'),
      ).toBe(false);
      expect(document.activeElement).toBe(root(f).querySelector('textarea'));
    });

    it('refuses an invalid reference and still reports without a composer target', async () => {
      const f = await render();
      const panel = f.componentInstance.panel();
      expect(panel.insertComment({ label: '  ' })).toBe(false);
      expect(panel.insertComment('cta')).toBe(false);
      expect(f.componentInstance.log).toEqual([]);

      f.componentInstance.withTarget.set(false);
      await f.whenStable();
      expect(panel.insertComment({ label: 'Footer' })).toBe(true);
      expect(root(f).querySelector('textarea')!.value).toBe('');
      expect((f.componentInstance.log[0][1] as ArtifactCommentRequested).text).toBe(
        'Comment on Footer: ',
      );
    });
  });

  it('shows the empty label without artifacts', async () => {
    const f = await render();
    f.componentInstance.artifacts.set([]);
    await f.whenStable();
    expect(one(f, 'artifact-empty')?.textContent?.trim()).toBe('No artifacts yet.');
    expect(f.componentInstance.panel().insertComment({ label: 'x' })).toBe(false);
  });
});
