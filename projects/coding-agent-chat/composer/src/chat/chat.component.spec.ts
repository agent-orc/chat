/**
 * Specs for the reusable <cac-chat> surface: empty state, message rendering,
 * submitMessage emission, draft-attachment staging, and toolbar behaviour.
 */
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ChatComposerContext,
  ChatContextAttachment,
  ChatContextUsage,
  ChatMessage,
  ChatModelControl,
  ChatModelSelection,
  ChatPermissionControl,
  ChatSubmitEvent,
  ChatToolbarItem,
} from 'coding-agent-chat/core';
import { ChatComponent } from './chat.component';
import { CHAT_TURN_METADATA_OPTIONS } from 'coding-agent-chat/shared';

const message = (
  id: string,
  role: ChatMessage['role'],
  text: string,
  timestamp = '2026-01-01T10:00:00.000Z',
): ChatMessage => ({ id, role, text, timestamp });

async function createChat(
  inputs: Record<string, unknown> = {},
): Promise<ComponentFixture<ChatComponent>> {
  const fixture = TestBed.createComponent(ChatComponent);
  for (const [key, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(key, value);
  }
  await fixture.whenStable();
  return fixture;
}

function query<T extends Element>(
  fixture: ComponentFixture<ChatComponent>,
  selector: string,
): T | null {
  return (fixture.nativeElement as HTMLElement).querySelector<T>(selector);
}

const TURN_PROVENANCE: ChatMessage['provenance'] = {
  cli: 'Codex CLI',
  provider: 'OpenAI',
  model: 'gpt-5.4-mini',
  thinkingLevel: 'high',
  durationMs: 98_000,
  tokenUsage: {
    inputTokens: 12_345,
    outputTokens: 6_789,
    reasoningTokens: 432,
    totalTokens: 19_566,
    cost: 0.1234,
  },
  taskKey: 'CAC-6',
  taskId: '000',
  project: 'coding-agent-chat',
  contextKey: 'conversation',
  contextType: 'task',
  turnId: 'turn-77',
  sessionId: 'sess-abc',
  runId: 7,
  navigationContext: ['project chat', 'side sheet'],
};

/** Type into the composer textarea through the DOM so ngModel updates. */
async function typeDraft(
  fixture: ComponentFixture<ChatComponent>,
  text: string,
): Promise<HTMLTextAreaElement> {
  const textarea = query<HTMLTextAreaElement>(fixture, '[data-testid="chat-input"]')!;
  textarea.value = text;
  textarea.dispatchEvent(new Event('input'));
  await fixture.whenStable();
  return textarea;
}

/** Simulate a file drop without a real DataTransfer (jsdom has none). */
function dropFiles(fixture: ComponentFixture<ChatComponent>, files: File[]): void {
  fixture.componentInstance.onDrop({
    dataTransfer: { files },
    preventDefault: () => {},
  } as unknown as DragEvent);
}

const pngFile = (name = 'shot.png', bytes = 16): File =>
  new File([new Uint8Array(bytes)], name, { type: 'image/png' });

describe('ChatComponent', () => {
  it('shows partial turn metadata only when the mode declares its fields', async () => {
    const turn = message('turn-1', 'agent', 'Answer');
    turn.turnMetadata = {
      mode: 'chat-session',
      model: 'gpt-example',
      tokens: { output: 7 },
      cost: { amount: 0.02, currency: 'USD' },
    };
    const withoutCapabilities = await createChat({ messages: [turn] });
    expect(query(withoutCapabilities, '[data-testid="turn-metadata-line"]')).toBeNull();
    withoutCapabilities.destroy();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: CHAT_TURN_METADATA_OPTIONS,
          useValue: {
            capabilities: { 'chat-session': { fields: ['model', 'tokens.output'] } },
          },
        },
      ],
    });
    const fixture = await createChat({ messages: [turn] });
    expect(query(fixture, '[data-testid="turn-metadata-line"]')?.textContent).toContain('output 7');
    expect(query(fixture, '[data-testid="turn-metadata-line"]')?.textContent).not.toContain('USD');
    expect(query(fixture, '[data-testid="chat-metadata-summary"]')?.textContent).toContain(
      '1 turn',
    );
  });
  beforeEach(() => {
    // jsdom has no object-URL implementation; the draft-staging path needs one.
    let counter = 0;
    Object.assign(URL, {
      createObjectURL: vi.fn(() => `blob:test-${++counter}`),
      revokeObjectURL: vi.fn(),
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn(() => Promise.resolve()),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders the configured empty state when there are no messages or events', async () => {
    const fixture = await createChat({ emptyState: 'Nothing here yet.' });

    expect(query(fixture, '[data-testid="chat-empty"]')?.textContent?.trim()).toBe(
      'Nothing here yet.',
    );
    expect(query(fixture, '[data-testid="chat-msg-user"]')).toBeNull();
  });

  it('renders no body strip at all when there are no messages and emptyState is blank', async () => {
    const fixture = await createChat({ emptyState: '' });

    expect(query(fixture, '[data-testid="chat-empty"]')).toBeNull();
    expect(query(fixture, '[data-testid="chat-body"]')).toBeNull();
  });

  it('renders the message list with role-specific rows and a role badge for agent turns', async () => {
    const fixture = await createChat({
      messages: [
        message('m1', 'user', 'Hello **world**', '2026-01-01T10:00:00.000Z'),
        message('m2', 'agent', 'On it.', '2026-01-01T10:01:00.000Z'),
      ],
    });

    expect(query(fixture, '[data-testid="chat-empty"]')).toBeNull();
    const userRow = query(fixture, '[data-testid="chat-msg-user"]')!;
    const agentRow = query(fixture, '[data-testid="chat-msg-agent"]')!;
    expect(userRow.querySelector('.chat__msg-role')?.textContent?.trim()).toBe('You');
    expect(userRow.textContent).toContain('world');
    // Agent turns get the workforce badge instead of a plain label;
    // the bare 'agent' author resolves to the Task Executor.
    expect(agentRow.querySelector('[data-testid="role-badge-task-executor"]')).toBeTruthy();
    expect(agentRow.textContent).toContain('On it.');
    expect(query(fixture, '[data-testid="chat-msg-details-toggle-m2"]')).toBeNull();
  });

  it('renders long messages completely with no collapse affordance', async () => {
    const fixture = await createChat({
      messages: [
        message('m1', 'agent', Array.from({ length: 34 }, (_, i) => `line ${i + 1}`).join('\n')),
      ],
    });

    const row = query(fixture, '[data-testid="chat-msg-agent"]')!;
    expect(row.textContent).toContain('line 34');
    expect(query(fixture, '[data-testid="chat-msg-toggle-m1"]')).toBeNull();
    expect(query(fixture, '.chat__msg-body--collapsed')).toBeNull();
  });

  it('renders migrated attachment tombstones as explicitly unavailable', async () => {
    const archived = message('m1', 'user', 'Old screenshot');
    archived.attachments = [
      {
        kind: 'unavailable',
        alt: 'deleted screenshot',
        reason: 'legacy-not-found',
        legacyUrl: 'attachments/deleted.png',
      },
    ];
    const fixture = await createChat({ messages: [archived] });

    expect(query(fixture, '[data-testid="chat-msg-attachment-image"]')).toBeNull();
    expect(query(fixture, '[data-testid="chat-msg-attachment-status"]')?.textContent).toContain(
      'Unavailable: legacy-not-found',
    );
    expect(query(fixture, '.chat__msg-attachment-name')?.textContent).toContain(
      'deleted screenshot',
    );
  });

  it('keeps a single jump-to-latest click pinned through tall lazy layout growth', async () => {
    let intersectionCallback: IntersectionObserverCallback | undefined;
    const observe = vi.fn();
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: IntersectionObserverCallback) {
          intersectionCallback = callback;
        }
        observe = observe;
        unobserve(): void {}
        disconnect(): void {}
        takeRecords(): IntersectionObserverEntry[] {
          return [];
        }
      },
    );

    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 1;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback): number => {
      const id = nextFrame++;
      frames.set(id, callback);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number): void => {
      frames.delete(id);
    });
    const flushFrames = (): void => {
      while (frames.size > 0) {
        const pending = [...frames.values()];
        frames.clear();
        pending.forEach((callback) => callback(0));
      }
    };

    const fixture = await createChat({
      messages: [message('m1', 'agent', 'A tall response with a lazy image')],
    });
    const body = query<HTMLElement>(fixture, '[data-testid="chat-body"]')!;
    const anchor = query<HTMLElement>(fixture, '[data-testid="chat-latest-anchor"]')!;
    expect(observe).toHaveBeenCalledWith(anchor);

    // jsdom has no layout. Model a large scroll container and browser-style
    // scrollTop clamping so a write of scrollHeight lands at its real maximum.
    const state = { scrollHeight: 4_000, clientHeight: 400, scrollTop: 3_600 };
    Object.defineProperties(body, {
      scrollHeight: { configurable: true, get: () => state.scrollHeight },
      clientHeight: { configurable: true, get: () => state.clientHeight },
      scrollTop: {
        configurable: true,
        get: () => state.scrollTop,
        set: (value: number) => {
          state.scrollTop = Math.max(0, Math.min(value, state.scrollHeight - state.clientHeight));
        },
      },
    });
    const reportAnchorOutsideViewport = (): void => {
      intersectionCallback!(
        [
          {
            target: anchor,
            isIntersecting: false,
            intersectionRatio: 0,
          } as unknown as IntersectionObserverEntry,
        ],
        undefined as unknown as IntersectionObserver,
      );
    };

    // Establish the current bottom, then deliberately scroll far enough up to
    // reveal and click the jump control.
    flushFrames();
    fixture.componentInstance.onBodyScroll();
    body.scrollTop = 800;
    fixture.componentInstance.onBodyScroll();
    fixture.detectChanges();
    query<HTMLButtonElement>(fixture, '[data-testid="chat-jump-bottom"]')!.click();
    fixture.detectChanges();
    // Jump-to-latest is an immediate action, not a deferred rAF-only hint.
    expect(state.scrollTop).toBe(3_600);
    flushFrames();
    expect(state.scrollTop).toBe(3_600);

    // The image resolves later and adds 3,000px without a message mutation.
    // Moving the end sentinel out of view must continue the SAME jump rather
    // than requiring a second click.
    state.scrollHeight = 7_000;
    reportAnchorOutsideViewport();
    flushFrames();
    expect(state.scrollTop).toBe(6_600);

    // The same anchoring session remains reliable while more content streams.
    state.scrollHeight = 7_800;
    reportAnchorOutsideViewport();
    flushFrames();
    expect(state.scrollTop).toBe(7_400);

    // A real upward user move still releases following immediately.
    body.scrollTop = 1_200;
    fixture.componentInstance.onBodyScroll();
    state.scrollHeight = 9_000;
    reportAnchorOutsideViewport();
    flushFrames();
    expect(state.scrollTop).toBe(1_200);
  });

  it('keeps an unsent draft when the host replaces the conversation messages', async () => {
    const fixture = await createChat({ messages: [message('a', 'user', 'First conversation')] });
    const submissions: ChatSubmitEvent[] = [];
    fixture.componentInstance.submitMessage.subscribe((event) => submissions.push(event));
    await typeDraft(fixture, 'still writing');
    fixture.componentRef.setInput('messages', [message('b', 'user', 'Second conversation')]);
    await fixture.whenStable();

    expect(query<HTMLTextAreaElement>(fixture, '[data-testid="chat-input"]')!.value).toBe(
      'still writing',
    );
    expect(submissions).toEqual([]);
  });

  it('emits submitMessage with the trimmed draft and resets the composer', async () => {
    const fixture = await createChat();
    const emissions: ChatSubmitEvent[] = [];
    fixture.componentInstance.submitMessage.subscribe((e) => emissions.push(e));

    const sendBtn = query<HTMLButtonElement>(fixture, '[data-testid="chat-send"]')!;
    expect(sendBtn.disabled).toBe(true); // empty draft cannot be sent

    await typeDraft(fixture, '  hello world  ');
    expect(sendBtn.disabled).toBe(false);

    query<HTMLFormElement>(fixture, 'form.chat__composer')!.dispatchEvent(
      new Event('submit', { cancelable: true }),
    );
    await fixture.whenStable();

    expect(emissions).toHaveLength(1);
    expect(emissions[0]).toEqual({ text: 'hello world', attachments: [] });
    expect(fixture.componentInstance.draftText).toBe('');
    expect(sendBtn.disabled).toBe(true);
  });

  it('keeps composer arrow keys native and contains them inside the chat', async () => {
    const fixture = await createChat();
    const textarea = await typeDraft(fixture, 'first line\nsecond line');
    const embeddingKeydown = vi.fn();
    (fixture.nativeElement as HTMLElement).addEventListener('keydown', embeddingKeydown);
    textarea.setSelectionRange(2, 2);

    for (const key of ['ArrowUp', 'ArrowDown']) {
      const event = new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
      });
      textarea.dispatchEvent(event);

      // jsdom does not perform the browser's default caret move. Leaving the
      // event uncancelled (and the range unmodified by the component) is the
      // testable contract that lets the browser or host history handler do it.
      expect(event.defaultPrevented).toBe(false);
      expect(textarea.selectionStart).toBe(2);
      expect(textarea.selectionEnd).toBe(2);
    }
    expect(embeddingKeydown).not.toHaveBeenCalled();
  });

  it('sends on Enter but not on Shift+Enter', async () => {
    const fixture = await createChat();
    const emissions: ChatSubmitEvent[] = [];
    fixture.componentInstance.submitMessage.subscribe((e) => emissions.push(e));

    const textarea = await typeDraft(fixture, 'line one');
    textarea.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, cancelable: true }),
    );
    await fixture.whenStable();
    expect(emissions).toHaveLength(0);

    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    await fixture.whenStable();
    expect(emissions).toHaveLength(1);
    expect(emissions[0].text).toBe('line one');
  });

  it('does not emit while disabled', async () => {
    const fixture = await createChat({ disabled: true });
    const emissions: ChatSubmitEvent[] = [];
    fixture.componentInstance.submitMessage.subscribe((e) => emissions.push(e));

    fixture.componentInstance.draftText = 'blocked';
    fixture.componentInstance.onSubmit(new Event('submit', { cancelable: true }));

    expect(emissions).toHaveLength(0);
  });

  it('stages dropped images as draft attachments and includes them in the submit', async () => {
    const fixture = await createChat();
    const emissions: ChatSubmitEvent[] = [];
    fixture.componentInstance.submitMessage.subscribe((e) => emissions.push(e));

    dropFiles(fixture, [
      pngFile('screen-grab.png'),
      new File(['x'], 'notes.txt', { type: 'text/plain' }),
    ]);
    await fixture.whenStable();

    // Only the image survives the filter; alt derives from the file stem.
    const drafts = fixture.componentInstance.drafts();
    expect(drafts).toHaveLength(1);
    expect(drafts[0].alt).toBe('screen-grab');
    expect(query(fixture, '[data-testid="chat-drafts"]')?.textContent).toContain('screen-grab');
    // A staged attachment alone is submittable (no text required).
    expect(query<HTMLButtonElement>(fixture, '[data-testid="chat-send"]')!.disabled).toBe(false);

    query<HTMLFormElement>(fixture, 'form.chat__composer')!.dispatchEvent(
      new Event('submit', { cancelable: true }),
    );
    await fixture.whenStable();

    expect(emissions).toHaveLength(1);
    expect(emissions[0].text).toBe('');
    expect(emissions[0].attachments).toHaveLength(1);
    expect(emissions[0].attachments[0].alt).toBe('screen-grab');
    expect(fixture.componentInstance.drafts()).toHaveLength(0);
  });

  it('rejects attachments above maxAttachmentBytes with an inline error', async () => {
    const fixture = await createChat({ maxAttachmentBytes: 8 });

    dropFiles(fixture, [pngFile('huge.png', 64)]);
    await fixture.whenStable();

    expect(fixture.componentInstance.drafts()).toHaveLength(0);
    expect(fixture.componentInstance.attachmentError()).toContain('Image too large');
    expect(query(fixture, '.chat__attachment-error')?.textContent).toContain('Image too large');
  });

  it('removing a staged draft revokes its preview URL', async () => {
    const fixture = await createChat();
    dropFiles(fixture, [pngFile()]);
    await fixture.whenStable();

    const draft = fixture.componentInstance.drafts()[0];
    fixture.componentInstance.removeDraftAttachment(draft.id);
    await fixture.whenStable();

    expect(fixture.componentInstance.drafts()).toHaveLength(0);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(draft.previewUrl);
    expect(query(fixture, '[data-testid="chat-drafts"]')).toBeNull();
  });

  it('renders host-owned context attachments as removable chips above the textarea', async () => {
    const contextAttachments: readonly ChatContextAttachment[] = [
      { id: 'api', label: 'api.md', hint: 'REST contract' },
      { id: 'schema', label: 'schema.sql' },
    ];
    const fixture = await createChat({ contextAttachments });

    const row = query(fixture, '[data-testid="chat-context-attachments"]')!;
    const composerRow = query(fixture, '.chat__composer-row')!;
    expect(row.querySelector('.chat__context-attachments-prefix')?.textContent?.trim()).toBe(
      'Context',
    );
    expect(row.querySelector('[data-testid="chat-context-attachment-api"]')?.textContent).toContain(
      'api.md',
    );
    expect(
      row.querySelector('[data-testid="chat-context-attachment-schema"]')?.textContent,
    ).toContain('schema.sql');
    expect(
      row.compareDocumentPosition(composerRow) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('emits the context attachment id from a chip remove request', async () => {
    const fixture = await createChat({
      contextAttachments: [{ id: 'api', label: 'api.md' } satisfies ChatContextAttachment],
    });
    const removed: string[] = [];
    fixture.componentInstance.contextAttachmentRemoved.subscribe((id) => removed.push(id));

    query<HTMLButtonElement>(
      fixture,
      '[data-testid="chat-context-attachment-remove-api"]',
    )!.click();
    await fixture.whenStable();

    expect(removed).toEqual(['api']);
  });

  it('emits contextAttachmentAddRequested from the chip-row add affordance', async () => {
    const fixture = await createChat({
      contextAttachments: [{ id: 'api', label: 'api.md' } satisfies ChatContextAttachment],
    });
    let addRequests = 0;
    fixture.componentInstance.contextAttachmentAddRequested.subscribe(() => (addRequests += 1));

    query<HTMLButtonElement>(fixture, '[data-testid="chat-context-attachment-add"]')!.click();
    await fixture.whenStable();

    expect(addRequests).toBe(1);
  });

  it('shows the context add affordance in the footer when there are no context chips', async () => {
    const fixture = await createChat();
    let addRequests = 0;
    fixture.componentInstance.contextAttachmentAddRequested.subscribe(() => (addRequests += 1));

    const foot = query(fixture, '[data-testid="chat-composer-foot"]')!;
    const add = query<HTMLButtonElement>(fixture, '[data-testid="chat-context-attachment-add"]')!;
    expect(foot.contains(add)).toBe(true);

    add.click();
    await fixture.whenStable();
    expect(addRequests).toBe(1);
  });

  it('keeps the composer footer visible and places Send last in its right-side actions', async () => {
    const fixture = await createChat();

    const foot = query<HTMLElement>(fixture, '[data-testid="chat-composer-foot"]')!;
    const footEnd = foot.querySelector<HTMLElement>('.chat__composer-foot-end')!;
    const send = query<HTMLButtonElement>(fixture, '[data-testid="chat-send"]')!;
    const attach = query<HTMLButtonElement>(fixture, '[data-testid="chat-attach"]')!;
    expect(getComputedStyle(foot).display).toBe('flex');
    expect(footEnd.lastElementChild).toBe(send);
    expect(foot.querySelector('.chat__composer-foot-start')?.contains(attach)).toBe(true);
    expect(query(fixture, '.chat__composer-row [data-testid="chat-send"]')).toBeNull();
    expect(query(fixture, '.chat__composer-actions')).toBeNull();
  });

  it('renders toolbar items plus context and routing labels, and emits toolbarAction on click', async () => {
    const start: ChatToolbarItem[] = [{ id: 'ref', glyph: '#', label: 'Reference a task' }];
    const end: ChatToolbarItem[] = [
      { id: 'slash', glyph: '/', label: 'Quick action', variant: 'pill' },
    ];
    const fixture = await createChat({
      toolbarStart: start,
      toolbarEnd: end,
      contextLabel: 'acme-website · Fix login redirect',
      routingLabel: 'routing: Codex',
    });
    const actions: { id: string }[] = [];
    fixture.componentInstance.toolbarAction.subscribe((a) => actions.push(a));

    expect(query(fixture, '[data-testid="chat-toolbar"]')).toBeTruthy();
    const refBtn = query<HTMLButtonElement>(fixture, '[data-testid="chat-toolbar-ref"]')!;
    expect(refBtn.textContent?.trim()).toBe('#');
    expect(refBtn.getAttribute('aria-label')).toBe('Reference a task');
    expect(
      query(fixture, '[data-testid="chat-toolbar-slash"]')?.classList.contains(
        'chat__toolbar-btn--pill',
      ),
    ).toBe(true);
    expect(query(fixture, '[data-testid="chat-toolbar-context"]')?.textContent?.trim()).toBe(
      'acme-website · Fix login redirect',
    );
    expect(query(fixture, '[data-testid="chat-toolbar-routing"]')?.textContent?.trim()).toBe(
      'routing: Codex',
    );

    refBtn.click();
    await fixture.whenStable();
    expect(actions).toEqual([{ id: 'ref' }]);
  });

  it('hides the toolbar row entirely when no toolbar inputs are set', async () => {
    const fixture = await createChat();
    expect(query(fixture, '[data-testid="chat-toolbar"]')).toBeNull();
  });

  it('shows the toolbar row for contextLabel alone, with no other toolbar inputs', async () => {
    const fixture = await createChat({ contextLabel: 'conversation-lab · Live scenario' });
    expect(query(fixture, '[data-testid="chat-toolbar-context"]')?.textContent?.trim()).toBe(
      'conversation-lab · Live scenario',
    );
  });

  const MODEL_CONTROL: ChatModelControl = {
    cliOptions: [{ id: 'claude', label: 'Claude Code', icon: '✳' }],
    cliType: 'claude',
    model: 'claude-sonnet-5',
    catalog: [
      { id: 'claude-sonnet-5', label: 'Claude Sonnet 5', isDefault: true },
      { id: 'claude-opus-4-8', label: 'Claude Opus 4.8' },
    ],
  };
  const PERMISSION_CONTROL: ChatPermissionControl = {
    options: [
      { id: 'yolo', label: 'YOLO', tone: 'warn' },
      { id: 'read-only', label: 'Read-only' },
    ],
    value: 'yolo',
  };
  const CONTEXT_USAGE: ChatContextUsage = { usedTokens: 76_400, maxTokens: 200_000 };
  const COMPOSER_CONTEXT: ChatComposerContext = {
    project: 'coding-agent-chat',
    surface: 'orchestrator',
    detail: 'CAC-11',
  };

  it('renders a typed composer context in the standard footer', async () => {
    const fixture = await createChat({ composerContext: COMPOSER_CONTEXT });

    expect(query(fixture, '[data-testid="chat-composer-context"]')).toBeTruthy();
    expect(
      query(fixture, '[data-testid="chat-composer-context-project"]')?.textContent?.trim(),
    ).toBe('coding-agent-chat');
    expect(
      query(fixture, '[data-testid="chat-composer-context-surface"]')?.textContent?.trim(),
    ).toBe('orchestrator');
    expect(
      query(fixture, '[data-testid="chat-composer-context-detail"]')?.textContent?.trim(),
    ).toBe('CAC-11');
  });

  it('shows the model selector by default once the host supplies its config', async () => {
    const fixture = await createChat({ modelControl: MODEL_CONTROL });
    expect(query(fixture, 'cac-model-selector')).toBeTruthy();
    // The chip renders the current model label.
    expect(query(fixture, '[data-testid="cac-model-selector-trigger"]')?.textContent).toContain(
      'sonnet 5',
    );
  });

  it('shows the context ring once the host supplies a usage snapshot', async () => {
    const fixture = await createChat({ contextUsage: CONTEXT_USAGE });
    expect(query(fixture, 'cac-context-ring')).toBeTruthy();
    expect(query(fixture, '[data-testid="cac-context-ring-percent"]')?.textContent).toContain(
      '38%',
    );
  });

  it('shows the permission select once the host supplies options', async () => {
    const fixture = await createChat({ permissionControl: PERMISSION_CONTROL });
    expect(query(fixture, 'cac-permission-select')).toBeTruthy();
  });

  it('hides a control on demand even when its data is present', async () => {
    const fixture = await createChat({
      modelControl: MODEL_CONTROL,
      showModelControl: false,
      contextUsage: CONTEXT_USAGE,
      showContextRing: false,
      permissionControl: PERMISSION_CONTROL,
      showPermissionControl: false,
    });
    expect(query(fixture, 'cac-model-selector')).toBeNull();
    expect(query(fixture, 'cac-context-ring')).toBeNull();
    expect(query(fixture, 'cac-permission-select')).toBeNull();
    // Controls can all be hidden independently; the action footer remains.
    expect(query(fixture, '[data-testid="chat-composer-foot"] cac-model-selector')).toBeNull();
  });

  it('renders no footer controls for a plain chat (dataless host unaffected)', async () => {
    const fixture = await createChat({ messages: [message('m1', 'user', 'hi')] });
    expect(query(fixture, 'cac-model-selector')).toBeNull();
    expect(query(fixture, 'cac-context-ring')).toBeNull();
    expect(query(fixture, 'cac-permission-select')).toBeNull();
  });

  it('forwards the built-in selector commit up as modelCommit', async () => {
    const fixture = await createChat({ modelControl: MODEL_CONTROL });
    const commits: ChatModelSelection[] = [];
    fixture.componentInstance.modelCommit.subscribe((c) => commits.push(c));
    // Drive the embedded selector directly (its own picker flow is covered by
    // the model-selector spec); assert cac-chat forwards the event.
    const trigger = query<HTMLButtonElement>(
      fixture,
      '[data-testid="cac-model-selector-trigger"]',
    )!;
    trigger.click();
    await fixture.whenStable();
    // Pick a DIFFERENT model than the committed one so the selector auto-commits.
    const pill = query<HTMLButtonElement>(
      fixture,
      '[data-testid="cac-model-selector-picker-model-claude-opus-4-8"]',
    )!;
    pill.click();
    await fixture.whenStable();
    expect(commits).toHaveLength(1);
    expect(commits[0].model).toBe('claude-opus-4-8');
  });

  it('renders a notice message as a centered divider instead of a bubble', async () => {
    const fixture = await createChat({
      messages: [
        message('m1', 'user', 'hi'),
        {
          ...message('n1', 'system', 'Model changed: Sonnet 5 → Opus 4.8'),
          presentation: 'notice' as const,
        },
      ],
    });
    const notice = query(fixture, '[data-testid="chat-notice"]');
    expect(notice).toBeTruthy();
    expect(notice?.textContent).toContain('Model changed: Sonnet 5 → Opus 4.8');
    // The notice replaces the bubble — no system-role article for this turn.
    expect(query(fixture, '[data-testid="chat-msg-system"]')).toBeNull();
  });

  it('shows compact provenance without a disclosure control on a normal message', async () => {
    const fixture = await createChat({
      messages: [
        {
          ...message('m1', 'agent', 'Working the task.'),
          provenance: TURN_PROVENANCE,
          attachments: [{ url: 'https://example.test/shot.png', alt: 'shot' }],
          error: 'Command failed: exit 1',
        },
      ],
    });

    const chips = Array.from(
      fixture.nativeElement.querySelectorAll('.chat__msg-meta-chip') as NodeListOf<HTMLElement>,
    ).map((el) => el.textContent ?? '');
    expect(chips.join(' | ')).toContain('Codex CLI');
    expect(chips.join(' | ')).toContain('gpt-5.4-mini');
    expect(query(fixture, '[data-testid="chat-msg-details-toggle-m1"]')).toBeNull();
    expect(query(fixture, '[data-testid="chat-msg-details-m1"]')).toBeNull();
  });

  it('renders legacy turns cleanly without metadata chrome', async () => {
    const fixture = await createChat({
      messages: [message('m1', 'orchestrator', 'Legacy turn with no provenance.')],
    });

    expect(query(fixture, '[data-testid="chat-msg-details-toggle-m1"]')).toBeNull();
    expect(query(fixture, '[data-testid="chat-msg-details-m1"]')).toBeNull();
    expect(query(fixture, '.chat__msg-meta-chip')).toBeNull();
  });
});

describe('ChatComponent stop and streaming', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('turns Send into an accessible Stop while a stoppable reply is pending', async () => {
    const fixture = await createChat({ pending: true, stoppable: true, stopLabel: 'Stop now' });
    const stops: number[] = [];
    fixture.componentInstance.stopRequested.subscribe(() => stops.push(stops.length));

    expect(query(fixture, '[data-testid="chat-send"]')).toBeNull();
    const stop = query<HTMLButtonElement>(fixture, '[data-testid="chat-stop"]')!;
    expect(stop.getAttribute('aria-label')).toBe('Stop reply');
    expect(stop.type).toBe('button');
    expect(stop.textContent?.trim()).toBe('Stop now');

    stop.click();
    expect(stops).toHaveLength(1);
    stop.click();
    expect(stops).toHaveLength(2);
  });

  it('keeps Stop available while the draft is disabled during the reply', async () => {
    const fixture = await createChat({ pending: true, stoppable: true, disabled: true });
    const stop = query<HTMLButtonElement>(fixture, '[data-testid="chat-stop"]')!;
    expect(stop.disabled).toBe(false);
  });

  it('requests a stop on Esc in the composer only while stoppable and pending', async () => {
    const fixture = await createChat({ pending: true, stoppable: true });
    let stops = 0;
    fixture.componentInstance.stopRequested.subscribe(() => stops++);
    const textarea = query<HTMLTextAreaElement>(fixture, '[data-testid="chat-input"]')!;
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    textarea.dispatchEvent(esc);
    expect(stops).toBe(1);
    expect(esc.defaultPrevented).toBe(true);

    fixture.componentRef.setInput('pending', false);
    await fixture.whenStable();
    expect(query(fixture, '[data-testid="chat-stop"]')).toBeNull();
    expect(query(fixture, '[data-testid="chat-send"]')).not.toBeNull();
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(stops).toBe(1);
  });

  it('keeps the plain pending Send button when stop is not enabled', async () => {
    const fixture = await createChat({ pending: true });
    let stops = 0;
    fixture.componentInstance.stopRequested.subscribe(() => stops++);
    expect(query(fixture, '[data-testid="chat-stop"]')).toBeNull();
    expect(query(fixture, '[data-testid="chat-send"]')?.textContent?.trim()).toBe('…');
    query<HTMLTextAreaElement>(fixture, '[data-testid="chat-input"]')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(stops).toBe(0);
  });

  it('renders a growing pending message in place and keeps following the bottom', async () => {
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 1;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback): number => {
      frames.set(nextFrame, callback);
      return nextFrame++;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number): void => {
      frames.delete(id);
    });
    const flushFrames = (): void => {
      while (frames.size > 0) {
        const pending = [...frames.values()];
        frames.clear();
        pending.forEach((callback) => callback(0));
      }
    };
    const streaming = (text: string): ChatMessage => ({
      ...message('reply', 'agent', text),
      pending: true,
    });

    const fixture = await createChat({
      messages: [message('q', 'user', 'Question'), streaming('First words')],
    });
    const body = query<HTMLElement>(fixture, '[data-testid="chat-body"]')!;
    const state = { scrollHeight: 1_000, clientHeight: 400, scrollTop: 600 };
    Object.defineProperties(body, {
      scrollHeight: { configurable: true, get: () => state.scrollHeight },
      clientHeight: { configurable: true, get: () => state.clientHeight },
      scrollTop: {
        configurable: true,
        get: () => state.scrollTop,
        set: (value: number) => {
          state.scrollTop = Math.max(0, Math.min(value, state.scrollHeight - state.clientHeight));
        },
      },
    });
    flushFrames();
    const article = query<HTMLElement>(fixture, '[data-turn-id="reply"]')!;
    expect(article.getAttribute('aria-busy')).toBe('true');

    state.scrollHeight = 1_600;
    fixture.componentRef.setInput('messages', [
      message('q', 'user', 'Question'),
      streaming('First words and many more streamed words'),
    ]);
    await fixture.whenStable();
    flushFrames();

    // Same DOM node, updated text, still pinned to the new bottom.
    expect(query<HTMLElement>(fixture, '[data-turn-id="reply"]')).toBe(article);
    expect(article.textContent).toContain('many more streamed words');
    expect(state.scrollTop).toBe(1_200);
    expect(fixture.componentInstance.stickToBottom()).toBe(true);
  });

  it('renders the flat turn metadata binding with its own capabilities', async () => {
    const fixture = await createChat({
      messages: [
        {
          ...message('m1', 'orchestrator', 'Done.'),
          metadata: {
            model: 'gpt-example',
            effort: 'medium',
            inputTokens: 10,
            outputTokens: 5,
            cost: 0.25,
            currency: 'USD',
            queueDurationMs: 3_000,
            runDurationMs: 4_000,
          },
          metadataCapabilities: {
            tokens: true,
            cost: true,
            reasoningTokens: false,
            queueDuration: true,
            runDuration: true,
            providerThreadId: false,
          },
        },
      ],
    });
    const line = query(fixture, '[data-testid="turn-metadata-line"]')?.textContent ?? '';
    expect(line).toContain('gpt-example');
    expect(line).toContain('medium');
    expect(line).toContain('15');
    expect(line).toContain('0.25 USD');
    expect(line).toContain('3.0 s');
    expect(line).toContain('4.0 s');
    expect(query(fixture, '[data-testid="chat-metadata-summary"]')?.textContent).toContain(
      '1 turn',
    );
  });
});

