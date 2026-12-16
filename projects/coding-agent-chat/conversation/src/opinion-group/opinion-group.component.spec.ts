// Opinion group (0.9.0): two answers side by side, the blind label, the
// verdict line, the outcome badge, the decision block, streaming into both
// columns, and the 720 px layout switch.

import { TestBed } from '@angular/core/testing';

import type {
  ChatParticipant,
  ConversationOpinion,
  OpinionGroupEvent,
  RawLineRange,
} from '../../../core/src/public-api';
import { OpinionGroupComponent } from './opinion-group.component';

const RANGE: RawLineRange = { source: 'chat', start: 1, end: 1 };

const ada: ChatParticipant = {
  id: 'member-ada',
  name: 'Ada Lovelace',
  handle: 'ada',
  role: 'Reviewer',
  kind: 'agent',
};
const bo: ChatParticipant = {
  id: 'member-bo',
  name: 'Bo Chen',
  handle: 'bo',
  role: 'Second opinion',
  kind: 'agent',
};
const cy: ChatParticipant = {
  id: 'member-cy',
  name: 'Cy Park',
  handle: 'cy',
  role: 'Dispute decider',
  kind: 'agent',
};

function opinion(overrides: Partial<ConversationOpinion> = {}): ConversationOpinion {
  return { author: ada, text: 'Ship it.', status: 'done', blind: false, ...overrides };
}

function group(overrides: Partial<OpinionGroupEvent> = {}): OpinionGroupEvent {
  return {
    id: 'opinion-1',
    kind: 'opinion.group',
    timestamp: '2026-12-16T10:00:00.000Z',
    rawRange: RANGE,
    question: 'Should we merge the migration today?',
    opinions: [
      opinion({ verdict: { stance: 'yes', position: 'Merge today', optionId: 'a' } }),
      opinion({
        author: bo,
        text: 'Wait for the backup.',
        blind: true,
        verdict: { stance: 'no', position: 'Merge after the backup' },
      }),
    ],
    outcome: 'dissent',
    ...overrides,
  };
}

/** jsdom has no ResizeObserver: record the callbacks and trigger them by hand. */
let resizeCallbacks: ResizeObserverCallback[] = [];

