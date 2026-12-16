/**
 * Participants in <cac-chat> (0.8.0): author header and grouping, the `@`
 * mention list with keyboard control, and the recipient chip.
 */
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import type {
  ChatMentionCandidate,
  ChatMentionInserted,
  ChatMessage,
  ChatParticipant,
  ChatRecipientChange,
  ChatSubmitEvent,
} from 'coding-agent-chat/core';
import { ChatComponent } from './chat.component';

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
};
const cy: ChatMentionCandidate = {
  id: 'member-cy',
  name: 'Cy Adler',
  handle: 'cy',
  role: 'Adapter author',
  kind: 'agent',
  disabledReason: 'Paused by the owner',
};
const CANDIDATES: readonly ChatMentionCandidate[] = [ada, bo, cy];

const message = (
  id: string,
  role: ChatMessage['role'],
  text: string,
  author?: ChatParticipant,
  timestamp = `2026-12-15T10:00:0${id.slice(-1)}.000Z`,
): ChatMessage => ({ id, role, text, timestamp, ...(author ? { author } : {}) });

async function createChat(
  inputs: Record<string, unknown> = {},
): Promise<ComponentFixture<ChatComponent>> {
  const fixture = TestBed.createComponent(ChatComponent);
  for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
  await fixture.whenStable();
  return fixture;
}

function root(fixture: ComponentFixture<ChatComponent>): HTMLElement {
  return fixture.nativeElement as HTMLElement;
}

function input(fixture: ComponentFixture<ChatComponent>): HTMLTextAreaElement {
  return root(fixture).querySelector<HTMLTextAreaElement>('[data-testid="chat-input"]')!;
}

/** Type a draft with the caret at its end, the way a user would. */
async function type(fixture: ComponentFixture<ChatComponent>, text: string): Promise<void> {
  const textarea = input(fixture);
  textarea.value = text;
  textarea.setSelectionRange(text.length, text.length);
  textarea.dispatchEvent(new Event('input'));
  await fixture.whenStable();
}

async function key(fixture: ComponentFixture<ChatComponent>, name: string): Promise<KeyboardEvent> {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
  input(fixture).dispatchEvent(event);
  await fixture.whenStable();
  return event;
}

function options(fixture: ComponentFixture<ChatComponent>): HTMLElement[] {
  return Array.from(
    root(fixture).querySelectorAll<HTMLElement>('[data-testid="chat-mention-option"]'),
  );
}

