// Second opinion in the conversation view (0.9.0): an `opinion.group` row in
// the feed that updates in place when re-emitted, and two pending messages
// that stream at the same time without re-creating each other's rows.

import { TestBed } from '@angular/core/testing';

import type {
  ChatParticipant,
  ConversationEvent,
  MessageEvent,
  OpinionGroupEvent,
  RawLineRange,
} from '../../../core/src/public-api';
import { ConversationViewComponent } from './conversation-view.component';

const RANGE: RawLineRange = { source: 'chat', start: 1, end: 1 };

const ada: ChatParticipant = {
  id: 'member-ada',
  name: 'Ada Lovelace',
  role: 'Reviewer',
  kind: 'agent',
};
const bo: ChatParticipant = {
  id: 'member-bo',
  name: 'Bo Chen',
  role: 'Second opinion',
  kind: 'agent',
};
const cy: ChatParticipant = { id: 'member-cy', name: 'Cy Park', role: 'Decider', kind: 'agent' };

function message(
  id: string,
  author: ChatParticipant,
  body: string,
  pending: boolean,
): MessageEvent {
  return {
    id,
    kind: 'message.taskAgent',
    timestamp: `2026-12-16T10:00:0${id.length % 10}.000Z`,
    actor: 'Agent',
    rawRange: RANGE,
    author,
    body,
    pending,
  };
}

function opinions(
  a: string,
  b: string,
  overrides: Partial<OpinionGroupEvent> = {},
): OpinionGroupEvent {
  return {
    id: 'opinion-1',
    kind: 'opinion.group',
    timestamp: '2026-12-16T10:00:05.000Z',
    rawRange: RANGE,
    question: 'Merge today?',
    opinions: [
      { author: ada, text: a, status: 'running', blind: false },
      { author: bo, text: b, status: 'running', blind: true },
    ],
    outcome: 'pending',
    ...overrides,
  };
}

function text(el: Element | null | undefined): string {
  return (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

describe('ConversationViewComponent opinion groups and parallel streaming', () => {
  beforeEach(() => sessionStorage.clear());

  it('renders an opinion.group row and updates it in place when re-emitted', async () => {
    const user: MessageEvent = {
      id: 'u1',
      kind: 'message.user',
      timestamp: '2026-12-16T10:00:00.000Z',
      actor: 'You',
      rawRange: RANGE,
      body: 'Merge today?',
    };
    const events: ConversationEvent[] = [user, opinions('', '')];
    const fixture = TestBed.createComponent(ConversationViewComponent);
    fixture.componentRef.setInput('events', events);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;

    const rows = root.querySelectorAll('[data-testid="conversation-opinion-group"]');
    expect(rows.length).toBe(1);
    const row = rows[0] as HTMLElement;
    expect(row.dataset['outcome']).toBe('pending');

    events.push(opinions('Yes.', 'No, wait.'));
    events.push(
      opinions('Yes.', 'No, wait.', {
        outcome: 'dissent',
        opinions: [
          { author: ada, text: 'Yes.', status: 'done', blind: false },
          { author: bo, text: 'No, wait.', status: 'done', blind: true },
        ],
        decision: { author: cy, text: 'Wait for the backup.' },
      }),
    );
    fixture.componentRef.setInput('events', [...events]);
    await fixture.whenStable();

    const after = root.querySelectorAll<HTMLElement>('[data-testid="conversation-opinion-group"]');
    expect(after.length).toBe(1);
    expect(after[0]).toBe(row);
    expect(row.dataset['outcome']).toBe('dissent');
    expect(text(row.querySelector('[data-testid="opinion-group-outcome"]'))).toContain('Dissent');
    expect(text(row.querySelector('[data-testid="opinion-decision-text"]'))).toBe(
      'Wait for the backup.',
    );
  });

  it('streams two pending messages at once; each updates in place and in order', async () => {
    const fixture = TestBed.createComponent(ConversationViewComponent);
    const stream: ConversationEvent[] = [
      message('a', ada, 'A1', true),
      message('bb', bo, 'B1', true),
    ];
    fixture.componentRef.setInput('events', [...stream]);
    fixture.componentRef.setInput('isRunning', true);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const item = (id: string) =>
      root.querySelector<HTMLElement>(
        `[data-testid="conversation-message-item"][data-item-id="${id}"]`,
      )!;
    const itemA = item('a');
    const itemB = item('bb');
    expect(itemA.dataset['streaming']).toBe('true');
    expect(itemB.dataset['streaming']).toBe('true');

    const seen: [string, string][] = [];
    const updates: [string, string, boolean][] = [
      ['a', 'A1 A2', true],
      ['bb', 'B1 B2', true],
      ['bb', 'B1 B2 B3', true],
      ['a', 'A1 A2 A3', false],
      ['bb', 'B1 B2 B3 B4', false],
    ];
    for (const [id, body, pending] of updates) {
      stream.push(message(id, id === 'a' ? ada : bo, body, pending));
      fixture.componentRef.setInput('events', [...stream]);
      await fixture.whenStable();
      // Same nodes in the same order: nothing above the reader is re-created.
      expect(item('a')).toBe(itemA);
      expect(item('bb')).toBe(itemB);
      expect(itemA.compareDocumentPosition(itemB) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      seen.push([text(itemA.querySelector('.msg__body')), text(itemB.querySelector('.msg__body'))]);
    }
    expect(seen).toEqual([
      ['A1 A2', 'B1'],
      ['A1 A2', 'B1 B2'],
      ['A1 A2', 'B1 B2 B3'],
      ['A1 A2 A3', 'B1 B2 B3'],
      ['A1 A2 A3', 'B1 B2 B3 B4'],
    ]);
    expect(itemA.dataset['streaming']).toBeUndefined();
    expect(itemB.dataset['streaming']).toBeUndefined();
    expect(root.querySelectorAll('[data-testid="conversation-message-item"]').length).toBe(2);
  });
});