describe('ChatComponent queued follow-ups', () => {
  const queued = [
    { id: 'fu-1', text: 'first follow-up' },
    { id: 'fu-2', text: 'second follow-up' },
    { id: 'fu-3', text: 'third follow-up' },
  ];

  async function typeDraft(fixture: ComponentFixture<ChatComponent>, text: string): Promise<void> {
    const textarea = query<HTMLTextAreaElement>(fixture, '[data-testid="chat-input"]')!;
    textarea.value = text;
    textarea.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  it('keeps the draft enabled while pending and queues instead of sending', async () => {
    const fixture = await createChat({
      pending: true,
      disabled: true,
      stoppable: true,
      allowInputWhilePending: true,
    });
    const submitted: ChatSubmitEvent[] = [];
    const queuedOut: { id: string; text: string }[] = [];
    fixture.componentInstance.submitMessage.subscribe((e) => submitted.push(e));
    fixture.componentInstance.followUpQueued.subscribe((e) => queuedOut.push(e));

    const textarea = query<HTMLTextAreaElement>(fixture, '[data-testid="chat-input"]')!;
    expect(textarea.disabled).toBe(false);
    expect(query(fixture, '[data-testid="chat-stop"]')).not.toBeNull();
    await typeDraft(fixture, 'also check the tests');
    const queueButton = query<HTMLButtonElement>(fixture, '[data-testid="chat-queue-submit"]')!;
    expect(queueButton.disabled).toBe(false);
    expect(queueButton.getAttribute('aria-label')).toContain('Queue');
    queueButton.click();
    await fixture.whenStable();

    expect(submitted).toHaveLength(0);
    expect(queuedOut).toHaveLength(1);
    expect(queuedOut[0].text).toBe('also check the tests');
    expect(queuedOut[0].id).toMatch(/^fu-/);
    expect(textarea.value).toBe('');
  });

  it('still locks the draft while pending without allowInputWhilePending', async () => {
    const fixture = await createChat({ pending: true, disabled: true });
    expect(query<HTMLTextAreaElement>(fixture, '[data-testid="chat-input"]')!.disabled).toBe(true);
    expect(query(fixture, '[data-testid="chat-queue-submit"]')).toBeNull();
  });

  it('sends normally once the reply is no longer pending', async () => {
    const fixture = await createChat({ allowInputWhilePending: true });
    const submitted: ChatSubmitEvent[] = [];
    let queuedCount = 0;
    fixture.componentInstance.submitMessage.subscribe((e) => submitted.push(e));
    fixture.componentInstance.followUpQueued.subscribe(() => queuedCount++);
    await typeDraft(fixture, 'hello');
    query<HTMLButtonElement>(fixture, '[data-testid="chat-send"]')!.click();
    expect(submitted.map((e) => e.text)).toEqual(['hello']);
    expect(queuedCount).toBe(0);
  });

  it('renders queued follow-ups in the given order with labelled actions', async () => {
    const fixture = await createChat({ pending: true, queuedFollowUps: queued });
    const items = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('[data-testid="chat-queue-text"]'),
    ).map((el) => el.textContent?.trim());
    expect(items).toEqual(['first follow-up', 'second follow-up', 'third follow-up']);
    const section = query<HTMLElement>(fixture, '[data-testid="chat-queue"]')!;
    const titleId = section.getAttribute('aria-labelledby')!;
    expect(section.querySelector(`#${titleId}`)?.textContent).toContain('Queued · 3');
    const sendNow = query<HTMLButtonElement>(fixture, '[data-testid="chat-queue-send-now"]')!;
    expect(sendNow.getAttribute('aria-label')).toBe('Send now: first follow-up');
    expect(sendNow.type).toBe('button');

    fixture.componentRef.setInput('queuedFollowUps', [queued[2], queued[0]]);
    await fixture.whenStable();
    const reordered = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('[data-testid="chat-queue-item"]'),
    ).map((el) => el.getAttribute('data-follow-up-id'));
    expect(reordered).toEqual(['fu-3', 'fu-1']);
  });

  it('emits typed Send now and Remove outputs for the clicked item', async () => {
    const fixture = await createChat({ pending: true, queuedFollowUps: queued });
    const sendNow: string[] = [];
    const removed: string[] = [];
    fixture.componentInstance.followUpSendNow.subscribe((e) => sendNow.push(e.id));
    fixture.componentInstance.followUpRemoved.subscribe((e) => removed.push(e.id));
    const host = fixture.nativeElement as HTMLElement;
    host.querySelectorAll<HTMLButtonElement>('[data-testid="chat-queue-send-now"]')[1].click();
    host.querySelectorAll<HTMLButtonElement>('[data-testid="chat-queue-remove"]')[2].click();
    expect(sendNow).toEqual(['fu-2']);
    expect(removed).toEqual(['fu-3']);
  });

  it('edits a queued follow-up inline and emits the new text once', async () => {
    const fixture = await createChat({ pending: true, stoppable: true, queuedFollowUps: queued });
    const edits: { id: string; text: string }[] = [];
    let stops = 0;
    fixture.componentInstance.followUpEdited.subscribe((e) => edits.push(e));
    fixture.componentInstance.stopRequested.subscribe(() => stops++);
    const host = fixture.nativeElement as HTMLElement;
    host.querySelectorAll<HTMLButtonElement>('[data-testid="chat-queue-edit"]')[0].click();
    await fixture.whenStable();

    const editor = query<HTMLTextAreaElement>(fixture, '[data-testid="chat-queue-edit-input"]')!;
    expect(editor.getAttribute('aria-label')).toBe('Edit queued message 1');
    expect(editor.value).toBe('first follow-up');
    editor.value = 'first follow-up, rephrased';
    editor.dispatchEvent(new Event('input'));
    editor.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    await fixture.whenStable();

    expect(edits).toEqual([{ id: 'fu-1', text: 'first follow-up, rephrased' }]);
    expect(query(fixture, '[data-testid="chat-queue-edit-input"]')).toBeNull();

    // Esc cancels the editor without stopping the reply or emitting an edit.
    host.querySelectorAll<HTMLButtonElement>('[data-testid="chat-queue-edit"]')[1].click();
    await fixture.whenStable();
    query<HTMLTextAreaElement>(fixture, '[data-testid="chat-queue-edit-input"]')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    await fixture.whenStable();
    expect(query(fixture, '[data-testid="chat-queue-edit-input"]')).toBeNull();
    expect(edits).toHaveLength(1);
    expect(stops).toBe(0);
  });
});

