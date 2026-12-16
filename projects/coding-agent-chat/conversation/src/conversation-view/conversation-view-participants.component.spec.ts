// Participants in the conversation view (0.8.0): author header with avatar,
// name and role, grouping of consecutive messages of one author, the fallback
// to the actor header without an author, and the handover divider.

import { TestBed } from '@angular/core/testing';

import type {
  ChatParticipant,
  ConversationEvent,
  ConversationHandoverEvent,
  MessageEvent,
  RawLineRange,
} from '../../../core/src/public-api';
import { ConversationViewComponent } from './conversation-view.component';

const RANGE: RawLineRange = { source: 'cli-output.log', start: 1, end: 2 };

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
  role: 'Planner',
  kind: 'agent',
  avatar: { initials: 'BC', colorIndex: 6 },
};

let seq = 0;
function ts(): string {
  seq += 1;
  return new Date(Date.UTC(2026, 11, 15, 12, 0, seq)).toISOString();
}

function msg(kind: MessageEvent['kind'], body: string, author?: ChatParticipant): MessageEvent {
  seq += 1;
  const event: MessageEvent = {
    id: `msg-${seq}`,
    kind,
    timestamp: ts(),
    actor: kind,
    body,
    rawRange: RANGE,
  };
  if (author) event.author = author;
  return event;
}

function handover(overrides: Partial<ConversationHandoverEvent> = {}): ConversationHandoverEvent {
  seq += 1;
  return {
    id: `handover-${seq}`,
    kind: 'conversation.handover',
    timestamp: ts(),
    rawRange: RANGE,
    from: ada,
    to: bo,
    reason: 'the plan needs a planner',
    ...overrides,
  };
}

async function render(events: readonly ConversationEvent[]) {
  const fixture = TestBed.createComponent(ConversationViewComponent);
  fixture.componentRef.setInput('events', events);
  await fixture.whenStable();
  return fixture;
}

function all(root: HTMLElement, selector: string): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(selector));
}

