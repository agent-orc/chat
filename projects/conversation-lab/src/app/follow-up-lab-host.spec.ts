import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FollowUpLabHost } from './follow-up-lab-host';

describe('FollowUpLabHost (simulated follow-up host)', () => {
  let turns: string[];
  let host: FollowUpLabHost;

  beforeEach(() => {
    vi.useFakeTimers();
    turns = [];
    host = new FollowUpLabHost({
      appendTurn: (text, steered) => turns.push(steered ? `steer:${text}` : text),
      delayMs: 10,
    });
    host.startRunningTurn();
  });

  afterEach(() => vi.useRealTimers());

  const states = () => host.items().map((item) => `${item.id}:${item.delivery}`);

  it('steers into the running turn in steer-capable mode', () => {
    host.onSteer({ id: 's', text: 'also lint' });
    expect(states()).toEqual(['s:waiting']);
    vi.advanceTimersByTime(10);
    expect(states()).toEqual(['s:in-turn']);
    expect(turns).toEqual(['steer:also lint']);
    host.endTurn();
    expect(host.items()).toEqual([]);
  });

  it('sends queued messages merged when the turn ends', () => {
    host.setMode('queue');
    host.onQueued({ id: 'a', text: 'one' });
    host.onQueued({ id: 'b', text: 'two' });
    host.endTurn();
    expect(states()).toEqual(['a:sent', 'b:sent']);
    vi.advanceTimersByTime(10);
    expect(turns).toEqual(['one\n\n---\n\ntwo']);
    expect(host.items()).toEqual([]);
    expect(host.turnRunning()).toBe(true);
  });

  it('shows a failed delivery as not delivered and sends it again', () => {
    host.onQueued({ id: 'a', text: 'one' });
    host.failNextDelivery.set(true);
    host.endTurn();
    vi.advanceTimersByTime(10);
    expect(states()).toEqual(['a:not-delivered']);
    expect(host.items()[0].reason).toContain('runner offline');
    expect(host.turnRunning()).toBe(false);

    host.onRetry({ id: 'a' });
    vi.advanceTimersByTime(10);
    expect(turns).toEqual(['one']);
    expect(host.items()).toEqual([]);
  });

  it('queues a refused steer for the next turn', () => {
    host.failNextDelivery.set(true);
    host.onSteer({ id: 's', text: 'late' });
    vi.advanceTimersByTime(10);
    expect(states()).toEqual(['s:queued']);
  });

  it('reset clears pending timers and the list', () => {
    host.onSteer({ id: 's', text: 'x' });
    host.reset();
    vi.advanceTimersByTime(10);
    expect(host.items()).toEqual([]);
    expect(turns).toEqual([]);
    expect(host.turnRunning()).toBe(false);
  });
});