describe('ChatComponent follow-up delivery', () => {
  async function typeDraft(fixture: ComponentFixture<ChatComponent>, text: string): Promise<void> {
    const textarea = query<HTMLTextAreaElement>(fixture, '[data-testid="chat-input"]')!;
    textarea.value = text;
    textarea.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  function press(
    fixture: ComponentFixture<ChatComponent>,
    key: string,
    init: KeyboardEventInit = {},
  ): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    query<HTMLTextAreaElement>(fixture, '[data-testid="chat-input"]')!.dispatchEvent(event);
    return event;
  }

  function collect(fixture: ComponentFixture<ChatComponent>) {
    const out = { steer: [] as string[], queued: [] as string[], submitted: [] as string[] };
    fixture.componentInstance.followUpSteer.subscribe((e) => out.steer.push(e.text));
    fixture.componentInstance.followUpQueued.subscribe((e) => out.queued.push(e.text));
    fixture.componentInstance.submitMessage.subscribe((e) => out.submitted.push(e.text));
    return out;
  }

  const pendingInputs = { pending: true, allowInputWhilePending: true };

  it('Enter steers into the running turn when the CLI can steer', async () => {
    const fixture = await createChat({
      ...pendingInputs,
      followUpCapabilities: { steer: true, queue: true, interrupt: true },
    });
    const out = collect(fixture);
    const steerIds: string[] = [];
    fixture.componentInstance.followUpSteer.subscribe((e) => steerIds.push(e.id));
    await typeDraft(fixture, 'also run lint');
    const event = press(fixture, 'Enter');
    await fixture.whenStable();

    expect(event.defaultPrevented).toBe(true);
    expect(out).toEqual({ steer: ['also run lint'], queued: [], submitted: [] });
    expect(steerIds[0]).toMatch(/^fu-/);
    expect(query<HTMLTextAreaElement>(fixture, '[data-testid="chat-input"]')!.value).toBe('');
    // Stop from `interrupt`, Send (steer) and the small Queue action are all offered.
    expect(query(fixture, '[data-testid="chat-stop"]')).not.toBeNull();
    expect(query(fixture, '[data-testid="chat-steer-submit"]')).not.toBeNull();
    expect(query<HTMLButtonElement>(fixture, '[data-testid="chat-queue-submit"]')!.type).toBe(
      'button',
    );
  });

  it('Enter queues when the CLI cannot steer (fallback)', async () => {
    const fixture = await createChat({
      ...pendingInputs,
      followUpCapabilities: { steer: false, queue: true, interrupt: false },
    });
    const out = collect(fixture);
    await typeDraft(fixture, 'next please');
    press(fixture, 'Enter');
    expect(out).toEqual({ steer: [], queued: ['next please'], submitted: [] });
    expect(query(fixture, '[data-testid="chat-steer-submit"]')).toBeNull();
  });

  it('Tab queues during a pending turn regardless of steer', async () => {
    for (const steer of [true, false]) {
      const fixture = await createChat({
        ...pendingInputs,
        followUpCapabilities: { steer, queue: true },
      });
      const out = collect(fixture);
      await typeDraft(fixture, `tab ${steer}`);
      const event = press(fixture, 'Tab');
      expect(event.defaultPrevented).toBe(true);
      expect(out).toEqual({ steer: [], queued: [`tab ${steer}`], submitted: [] });
    }
  });

  it('the Queue action next to Send queues while steering', async () => {
    const fixture = await createChat({ ...pendingInputs, followUpCapabilities: { steer: true } });
    const out = collect(fixture);
    await typeDraft(fixture, 'after this');
    query<HTMLButtonElement>(fixture, '[data-testid="chat-queue-submit"]')!.click();
    await fixture.whenStable();
    expect(out).toEqual({ steer: [], queued: ['after this'], submitted: [] });
    await typeDraft(fixture, 'into it');
    query<HTMLButtonElement>(fixture, '[data-testid="chat-steer-submit"]')!.click();
    expect(out.steer).toEqual(['into it']);
  });

  it('Tab keeps moving focus with no pending turn, an empty draft or Shift held', async () => {
    const idle = await createChat({ allowInputWhilePending: true });
    const idleOut = collect(idle);
    await typeDraft(idle, 'draft');
    expect(press(idle, 'Tab').defaultPrevented).toBe(false);
    expect(idleOut.queued).toEqual([]);

    const pending = await createChat(pendingInputs);
    const out = collect(pending);
    expect(press(pending, 'Tab').defaultPrevented).toBe(false);
    await typeDraft(pending, 'draft');
    expect(press(pending, 'Tab', { shiftKey: true }).defaultPrevented).toBe(false);
    expect(out.queued).toEqual([]);
  });

  it('Shift+Enter keeps inserting a newline while steering', async () => {
    const fixture = await createChat({ ...pendingInputs, followUpCapabilities: { steer: true } });
    const out = collect(fixture);
    await typeDraft(fixture, 'line one');
    expect(press(fixture, 'Enter', { shiftKey: true }).defaultPrevented).toBe(false);
    expect(out).toEqual({ steer: [], queued: [], submitted: [] });
  });

  it('Tab does not queue when the CLI steers but cannot queue', async () => {
    const fixture = await createChat({
      ...pendingInputs,
      followUpCapabilities: { steer: true, queue: false },
    });
    const out = collect(fixture);
    await typeDraft(fixture, 'x');
    expect(press(fixture, 'Tab').defaultPrevented).toBe(false);
    expect(out.queued).toEqual([]);
    expect(query(fixture, '[data-testid="chat-queue-submit"]')).toBeNull();
    expect(query(fixture, '[data-testid="chat-pending-hint"]')?.textContent?.trim()).toBe(
      'Enter: into the running turn',
    );
  });

  it('shows the key hint for the current capabilities and links it to the draft', async () => {
    const fixture = await createChat({ ...pendingInputs, followUpCapabilities: { steer: true } });
    const hint = query<HTMLElement>(fixture, '[data-testid="chat-pending-hint"]')!;
    expect(hint.textContent?.trim()).toBe('Enter: into the running turn · Tab: after this turn');
    const textarea = query<HTMLTextAreaElement>(fixture, '[data-testid="chat-input"]')!;
    expect(textarea.getAttribute('aria-describedby')).toBe(hint.id);

    fixture.componentRef.setInput('followUpCapabilities', { steer: false });
    await fixture.whenStable();
    expect(query(fixture, '[data-testid="chat-pending-hint"]')?.textContent?.trim()).toBe(
      'Enter: after this turn',
    );

    fixture.componentRef.setInput('pending', false);
    await fixture.whenStable();
    expect(query(fixture, '[data-testid="chat-pending-hint"]')).toBeNull();
    expect(textarea.getAttribute('aria-describedby')).toBeNull();
  });

  it('uses steerHint and queueHint, and hides the hint when both are empty', async () => {
    const fixture = await createChat({
      ...pendingInputs,
      followUpCapabilities: { steer: true },
      steerHint: 'Enter adds to the turn',
      queueHint: 'Enter waits',
    });
    expect(query(fixture, '[data-testid="chat-pending-hint"]')?.textContent?.trim()).toBe(
      'Enter adds to the turn',
    );
    fixture.componentRef.setInput('followUpCapabilities', null);
    await fixture.whenStable();
    expect(query(fixture, '[data-testid="chat-pending-hint"]')?.textContent?.trim()).toBe(
      'Enter waits',
    );
    fixture.componentRef.setInput('steerHint', '');
    fixture.componentRef.setInput('queueHint', '');
    await fixture.whenStable();
    expect(query(fixture, '[data-testid="chat-pending-hint"]')).toBeNull();
  });

  it('shows no hint without allowInputWhilePending', async () => {
    const fixture = await createChat({ pending: true, stoppable: true });
    expect(query(fixture, '[data-testid="chat-pending-hint"]')).toBeNull();
  });

  it('interrupt in the capabilities controls Stop', async () => {
    const fixture = await createChat({
      pending: true,
      stoppable: true,
      followUpCapabilities: { interrupt: false },
    });
    expect(query(fixture, '[data-testid="chat-stop"]')).toBeNull();
    fixture.componentRef.setInput('followUpCapabilities', { steer: true });
    await fixture.whenStable();
    expect(query(fixture, '[data-testid="chat-stop"]')).not.toBeNull();
  });

  it('renders every delivery state with the matching actions', async () => {
    const fixture = await createChat({
      pending: true,
      queuedFollowUps: [
        { id: 'w', text: 'waiting one', delivery: 'waiting' },
        { id: 'i', text: 'in turn one', delivery: 'in-turn' },
        { id: 'q', text: 'queued one', delivery: 'queued' },
        { id: 's', text: 'sent one', delivery: 'sent' },
        { id: 'n', text: 'failed one', delivery: 'not-delivered', reason: 'runner offline' },
      ],
    });
    const host = fixture.nativeElement as HTMLElement;
    const items = Array.from(host.querySelectorAll<HTMLElement>('[data-testid="chat-queue-item"]'));
    const state = (el: HTMLElement) =>
      el
        .querySelector('[data-testid="chat-queue-state"]')
        ?.textContent?.replace(/\s+/g, ' ')
        .trim();
    expect(items.map(state)).toEqual([
      'Sending…',
      'In the running turn',
      'Queued for the next turn',
      'Sent as the next turn',
      'Not delivered · runner offline',
    ]);
    expect(items.map((el) => el.getAttribute('data-delivery'))).toEqual([
      'waiting',
      'in-turn',
      'queued',
      'sent',
      'not-delivered',
    ]);
    const buttons = (el: HTMLElement) =>
      Array.from(el.querySelectorAll('button')).map((b) => b.textContent?.trim());
    expect(items.map(buttons)).toEqual([
      [],
      [],
      ['Send now', 'Edit', 'Remove'],
      [],
      ['Send again', 'Remove'],
    ]);
    expect(query(fixture, '.chat__queue-title')?.textContent).toContain('Follow-ups · 5');

    const retried: string[] = [];
    const removed: string[] = [];
    fixture.componentInstance.followUpRetry.subscribe((e) => retried.push(e.id));
    fixture.componentInstance.followUpRemoved.subscribe((e) => removed.push(e.id));
    const retry = items[4].querySelector<HTMLButtonElement>('[data-testid="chat-queue-retry"]')!;
    expect(retry.getAttribute('aria-label')).toBe('Send again: failed one');
    retry.click();
    items[4].querySelector<HTMLButtonElement>('[data-testid="chat-queue-remove"]')!.click();
    expect(retried).toEqual(['n']);
    expect(removed).toEqual(['n']);
  });

  it('announces delivery-state changes in a polite live region', async () => {
    const fixture = await createChat({
      pending: true,
      queuedFollowUps: [{ id: 'a', text: 'check the tests', delivery: 'waiting' }],
    });
    const live = query<HTMLElement>(fixture, '[data-testid="chat-follow-up-status"]')!;
    expect(live.getAttribute('aria-live')).toBe('polite');
    // The first list is the starting point, not a change.
    expect(live.textContent?.trim()).toBe('');

    fixture.componentRef.setInput('queuedFollowUps', [
      { id: 'a', text: 'check the tests', delivery: 'in-turn' },
    ]);
    await fixture.whenStable();
    expect(live.textContent?.trim()).toBe('In the running turn: check the tests');

    fixture.componentRef.setInput('queuedFollowUps', [
      { id: 'a', text: 'check the tests', delivery: 'in-turn' },
      { id: 'b', text: 'and the docs', delivery: 'not-delivered', reason: 'session closed' },
    ]);
    await fixture.whenStable();
    expect(live.textContent?.trim()).toBe('Not delivered: and the docs (session closed)');

    // Plain 0.6.0 items (no delivery) are not announced.
    fixture.componentRef.setInput('queuedFollowUps', [{ id: 'c', text: 'plain' }]);
    await fixture.whenStable();
    expect(live.textContent?.trim()).toBe('Not delivered: and the docs (session closed)');
  });
});
