import { DeferBlockState } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { App } from './app';
import { appConfig } from './app.config';

describe('App (website)', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: appConfig.providers,
    }).compileComponents();
  });

  it('creates the app', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('prerenders the hero, docs and skeleton placeholders for the demos', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('coding agents');
    expect(compiled.querySelector('#docs')).toBeTruthy();
    expect(compiled.querySelectorAll('site-code').length).toBeGreaterThan(5);
    // The interactive library demos sit in `@defer (on viewport)` blocks so
    // the prerendered page ships static skeletons instead of live components.
    // Four conversation skeletons: replay, bugfix transcript, follow-up sample,
    // rendering showcase; the artifact sample has its own workspace skeleton.
    expect(compiled.querySelectorAll('.skeleton--conversation').length).toBe(4);
    expect(compiled.querySelector('.skeleton--workspace')).toBeTruthy();
    expect(compiled.querySelector('.skeleton--composer')).toBeTruthy();
  });

  it('stacks the two replays and the two live samples, each with its own theme flip', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelectorAll('.demo-stack > .demo-frame').length).toBe(4);
    expect(compiled.querySelector('#demo-frame-artifacts')).toBeTruthy();
    expect(compiled.querySelector('#demo-frame-follow-ups')).toBeTruthy();
    expect(compiled.querySelector('.demo-frame--render')).toBeTruthy();
    expect(compiled.querySelectorAll('.demo-chip').length).toBe(5);
    // Every demo frame carries a per-frame theme flip in its title bar.
    expect(compiled.querySelectorAll('.demo-frame__theme').length).toBe(5);
    // The docs entry-point explorer prerenders with its tab list, one per entry
    // point with a UI sample plus the theme stylesheet.
    const tabs = Array.from(compiled.querySelectorAll('.explorer__tab code')).map((el) =>
      el.textContent?.trim(),
    );
    expect(tabs).toEqual([
      '/core',
      '/markdown',
      '/conversation',
      '/composer',
      '/history',
      '/artifacts',
      '/shared',
      '/theme',
    ]);
    // Overview links to the live samples resolve to ids on the page.
    for (const href of ['#demo-artifacts', '#demo-follow-ups', '#entry-points']) {
      expect(compiled.querySelector(`a[href="${href}"]`)).toBeTruthy();
      expect(compiled.querySelector(href)).toBeTruthy();
    }
  });

  it('publishes the canonical URL, language alternates and footer language link', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(document.title).toBe('coding-agent-chat | Angular chat UI for coding agents');
    expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(
      'https://agent-orchestrator.dev/chat/',
    );
    expect(document.querySelector<HTMLLinkElement>('link[hreflang="de"]')?.href).toBe(
      'https://agent-orchestrator.dev/chat/de/',
    );
    expect(document.querySelector<HTMLLinkElement>('link[hreflang="x-default"]')?.href).toBe(
      'https://agent-orchestrator.dev/chat/',
    );
    const languageLink = compiled.querySelector<HTMLAnchorElement>('footer a[hreflang="de"]');
    expect(languageLink?.textContent?.trim()).toBe('Deutsch');
    expect(languageLink?.getAttribute('href')).toBe('de/');
  });

  it('renders both library demos once the defer blocks complete', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    for (const block of await fixture.getDeferBlocks()) {
      await block.render(DeferBlockState.Complete);
    }
    const compiled = fixture.nativeElement as HTMLElement;
    // Replay + bugfix transcript + rendering showcase render as conversation views.
    expect(compiled.querySelectorAll('cac-conversation-view').length).toBeGreaterThanOrEqual(3);
    expect(compiled.querySelector('cac-chat')).toBeTruthy();
    // The showcase transcript ships highlighted code and clickable images.
    expect(compiled.querySelector('.md-code--hl')).toBeTruthy();
    expect(compiled.querySelectorAll('img[src^="media/"]').length).toBeGreaterThanOrEqual(2);
  });

  it('streams a scripted reply into the replay after a frame-composer submit', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    for (const block of await fixture.getDeferBlocks()) {
      await block.render(DeferBlockState.Complete);
    }
    // Fake timers only around the scripted reply — whenStable() above needs
    // the real scheduler. NOTE: without IntersectionObserver (jsdom) the
    // replays autoplay, so replayA.events() mixes replay steps with the
    // follow-up thread; assertions filter instead of counting totals.
    vi.useFakeTimers();
    try {
      const app = fixture.componentInstance as unknown as {
        onFrameSubmit(key: 'a' | 'b', e: { text: string }): void;
        replayA: { events(): readonly { kind: string; actor?: string; body?: string }[] };
        threadA: { busy(): boolean };
      };
      app.onFrameSubmit('a', { text: 'Rename the export button' });
      // The user turn lands immediately; the reply streams behind timers.
      const userTurns = app.replayA
        .events()
        .filter((e) => e.kind === 'message.user' && e.body === 'Rename the export button');
      expect(userTurns.length).toBe(1);
      expect(app.threadA.busy()).toBe(true);
      // Reply pacing is 1.8s + 1.6s + 2.8s = 6.2s of scripted "work".
      vi.advanceTimersByTime(7000);
      const replies = app.replayA.events().filter((e) => e.actor === 'Demo Agent');
      expect(replies.length).toBe(2);
      // Both the plan and the answer quote the submitted text — the reply
      // reads as a reaction to THIS ask, not a canned paragraph.
      expect(replies[0].body).toContain('Rename the export button');
      expect(replies[1].body).toContain('Rename the export button');
      expect(app.threadA.busy()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('queues multiple follow-ups and answers them strictly in order', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    vi.useFakeTimers();
    try {
      const app = fixture.componentInstance as unknown as {
        onFrameSubmit(key: 'a' | 'b', e: { text: string }): void;
        replayA: { events(): readonly { kind: string; actor?: string; body?: string }[] };
        threadA: { busy(): boolean };
      };
      app.onFrameSubmit('a', { text: 'first ask' });
      app.onFrameSubmit('a', { text: 'second ask' });
      const userTurns = app.replayA
        .events()
        .filter((e) => e.kind === 'message.user' && /first ask|second ask/.test(e.body ?? ''));
      expect(userTurns.length).toBe(2);
      // Two queued replies at ~6.2s each stream strictly back to back.
      vi.advanceTimersByTime(15000);
      const answers = app.replayA
        .events()
        .filter((e) => e.actor === 'Demo Agent' && e.kind === 'message.taskAgent');
      // Two replies, two messages each (plan + answer), in submit order.
      expect(answers.length).toBe(4);
      expect(answers[1].body).toContain('first ask');
      expect(answers[3].body).toContain('second ask');
      expect(app.threadA.busy()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders the artifact sample with the panel next to the conversation', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    for (const block of await fixture.getDeferBlocks()) {
      await block.render(DeferBlockState.Complete);
    }
    const frame = (fixture.nativeElement as HTMLElement).querySelector('#demo-frame-artifacts');
    expect(frame?.querySelector('cac-artifact-workspace')).toBeTruthy();
    expect(frame?.querySelector('cac-artifact-panel')).toBeTruthy();
    expect(frame?.querySelector('cac-conversation-view')).toBeTruthy();
    expect(frame?.querySelector('cac-chat')).toBeTruthy();
    // The host fills the content slot with the Lab's sandboxed frame.
    const iframe = frame?.querySelector('iframe');
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts');
  });

  it('runs the follow-up sample: a running turn, a queued follow-up, merged into the next turn', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    vi.useFakeTimers();
    try {
      const app = fixture.componentInstance as unknown as {
        followUp: {
          turnRunning(): boolean;
          items(): readonly { id: string; delivery?: string }[];
          onQueued(item: { id: string; text: string }): void;
          endTurn(): void;
        };
        followUpEvents(): readonly { kind: string; body?: string }[];
      };
      // The sample opens with a turn that already runs.
      expect(app.followUp.turnRunning()).toBe(true);
      app.followUp.onQueued({ id: 'q-1', text: 'Also rename the theme toggle' });
      expect(app.followUp.items().map((item) => item.id)).toEqual(['q-1']);
      app.followUp.endTurn();
      // The simulated runner sends the queue as the next turn after its delay.
      vi.advanceTimersByTime(1000);
      const turns = app
        .followUpEvents()
        .filter((e) => e.kind === 'message.user' && e.body === 'Also rename the theme toggle');
      expect(turns.length).toBe(1);
      expect(app.followUp.turnRunning()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
