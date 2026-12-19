// Artifact workspace: side by side from 700 px, tabs below, keyboard tabs.

import { Component } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { ArtifactWorkspaceComponent } from './artifact-workspace.component';

@Component({
  standalone: true,
  imports: [ArtifactWorkspaceComponent],
  template: `
    <cac-artifact-workspace [artifactCount]="2">
      <p cacWorkspaceConversation data-testid="conv">Conversation body</p>
      <p cacWorkspaceArtifacts data-testid="arts">Artifact body</p>
    </cac-artifact-workspace>
  `,
})
class HostComponent {}

let resizeCallbacks: ResizeObserverCallback[] = [];

function resizeTo(width: number): void {
  for (const cb of resizeCallbacks) {
    cb([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver);
  }
}

async function render(): Promise<ComponentFixture<HostComponent>> {
  resizeCallbacks = [];
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    constructor(cb: ResizeObserverCallback) {
      resizeCallbacks.push(cb);
    }
    observe(): void {}
    disconnect(): void {}
  };
  const fixture = TestBed.createComponent(HostComponent);
  await fixture.whenStable();
  return fixture;
}

const q = (f: ComponentFixture<HostComponent>, id: string) =>
  (f.nativeElement as HTMLElement).querySelector<HTMLElement>(`[data-testid="${id}"]`);
const hidden = (f: ComponentFixture<HostComponent>, id: string) =>
  q(f, id)!.classList.contains('workspace__pane--hidden');

describe('ArtifactWorkspaceComponent', () => {
  it('projects both panes side by side without tabs from 700 px', async () => {
    const f = await render();
    resizeTo(1400);
    await f.whenStable();
    expect(q(f, 'artifact-workspace')?.dataset['layout']).toBe('split');
    expect(q(f, 'artifact-workspace-tab-conversation')).toBeNull();
    expect(q(f, 'conv')?.textContent).toBe('Conversation body');
    expect(q(f, 'arts')?.textContent).toBe('Artifact body');
    expect(hidden(f, 'artifact-workspace-conversation')).toBe(false);
    expect(hidden(f, 'artifact-workspace-artifacts')).toBe(false);
  });

  it('becomes two tabs below 700 px and switches with click and arrow keys', async () => {
    const f = await render();
    resizeTo(390);
    await f.whenStable();
    expect(q(f, 'artifact-workspace')?.dataset['layout']).toBe('tabs');
    const conv = q(f, 'artifact-workspace-tab-conversation')!;
    const arts = q(f, 'artifact-workspace-tab-artifacts')!;
    expect(conv.getAttribute('aria-selected')).toBe('true');
    expect(arts.textContent?.replace(/\s+/g, ' ').trim()).toBe('Artifacts 2');
    expect(hidden(f, 'artifact-workspace-artifacts')).toBe(true);
    expect(q(f, 'artifact-workspace-artifacts')?.getAttribute('aria-labelledby')).toBe(arts.id);

    arts.click();
    await f.whenStable();
    expect(hidden(f, 'artifact-workspace-conversation')).toBe(true);
    expect(hidden(f, 'artifact-workspace-artifacts')).toBe(false);

    arts.focus();
    arts.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    await f.whenStable();
    expect(conv.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(conv);
    expect(hidden(f, 'artifact-workspace-conversation')).toBe(false);
  });
});