function resizeTo(width: number): void {
  for (const cb of resizeCallbacks) {
    cb([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver);
  }
}

async function render(event: OpinionGroupEvent) {
  const fixture = TestBed.createComponent(OpinionGroupComponent);
  fixture.componentRef.setInput('event', event);
  await fixture.whenStable();
  return fixture;
}

function q(root: HTMLElement, testId: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

function all(root: HTMLElement, testId: string): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`));
}

function text(el: Element | null | undefined): string {
  return (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

describe('OpinionGroupComponent', () => {
  beforeEach(() => {
    resizeCallbacks = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: ResizeObserverCallback) {
          resizeCallbacks.push(cb);
        }
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it('renders a pending group with a running column and the Pending badge', async () => {
    const fixture = await render(
      group({
        outcome: 'pending',
        opinions: [
          opinion({ status: 'done' }),
          opinion({ author: bo, text: '', status: 'running', blind: true }),
        ],
      }),
    );
    const root = fixture.nativeElement as HTMLElement;
    const badge = q(root, 'opinion-group-outcome')!;
    expect(text(badge)).toContain('Pending');
    expect(badge.getAttribute('aria-label')).toBe('Outcome: Pending');
    expect(q(root, 'opinion-group')!.getAttribute('aria-busy')).toBe('true');
    const [first, second] = all(root, 'opinion-column');
    expect(first.dataset['status']).toBe('done');
    expect(q(first, 'opinion-status')).toBeNull();
    expect(second.dataset['status']).toBe('running');
    expect(second.getAttribute('aria-busy')).toBe('true');
    expect(text(q(second, 'opinion-status'))).toBe('Answering…');
    expect(q(root, 'opinion-verdict')).toBeNull();
    expect(q(root, 'opinion-decision')).toBeNull();
  });

  it('renders an agree group with both verdict lines and no decision', async () => {
    const fixture = await render(
      group({
        outcome: 'agree',
        opinions: [
          opinion({ verdict: { stance: 'yes', position: 'Merge today' } }),
          opinion({
            author: bo,
            blind: true,
            verdict: { stance: 'yes', position: 'Merge today', optionId: 'a' },
          }),
        ],
      }),
    );
    const root = fixture.nativeElement as HTMLElement;
    expect(text(q(root, 'opinion-group-outcome'))).toContain('Agree');
    expect(q(root, 'opinion-group')!.dataset['outcome']).toBe('agree');
    expect(all(root, 'opinion-verdict').map(text)).toEqual([
      'Verdict: Yes · Merge today',
      'Verdict: Yes · Merge today (option a)',
    ]);
    expect(q(root, 'opinion-decision')).toBeNull();
    expect(q(root, 'opinion-group')!.getAttribute('aria-busy')).toBeNull();
  });

  it('renders a dissent group with the decision below, its author and the decides label', async () => {
    const fixture = await render(
      group({ decision: { author: cy, text: 'Merge **after** the backup.' } }),
    );
    const root = fixture.nativeElement as HTMLElement;
    expect(text(q(root, 'opinion-group-outcome'))).toContain('Dissent');
    expect(text(q(root, 'opinion-group-question'))).toBe('Should we merge the migration today?');

    const decision = q(root, 'opinion-decision')!;
    expect(decision.dataset['authorId']).toBe('member-cy');
    expect(text(q(decision, 'opinion-decision-author'))).toContain('Cy Park');
    expect(text(q(decision, 'opinion-decides'))).toBe('decides');
    expect(q(decision, 'opinion-decision-text')!.innerHTML).toContain('<strong>after</strong>');
    // The decision sits after the columns.
    const columns = q(root, 'opinion-group-columns')!;
    expect(
      columns.compareDocumentPosition(decision) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(all(root, 'opinion-verdict').map(text)).toEqual([
      'Verdict: Yes · Merge today (option a)',
      'Verdict: No · Merge after the backup',
    ]);
  });

  it('shows the author header per column and the blind label only on the blind answer', async () => {
    const fixture = await render(group());
    const root = fixture.nativeElement as HTMLElement;
    const [first, second] = all(root, 'opinion-column');

    expect(text(q(first, 'opinion-author-name'))).toBe('Ada Lovelace');
    expect(text(q(first, 'opinion-author-role'))).toBe('Reviewer');
    expect(q(first, 'participant-avatar')!.getAttribute('aria-label')).toBe(
      'Avatar of Ada Lovelace',
    );
    expect(q(first, 'opinion-blind')).toBeNull();
    expect(first.dataset['blind']).toBe('false');

    expect(text(q(second, 'opinion-author-name'))).toBe('Bo Chen');
    expect(text(q(second, 'opinion-blind'))).toContain('did not see the first answer');
    expect(second.dataset['blind']).toBe('true');
    expect(second.getAttribute('aria-label')).toBe('Answer 2 of 2 by Bo Chen');
  });

  it('streams text into both columns at once and updates each in place, in order', async () => {
    const fixture = await render(
      group({
        outcome: 'pending',
        opinions: [
          opinion({ text: '', status: 'running', verdict: null }),
          opinion({ author: bo, text: '', status: 'running', blind: true, verdict: null }),
        ],
      }),
    );
    const root = fixture.nativeElement as HTMLElement;
    const [colA, colB] = all(root, 'opinion-column');
    const seen: [string, string][] = [];

    const steps: [string, string][] = [
      ['First', ''],
      ['First', 'Second'],
      ['First answer', 'Second'],
      ['First answer', 'Second opinion'],
      ['First answer grows', 'Second opinion grows'],
    ];
    for (const [a, b] of steps) {
      fixture.componentRef.setInput(
        'event',
        group({
          outcome: 'pending',
          opinions: [
            opinion({ text: a, status: 'running', verdict: null }),
            opinion({ author: bo, text: b, status: 'running', blind: true, verdict: null }),
          ],
        }),
      );
      await fixture.whenStable();
      const [nowA, nowB] = all(root, 'opinion-column');
      // Same DOM nodes: a column is updated, never re-created (no scroll jump).
      expect(nowA).toBe(colA);
      expect(nowB).toBe(colB);
      seen.push([text(q(nowA, 'opinion-text')), text(q(nowB, 'opinion-text'))]);
    }
    expect(seen).toEqual(steps);
  });

  it('puts the columns side by side from 720 px and stacks them below', async () => {
    const fixture = await render(group());
    const root = fixture.nativeElement as HTMLElement;
    const section = q(root, 'opinion-group')!;
    const columns = q(root, 'opinion-group-columns')!;

    // Not measured (jsdom reports width 0): stacked.
    expect(section.dataset['layout']).toBe('stacked');
    expect(resizeCallbacks.length).toBe(1);

    resizeTo(960);
    await fixture.whenStable();
    expect(section.dataset['layout']).toBe('side-by-side');
    expect(columns.classList).toContain('opinion__columns--side-by-side');
    expect(columns.classList).not.toContain('opinion__columns--stacked');

    resizeTo(720);
    await fixture.whenStable();
    expect(section.dataset['layout']).toBe('side-by-side');

    resizeTo(719);
    await fixture.whenStable();
    expect(section.dataset['layout']).toBe('stacked');
    expect(columns.classList).toContain('opinion__columns--stacked');
    expect(columns.classList).not.toContain('opinion__columns--side-by-side');
  });
});