describe('ConversationViewComponent participants', () => {
  beforeEach(() => sessionStorage.clear());

  it('shows avatar, name and role of the author in the message header', async () => {
    const fixture = await render([msg('message.taskAgent', 'Looks good.', ada)]);
    const root = fixture.nativeElement as HTMLElement;
    const head = root.querySelector<HTMLElement>('[data-testid="conversation-message-head"]')!;

    expect(head.querySelector('[data-testid="conversation-message-author"]')?.textContent).toBe(
      'Ada Lovelace',
    );
    expect(head.querySelector('[data-testid="conversation-message-role"]')?.textContent).toBe(
      'Reviewer',
    );
    const avatar = head.querySelector<HTMLElement>('[data-testid="participant-avatar"]')!;
    expect(avatar.getAttribute('role')).toBe('img');
    expect(avatar.getAttribute('aria-label')).toBe('Avatar of Ada Lovelace');
    expect(avatar.querySelector('[data-testid="participant-avatar-initials"]')?.textContent).toBe(
      'AL',
    );
    expect(Number(avatar.dataset['colorIndex'])).toBeGreaterThanOrEqual(1);
    expect(head.textContent).not.toContain('Agent');
  });

  it('renders the given monogram colour and initials', async () => {
    const fixture = await render([msg('message.taskAgent', 'Plan ready.', bo)]);
    const avatar = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[data-testid="participant-avatar"]',
    )!;
    expect(avatar.dataset['colorIndex']).toBe('6');
    expect(avatar.textContent?.trim()).toBe('BC');
  });

  it('groups consecutive messages of one author under one header', async () => {
    const fixture = await render([
      msg('message.taskAgent', 'First.', ada),
      msg('message.taskAgent', 'Second.', ada),
      msg('message.taskAgent', 'Third.', bo),
      msg('message.user', 'Thanks.'),
      msg('message.user', 'One more.'),
    ]);
    const root = fixture.nativeElement as HTMLElement;
    const rows = all(root, 'li.conv__row--message');

    expect(rows.map((row) => row.dataset['authorId'] ?? null)).toEqual([
      'member-ada',
      'member-bo',
      null,
      null,
    ]);
    expect(rows[0].dataset['itemCount']).toBe('2');
    expect(rows.map((row) => row.dataset['showHeader'])).toEqual(['true', 'true', 'true', 'false']);
    const names = all(root, '[data-testid="conversation-message-author"]').map(
      (el) => el.textContent,
    );
    expect(names).toEqual(['Ada Lovelace', 'Bo Chen']);
  });

  it('keeps the actor header for messages without an author', async () => {
    const fixture = await render([
      msg('message.orchestrator', 'Routing.'),
      msg('message.taskAgent', 'Done.'),
    ]);
    const root = fixture.nativeElement as HTMLElement;
    const actors = all(root, '.msg__actor').map((el) => el.textContent?.trim());

    expect(actors).toEqual(['Orchestrator', 'Agent']);
    expect(root.querySelector('[data-testid="participant-avatar"]')).toBeNull();
    expect(root.querySelector('[data-testid="conversation-message-role"]')).toBeNull();
  });

  it('renders a handover as a divider with both handles and the reason', async () => {
    const fixture = await render([
      msg('message.taskAgent', 'Over to Bo.', ada),
      handover(),
      msg('message.taskAgent', 'Taking it.', bo),
    ]);
    const root = fixture.nativeElement as HTMLElement;
    const row = root.querySelector<HTMLElement>('[data-testid="conversation-handover"]')!;

    expect(row).not.toBeNull();
    expect(row.dataset['from']).toBe('member-ada');
    expect(row.dataset['to']).toBe('member-bo');
    const text = row
      .querySelector('[data-testid="conversation-handover-text"]')!
      .textContent!.replace('⇄', '')
      .replace(/\s+/g, ' ')
      .trim();
    expect(text).toBe('@ada handed over to @bo: the plan needs a planner');
    expect(row.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe(
      'Handover: @ada handed over to @bo: the plan needs a planner',
    );
    // No summary, no toggle.
    expect(row.querySelector('[data-testid="conversation-handover-toggle"]')).toBeNull();
    // The divider sits between the two bubbles and both keep their header.
    const rows = all(root, 'li.conv__row');
    expect(rows.map((el) => el.dataset['testid'])).toEqual([
      'conversation-message-message.taskAgent',
      'conversation-handover',
      'conversation-message-message.taskAgent',
    ]);
  });

  it('collapses the handover summary until the toggle opens it', async () => {
    const fixture = await render([handover({ summary: 'Open item: **budget**' })]);
    const root = fixture.nativeElement as HTMLElement;
    const toggle = root.querySelector<HTMLButtonElement>(
      '[data-testid="conversation-handover-toggle"]',
    )!;

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(root.querySelector('.handover__summary')).toBeNull();

    toggle.click();
    await fixture.whenStable();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const summary = root.querySelector<HTMLElement>('.handover__summary')!;
    expect(summary.textContent).toContain('budget');
    expect(toggle.getAttribute('aria-controls')).toBe(summary.id);

    toggle.click();
    await fixture.whenStable();
    expect(root.querySelector('.handover__summary')).toBeNull();
  });

  it('falls back to names for participants without a handle', async () => {
    const fixture = await render([
      handover({
        from: { id: 'p1', name: 'Robin', kind: 'person' },
        to: { id: 'sys', name: 'Studio chat', kind: 'system' },
        reason: '',
      }),
    ]);
    const text = (fixture.nativeElement as HTMLElement)
      .querySelector('[data-testid="conversation-handover-text"]')!
      .textContent!.replace('⇄', '')
      .replace(/\s+/g, ' ')
      .trim();
    expect(text).toBe('Robin handed over to Studio chat');
  });
});
