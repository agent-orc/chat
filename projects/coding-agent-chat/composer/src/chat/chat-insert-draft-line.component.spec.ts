/** `<cac-chat>.insertDraftLine`: the prefill used by artifact click comments. */
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import type { ChatSubmitEvent } from 'coding-agent-chat/core';
import { ChatComponent } from './chat.component';

async function createChat() {
  const fixture = TestBed.createComponent(ChatComponent);
  fixture.componentRef.setInput('allowAttachments', false);
  await fixture.whenStable();
  const textarea = (fixture.nativeElement as HTMLElement).querySelector('textarea')!;
  return { fixture, chat: fixture.componentInstance, textarea };
}

describe('ChatComponent.insertDraftLine', () => {
  it('fills an empty draft, focuses the input and puts the caret at the end', async () => {
    const { fixture, chat, textarea } = await createChat();
    chat.insertDraftLine('Comment on Start trial: ');
    await fixture.whenStable();
    expect(textarea.value).toBe('Comment on Start trial: ');
    expect(chat.draftText).toBe('Comment on Start trial: ');
    expect(document.activeElement).toBe(textarea);
    expect(textarea.selectionStart).toBe(textarea.value.length);
  });

  it('keeps typed text and sends the completed comment as the next message', async () => {
    const { fixture, chat, textarea } = await createChat();
    textarea.value = 'Two notes';
    textarea.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    chat.insertDraftLine('Comment on Header: ');
    await fixture.whenStable();
    expect(textarea.value).toBe('Two notes\nComment on Header: ');

    textarea.value += 'make it sticky';
    textarea.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    const sent: ChatSubmitEvent[] = [];
    chat.submitMessage.subscribe((e) => sent.push(e));
    (fixture.nativeElement as HTMLElement)
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { cancelable: true }));
    expect(sent.map((e) => e.text)).toEqual(['Two notes\nComment on Header: make it sticky']);
  });
});
