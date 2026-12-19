import { TestBed } from '@angular/core/testing';
import { App } from './app';
import { LAB_SCENARIOS } from './lab-scenarios';

describe('App', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [App],
    }).compileComponents();
  });

  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.setAttribute('data-studio-theme', 'dark');
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render the playground title and its single conversation surface', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('Conversation Lab');
    expect(compiled.querySelector('.lab-header__sub')?.textContent).toContain('Scenario testbed');
    expect(compiled.querySelector('cac-conversation-view')).toBeTruthy();
    expect(compiled.querySelector('cac-chat')).toBeTruthy();
    // The project-chat-history panel was retired — one view only.
    expect(compiled.querySelector('cac-project-chat-list')).toBeNull();
    expect(compiled.querySelector('[data-testid="lab-release"]')?.textContent).toContain(
      'coding-agent-chat@0.6.0',
    );
  });

  it('renders one chip per catalog scenario', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const chips = compiled.querySelectorAll('.lab-scenario-chip');
    expect(chips.length).toBe(LAB_SCENARIOS.length);
  });

  it('selecting a replay scenario shows the replay controls and projected events', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;

    const chip = compiled.querySelector<HTMLButtonElement>(
      '[data-testid="lab-scenario-happy-path"]',
    );
    expect(chip).toBeTruthy();
    chip!.click();
    await fixture.whenStable();

    // Replay controls appear; the transcript is loaded instantly.
    expect(compiled.querySelector('[data-testid="lab-replay-stream"]')).toBeTruthy();
    expect(compiled.querySelector('[data-testid="lab-replay-progress"]')?.textContent).toContain(
      '/',
    );
    // Live bar must stay hidden for replay scenarios.
    expect(compiled.querySelector('[data-testid="lab-live-start"]')).toBeNull();
  });

  it('selecting a live scenario shows the live bar with the preset prompt', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;

    compiled.querySelector<HTMLButtonElement>('[data-testid="lab-scenario-live-smoke"]')!.click();
    await fixture.whenStable();

    expect(compiled.querySelector('[data-testid="lab-live-start"]')).toBeTruthy();
    expect(compiled.querySelector('[data-testid="lab-live-prompt"]')?.textContent).toContain(
      'greeting',
    );
  });

  it('opens the trace drawer with the raw replay lines from the conversation Trace button', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;

    compiled.querySelector<HTMLButtonElement>('[data-testid="lab-scenario-happy-path"]')!.click();
    await fixture.whenStable();

    compiled.querySelector<HTMLButtonElement>('[data-testid="conversation-open-trace"]')!.click();
    await fixture.whenStable();

    expect(compiled.querySelector('[data-testid="lab-trace-panel"]')).toBeTruthy();
    // Replay scenarios list their CliOutputLines verbatim.
    const lines = compiled.querySelectorAll('[data-testid="lab-trace-lines"] .lab-trace__line');
    expect(lines.length).toBeGreaterThan(0);

    compiled.querySelector<HTMLButtonElement>('[data-testid="lab-trace-close"]')!.click();
    await fixture.whenStable();
    expect(compiled.querySelector('[data-testid="lab-trace-panel"]')).toBeNull();
  });

  it('renders the Codex stderr transcript scenario as one compact status row plus one stdout reply', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;

    compiled
      .querySelector<HTMLButtonElement>('[data-testid="lab-scenario-codex-stderr-transcript"]')!
      .click();
    await fixture.whenStable();

    const conversation = compiled.querySelector('cac-conversation-view');
    expect(conversation).toBeTruthy();
    expect(
      conversation?.querySelectorAll('[data-testid="conversation-system-status"]'),
    ).toHaveLength(1);
    expect(
      conversation?.querySelector('[data-testid="conversation-system-status"]')?.textContent,
    ).not.toContain('/**');

    const agentRows = conversation?.querySelectorAll('[data-actor="message.taskAgent"]');
    expect(agentRows).toHaveLength(1);
    expect(agentRows?.[0].textContent).toContain(
      'The stdout reply is still the visible answer, and it appears in the correct turn.',
    );
    expect(agentRows?.[0].textContent).toContain('Its second line is preserved in that same turn.');
    expect(agentRows?.[0].textContent).not.toContain('/**');
    expect(conversation?.querySelectorAll('cac-markdown li')).toHaveLength(0);

    conversation
      ?.querySelector<HTMLButtonElement>('[data-testid="conversation-status-open-trace"]')
      ?.click();
    await fixture.whenStable();

    expect(compiled.querySelector('[data-testid="lab-trace-range"]')?.textContent).toContain(
      'lab-scenario:codex-stderr-transcript:1–19',
    );
    expect(compiled.querySelectorAll('.lab-trace__line--hit')).toHaveLength(19);
    const traceLines = compiled.querySelectorAll(
      '[data-testid="lab-trace-lines"] .lab-trace__line',
    );
    const traceText = Array.from(traceLines)
      .map((line) => line.textContent ?? '')
      .join('\n');
    expect(traceText).toContain('export function projectConversation(): string {');
    expect(traceText).toContain('* 10,975 contiguous stderr lines');
    expect(compiled.querySelector('[data-testid="lab-trace-lines"] cac-markdown')).toBeNull();
    expect(
      compiled.querySelectorAll('[data-testid="lab-trace-lines"] code.lab-trace__text'),
    ).toHaveLength(21);
  });

  it('shows the Codex frame-flood before/after as one phase and one checklist with raw Trace lines', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;

    compiled
      .querySelector<HTMLButtonElement>('[data-testid="lab-scenario-codex-work-phase"]')!
      .click();
    await fixture.whenStable();

    const conversation = compiled.querySelector('cac-conversation-view');
    expect(conversation?.querySelectorAll('[data-testid="conversation-work-phase"]')).toHaveLength(
      1,
    );
    expect(conversation?.querySelectorAll('[data-testid="conversation-plan-update"]')).toHaveLength(
      1,
    );
    expect(
      conversation?.querySelectorAll('[data-testid="conversation-system-status"]'),
    ).toHaveLength(0);
    expect(
      conversation?.querySelector('[data-testid="conversation-work-phase"]')?.textContent,
    ).toContain('3 tool calls');

    conversation
      ?.querySelector<HTMLButtonElement>('[data-testid="conversation-open-trace"]')
      ?.click();
    await fixture.whenStable();

    const raw = Array.from(
      compiled.querySelectorAll('[data-testid="lab-trace-lines"] .lab-trace__line'),
    )
      .map((line) => line.textContent ?? '')
      .join('\n');
    expect(raw).toContain('"type":"file_change"');
    expect(raw).toContain('"type":"todo_list"');
    expect(raw).toContain('"type":"item.updated"');
  });

  it('explains the missing activity log when tracing a fixture scenario', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;

    // Default scenario is the events showcase — no raw lines behind it.
    compiled.querySelector<HTMLButtonElement>('[data-testid="conversation-open-trace"]')!.click();
    await fixture.whenStable();

    expect(compiled.querySelector('[data-testid="lab-trace-empty"]')).toBeTruthy();
  });

  it('applies ?scenario= and ?theme= deep links on startup', async () => {
    const originalUrl = window.location.href;
    window.history.replaceState(null, '', '/?scenario=happy-path&theme=light');
    try {
      const fixture = TestBed.createComponent(App);
      await fixture.whenStable();
      const compiled = fixture.nativeElement as HTMLElement;

      expect(compiled.querySelector('[data-testid="lab-replay-stream"]')).toBeTruthy();
      // Instant load: every scripted line is already shown (N/N, N > 0).
      const progress =
        compiled.querySelector('[data-testid="lab-replay-progress"]')?.textContent ?? '';
      const match = progress.match(/(\d+)\/(\d+)/);
      expect(match).toBeTruthy();
      expect(match![1]).toBe(match![2]);
      expect(Number(match![1])).toBeGreaterThan(0);
      expect(document.documentElement.getAttribute('data-studio-theme')).toBe('light');
    } finally {
      window.history.replaceState(null, '', originalUrl);
      document.documentElement.setAttribute('data-studio-theme', 'dark');
    }
  });

  it('remembers the last theme and scenario across a reload (localStorage)', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;

    compiled.querySelector<HTMLButtonElement>('[data-testid="lab-scenario-happy-path"]')!.click();
    compiled.querySelector<HTMLButtonElement>('[data-testid="lab-theme-toggle"]')!.click();
    await fixture.whenStable();

    // A fresh component instance stands in for F5: both settings restore.
    const reloaded = TestBed.createComponent(App);
    await reloaded.whenStable();
    const recompiled = reloaded.nativeElement as HTMLElement;

    expect(recompiled.querySelector('.lab-scenario-chip--active')?.textContent).toContain(
      'Feature task (happy path)',
    );
    expect(recompiled.querySelector('[data-testid="lab-replay-stream"]')).toBeTruthy();
    expect(document.documentElement.getAttribute('data-studio-theme')).toBe('light');
  });
  it('runs the steer-and-queue scenario against a simulated host', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    compiled
      .querySelector<HTMLButtonElement>('[data-testid="lab-scenario-follow-up-delivery"]')!
      .click();
    await fixture.whenStable();

    expect(compiled.querySelector('[data-testid="lab-follow-up-bar"]')).toBeTruthy();
    expect(compiled.querySelector('[data-testid="lab-follow-up-status"]')?.textContent).toContain(
      'Turn running',
    );
    // A turn runs and the host can steer: the composer says what Enter does.
    expect(compiled.querySelector('[data-testid="chat-pending-hint"]')?.textContent).toContain(
      'Enter: into the running turn',
    );

    const textarea = compiled.querySelector<HTMLTextAreaElement>('[data-testid="chat-input"]')!;
    textarea.value = 'queue this';
    textarea.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', cancelable: true }));
    await fixture.whenStable();
    expect(compiled.querySelector('[data-testid="chat-queue-state"]')?.textContent).toContain(
      'Queued for the next turn',
    );

    const mode = compiled.querySelector<HTMLSelectElement>('[data-testid="lab-follow-up-mode"]')!;
    mode.value = 'queue';
    mode.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(compiled.querySelector('[data-testid="chat-pending-hint"]')?.textContent?.trim()).toBe(
      'Enter: after this turn',
    );

    compiled.querySelector<HTMLButtonElement>('[data-testid="lab-follow-up-end"]')!.click();
    await fixture.whenStable();
    expect(compiled.querySelector('[data-testid="chat-queue-state"]')?.textContent).toContain(
      'Sent as the next turn',
    );
  });
  it('shows the artifact panel with the fake host frame and turns frame clicks into composer lines', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    compiled.querySelector<HTMLButtonElement>('[data-testid="lab-scenario-artifacts"]')!.click();
    await fixture.whenStable();

    expect(compiled.querySelector('cac-artifact-workspace')).toBeTruthy();
    expect(compiled.querySelectorAll('[data-testid="artifact-item"]').length).toBe(3);
    const frame = compiled.querySelector<HTMLIFrameElement>('[data-testid="lab-artifact-frame"]')!;
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame.dataset['versionId']).toBe('v3');

    // The sandboxed page posts an element reference; other windows are ignored.
    const post = (source: Window | null) =>
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'lab-artifact-element', ref: { dataRef: 'cta', label: 'Start trial' } },
          source,
        }),
      );
    post(window);
    await fixture.whenStable();
    const textarea = compiled.querySelector<HTMLTextAreaElement>('[data-testid="chat-input"]')!;
    expect(textarea.value).toBe('');
    post(frame.contentWindow);
    await fixture.whenStable();
    expect(textarea.value).toBe('Comment on Start trial: ');

    compiled.querySelector<HTMLButtonElement>('[data-testid="artifact-action"]')!.click();
    await fixture.whenStable();
    expect(compiled.querySelector('cac-conversation-view')?.textContent).toContain(
      'Take into docs',
    );
  });
});