describe('ChatComponent participants', () => {
  describe('author header', () => {
    it('shows avatar, name and role, and groups consecutive messages of one author', async () => {
      const fixture = await createChat({
        messages: [
          message('m1', 'agent', 'First', ada),
          message('m2', 'agent', 'Second', ada),
          message('m3', 'agent', 'Third', bo),
          message('m4', 'user', 'Thanks'),
          message('m5', 'user', 'More'),
        ],
      });
      const articles = Array.from(root(fixture).querySelectorAll<HTMLElement>('article.chat__msg'));
      const heads = articles.map((el) => !!el.querySelector('[data-testid="chat-msg-head"]'));

      expect(heads).toEqual([true, false, true, true, true]);
      expect(articles[1].classList).toContain('chat__msg--continued');
      expect(articles[1].getAttribute('aria-label')).toBe('Ada Lovelace');

      const first = articles[0];
      expect(first.dataset['authorId']).toBe('member-ada');
      expect(first.querySelector('[data-testid="chat-msg-author-name"]')?.textContent?.trim()).toBe(
        'Ada Lovelace',
      );
      expect(first.querySelector('[data-testid="chat-msg-author-role"]')?.textContent?.trim()).toBe(
        'Reviewer',
      );
      const avatar = first.querySelector<HTMLElement>('[data-testid="participant-avatar"]')!;
      expect(avatar.getAttribute('aria-label')).toBe('Avatar of Ada Lovelace');
      expect(avatar.textContent?.trim()).toBe('AL');
      expect(first.querySelector('cac-role-badge')).toBeNull();
    });

    it('falls back to the role label when a message has no author', async () => {
      const fixture = await createChat({
        messages: [message('m1', 'user', 'Hi'), message('m2', 'agent', 'Hello')],
      });
      const articles = Array.from(root(fixture).querySelectorAll<HTMLElement>('article.chat__msg'));

      expect(articles[0].querySelector('.chat__msg-role')?.textContent).toBe('You');
      expect(articles[1].querySelector('cac-role-badge')).not.toBeNull();
      expect(root(fixture).querySelector('[data-testid="participant-avatar"]')).toBeNull();
    });
  });

  describe('@ mentions', () => {
    it('completes an @handle with the arrow keys and Enter', async () => {
      const fixture = await createChat({ mentionCandidates: CANDIDATES });
      const inserted: ChatMentionInserted[] = [];
      const submitted: ChatSubmitEvent[] = [];
      fixture.componentInstance.mentionInserted.subscribe((e) => inserted.push(e));
      fixture.componentInstance.submitMessage.subscribe((e) => submitted.push(e));

      await type(fixture, 'Please ask @');
      expect(options(fixture).map((el) => el.dataset['participantId'])).toEqual([
        'member-ada',
        'member-bo',
        'member-cy',
      ]);
      expect(input(fixture).getAttribute('aria-activedescendant')).toBe(options(fixture)[0].id);

      const down = await key(fixture, 'ArrowDown');
      expect(down.defaultPrevented).toBe(true);
      expect(options(fixture)[1].getAttribute('aria-selected')).toBe('true');
      await key(fixture, 'ArrowDown');
      await key(fixture, 'ArrowUp');
      expect(input(fixture).getAttribute('aria-activedescendant')).toBe(options(fixture)[1].id);

      const enter = await key(fixture, 'Enter');
      expect(enter.defaultPrevented).toBe(true);
      expect(input(fixture).value).toBe('Please ask @bo ');
      expect(fixture.componentInstance.draftText).toBe('Please ask @bo ');
      expect(inserted).toEqual([{ participantId: 'member-bo' }]);
      expect(submitted).toEqual([]);
      expect(root(fixture).querySelector('[data-testid="chat-mention-list"]')).toBeNull();
    });

    it('filters by handle, name and role', async () => {
      const fixture = await createChat({ mentionCandidates: CANDIDATES });

      await type(fixture, '@plan');
      expect(options(fixture).map((el) => el.dataset['participantId'])).toEqual(['member-bo']);
      await type(fixture, '@ad');
      expect(options(fixture).map((el) => el.dataset['participantId'])).toEqual([
        'member-ada',
        'member-cy',
      ]);
      await type(fixture, '@zzz');
      expect(root(fixture).querySelector('[data-testid="chat-mention-list"]')).toBeNull();
    });

    it('closes with Esc without stopping the reply or sending', async () => {
      const fixture = await createChat({
        mentionCandidates: CANDIDATES,
        pending: true,
        stoppable: true,
      });
      let stops = 0;
      fixture.componentInstance.stopRequested.subscribe(() => stops++);

      await type(fixture, '@a');
      expect(root(fixture).querySelector('[data-testid="chat-mention-list"]')).not.toBeNull();
      const esc = await key(fixture, 'Escape');

      expect(esc.defaultPrevented).toBe(true);
      expect(root(fixture).querySelector('[data-testid="chat-mention-list"]')).toBeNull();
      expect(input(fixture).getAttribute('aria-activedescendant')).toBeNull();
      expect(input(fixture).value).toBe('@a');
      expect(stops).toBe(0);
    });

    it('shows the reason of a disabled candidate and cannot choose it', async () => {
      const fixture = await createChat({ mentionCandidates: CANDIDATES });
      const inserted: ChatMentionInserted[] = [];
      fixture.componentInstance.mentionInserted.subscribe((e) => inserted.push(e));

      await type(fixture, 'ask @cy');
      const [option] = options(fixture);
      expect(option.dataset['participantId']).toBe('member-cy');
      expect(option.getAttribute('aria-disabled')).toBe('true');
      expect(option.querySelector('[data-testid="chat-mention-reason"]')?.textContent).toContain(
        'Paused by the owner',
      );

      await key(fixture, 'Enter');
      await key(fixture, 'Tab');
      option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      await fixture.whenStable();

      expect(input(fixture).value).toBe('ask @cy');
      expect(inserted).toEqual([]);
      expect(options(fixture)).toHaveLength(1);
    });

    it('chooses a candidate with the mouse', async () => {
      const fixture = await createChat({ mentionCandidates: CANDIDATES });
      const inserted: ChatMentionInserted[] = [];
      fixture.componentInstance.mentionInserted.subscribe((e) => inserted.push(e));

      await type(fixture, '@');
      options(fixture)[0].dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
      );
      await fixture.whenStable();

      expect(input(fixture).value).toBe('@ada ');
      expect(inserted).toEqual([{ participantId: 'member-ada' }]);
    });

    it('does not open without candidates and Enter still sends', async () => {
      const fixture = await createChat();
      const submitted: ChatSubmitEvent[] = [];
      fixture.componentInstance.submitMessage.subscribe((e) => submitted.push(e));

      await type(fixture, 'mail @ada');
      expect(root(fixture).querySelector('[data-testid="chat-mention-list"]')).toBeNull();
      await key(fixture, 'Enter');
      expect(submitted.map((e) => e.text)).toEqual(['mail @ada']);
    });
  });

  describe('recipient chip', () => {
    function chip(fixture: ComponentFixture<ChatComponent>): HTMLButtonElement {
      return root(fixture).querySelector<HTMLButtonElement>('[data-testid="chat-recipient-chip"]')!;
    }

    async function choose(fixture: ComponentFixture<ChatComponent>, id: string): Promise<void> {
      chip(fixture).click();
      await fixture.whenStable();
      root(fixture)
        .querySelector<HTMLButtonElement>(`[data-testid="chat-recipient-option-${id}"]`)!
        .click();
      await fixture.whenStable();
    }

    it('is hidden without recipient and candidates', async () => {
      const fixture = await createChat();
      expect(root(fixture).querySelector('[data-testid="chat-recipient"]')).toBeNull();
    });

    it('reads To @handle · reason with a screen-reader label', async () => {
      const fixture = await createChat({
        mentionCandidates: CANDIDATES,
        recipient: ada,
        recipientReason: 'owns the review scope',
      });
      const el = chip(fixture);

      expect(el.querySelector('.recipient-chip__prefix')?.textContent).toBe('To');
      expect(el.querySelector('[data-testid="chat-recipient-label"]')?.textContent).toBe('@ada');
      expect(
        el
          .querySelector('[data-testid="chat-recipient-reason"]')
          ?.textContent?.replace(/\s+/g, ' '),
      ).toBe('· owns the review scope');
      expect(el.querySelector('[data-testid="participant-avatar"]')).not.toBeNull();
      expect(el.getAttribute('aria-label')).toBe(
        'Recipient: @ada (Ada Lovelace) · owns the review scope. Change recipient',
      );
      expect(el.getAttribute('aria-haspopup')).toBe('menu');
      expect(el.getAttribute('aria-expanded')).toBe('false');
    });

    it('lists the candidates and Studio chat, and emits once per change', async () => {
      const fixture = await createChat({
        mentionCandidates: CANDIDATES,
        recipient: ada,
        recipientReason: 'owns the review scope',
      });
      const changes: ChatRecipientChange[] = [];
      fixture.componentInstance.recipientChanged.subscribe((e) => changes.push(e));

      chip(fixture).click();
      await fixture.whenStable();
      const menu = root(fixture).querySelector<HTMLElement>('[data-testid="chat-recipient-menu"]')!;
      expect(menu.getAttribute('role')).toBe('menu');
      expect(chip(fixture).getAttribute('aria-expanded')).toBe('true');
      const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitemradio"]'));
      expect(items.map((el) => el.dataset['testid'])).toEqual([
        'chat-recipient-option-member-ada',
        'chat-recipient-option-member-bo',
        'chat-recipient-option-member-cy',
        'chat-recipient-option-studio-chat',
      ]);
      expect(items[0].getAttribute('aria-checked')).toBe('true');
      expect(items[2].getAttribute('aria-disabled')).toBe('true');
      expect(items[2].textContent).toContain('Paused by the owner');
      expect(items[3].textContent?.trim()).toBe('Studio chat');

      // Choosing the current recipient is no change.
      items[0].click();
      await fixture.whenStable();
      expect(changes).toEqual([]);
      expect(root(fixture).querySelector('[data-testid="chat-recipient-menu"]')).toBeNull();

      await choose(fixture, 'member-bo');
      expect(changes).toEqual([{ participantId: 'member-bo' }]);
      expect(chip(fixture).textContent).toContain('@bo');

      // The same choice again emits nothing; a disabled candidate neither.
      await choose(fixture, 'member-bo');
      chip(fixture).click();
      await fixture.whenStable();
      root(fixture)
        .querySelector<HTMLButtonElement>('[data-testid="chat-recipient-option-member-cy"]')!
        .click();
      await fixture.whenStable();
      expect(changes).toEqual([{ participantId: 'member-bo' }]);

      // The switch to the Studio chat emits null once.
      root(fixture)
        .querySelector<HTMLButtonElement>('[data-testid="chat-recipient-option-studio-chat"]')!
        .click();
      await fixture.whenStable();
      await choose(fixture, 'studio-chat');
      expect(changes).toEqual([{ participantId: 'member-bo' }, { participantId: null }]);
      expect(chip(fixture).textContent).toContain('Studio chat');

      // The host binds the new recipient: no echo emission.
      fixture.componentRef.setInput('recipient', null);
      await fixture.whenStable();
      expect(changes).toHaveLength(2);
    });

    it('closes the menu with Esc and moves focus with the arrow keys', async () => {
      const fixture = await createChat({ mentionCandidates: CANDIDATES, recipient: bo });
      chip(fixture).click();
      await fixture.whenStable();
      await Promise.resolve();
      const menu = root(fixture).querySelector<HTMLElement>('[data-testid="chat-recipient-menu"]')!;
      const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitemradio"]'));
      expect(document.activeElement).toBe(items[1]);

      items[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      expect(document.activeElement).toBe(items[2]);

      items[2].dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      await fixture.whenStable();
      await Promise.resolve();
      expect(root(fixture).querySelector('[data-testid="chat-recipient-menu"]')).toBeNull();
      expect(document.activeElement).toBe(chip(fixture));
    });
  });
});
