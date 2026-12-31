import { describe, expect, it } from 'vitest';

import { FOLLOW_UP_MERGE_SEPARATOR, FollowUpController } from './follow-up-controller';
import {
  canQueueFollowUp,
  resolveFollowUpCapabilities,
  setFollowUpDelivery,
  type ChatQueuedFollowUp,
} from './follow-up-queue';

const item = (id: string, text = `text ${id}`): ChatQueuedFollowUp => ({ id, text });
const states = (items: readonly ChatQueuedFollowUp[]): string[] =>
  items.map((entry) => `${entry.id}:${entry.delivery}`);

describe('follow-up capabilities', () => {
  it('defaults to the 0.6.0 behaviour: no steer, queue, interrupt as stoppable', () => {
    expect(resolveFollowUpCapabilities(null)).toEqual({
      steer: false,
      queue: true,
      interrupt: false,
    });
    expect(resolveFollowUpCapabilities(undefined, true).interrupt).toBe(true);
    expect(resolveFollowUpCapabilities({ steer: true }, true)).toEqual({
      steer: true,
      queue: true,
      interrupt: true,
    });
  });

  it('keeps queueing as the fallback when the CLI cannot steer', () => {
    expect(canQueueFollowUp({ steer: false, queue: false, interrupt: false })).toBe(true);
    expect(canQueueFollowUp({ steer: true, queue: false, interrupt: false })).toBe(false);
    expect(canQueueFollowUp({ steer: true, queue: true, interrupt: false })).toBe(true);
  });

  it('sets a delivery state in place and keeps the reason only when not delivered', () => {
    const queue = [item('a'), item('b')];
    const failed = setFollowUpDelivery(queue, 'b', 'not-delivered', ' offline ');
    expect(failed[1]).toEqual({
      id: 'b',
      text: 'text b',
      delivery: 'not-delivered',
      reason: 'offline',
    });
    const queued = setFollowUpDelivery(failed, 'b', 'queued', 'ignored');
    expect(queued[1]).toEqual({ id: 'b', text: 'text b', delivery: 'queued' });
    expect(setFollowUpDelivery(queued, 'b', 'queued')).toBe(queued);
    expect(setFollowUpDelivery(queued, 'x', 'sent')).toBe(queued);
  });
});

describe('FollowUpController ordering and merge', () => {
  it('holds queued follow-ups in order while the turn runs', () => {
    const controller = new FollowUpController();
    controller.turnStarted();
    controller.queueFollowUp(item('a'));
    const step = controller.queueFollowUp(item('b'));
    expect(step.dispatch).toBeNull();
    expect(step.updates).toEqual([{ id: 'b', delivery: 'queued' }]);
    expect(states(step.items)).toEqual(['a:queued', 'b:queued']);
  });

  it('merges every queued follow-up into one next turn when the turn ends', () => {
    const image = { id: 'img', alt: 'shot' } as never;
    const controller = new FollowUpController({ turnRunning: true });
    controller.queueFollowUp(item('a', 'first'));
    controller.queueFollowUp({ ...item('b', 'second'), attachments: [image] });
    controller.queueFollowUp(item('c', 'third'));
    controller.remove('b');
    controller.edit({ id: 'c', text: 'third, edited' });

    const ended = controller.turnEnded();
    expect(ended.dispatch).toEqual({
      ids: ['a', 'c'],
      text: `first${FOLLOW_UP_MERGE_SEPARATOR}third, edited`,
      attachments: [],
    });
    expect(FOLLOW_UP_MERGE_SEPARATOR).toContain('\n---\n');
    expect(ended.updates).toEqual([
      { id: 'a', delivery: 'sent' },
      { id: 'c', delivery: 'sent' },
    ]);
    expect(states(ended.items)).toEqual(['a:sent', 'c:sent']);
    expect(controller.turnRunning).toBe(true);

    const started = controller.turnStarted();
    expect(started.items).toEqual([]);
  });

  it('keeps attachments of merged follow-ups in order', () => {
    const one = { id: 'one' } as never;
    const two = { id: 'two' } as never;
    const controller = new FollowUpController({ turnRunning: true });
    controller.queueFollowUp({ ...item('a'), attachments: [one] });
    controller.queueFollowUp({ ...item('b'), attachments: [two] });
    expect(controller.turnEnded().dispatch?.attachments).toEqual([one, two]);
  });

  it('uses a custom separator', () => {
    const controller = new FollowUpController({ turnRunning: true, separator: '\n' });
    controller.queueFollowUp(item('a', 'x'));
    controller.queueFollowUp(item('b', 'y'));
    expect(controller.turnEnded().dispatch?.text).toBe('x\ny');
  });

  it('sends a follow-up at once when no turn runs, and holds the next until that turn ends', () => {
    const controller = new FollowUpController();
    const first = controller.queueFollowUp(item('a'));
    expect(first.dispatch?.ids).toEqual(['a']);
    // The dispatched turn has not started yet: no second turn goes out.
    const second = controller.queueFollowUp(item('b'));
    expect(second.dispatch).toBeNull();
    expect(states(controller.turnStarted().items)).toEqual(['b:queued']);
    expect(controller.turnEnded().dispatch?.ids).toEqual(['b']);
  });

  it('ignores a stale turn end while a dispatched merge has not started', () => {
    const controller = new FollowUpController({ turnRunning: true });
    controller.queueFollowUp(item('a'));
    controller.turnEnded();
    controller.queueFollowUp(item('b'));
    const stale = controller.turnEnded();
    expect(stale.dispatch).toBeNull();
    expect(states(stale.items)).toEqual(['a:sent', 'b:queued']);
    // The merge can still fail and be sent again.
    expect(controller.deliveryFailed('offline').dispatch?.ids).toEqual(['b']);
  });

  it('does nothing at turn end when nothing is queued', () => {
    const controller = new FollowUpController({ turnRunning: true });
    const step = controller.turnEnded();
    expect(step.dispatch).toBeNull();
    expect(controller.turnRunning).toBe(false);
  });

  it('ignores a duplicate id', () => {
    const controller = new FollowUpController({ turnRunning: true });
    controller.queueFollowUp(item('a', 'one'));
    const step = controller.queueFollowUp(item('a', 'two'));
    expect(step.updates).toEqual([]);
    expect(step.items.map((entry) => entry.text)).toEqual(['one']);
  });
});

describe('FollowUpController steer', () => {
  const steerCaps = { steer: true, queue: true, interrupt: true };

  it('hands a steered follow-up to the running turn and drops it when the turn ends', () => {
    const controller = new FollowUpController({ capabilities: steerCaps, turnRunning: true });
    const step = controller.steerFollowUp({ id: 's', text: 'also run lint' });
    expect(step.steer?.id).toBe('s');
    expect(step.updates).toEqual([{ id: 's', delivery: 'waiting' }]);
    expect(controller.steerAccepted('s').updates).toEqual([{ id: 's', delivery: 'in-turn' }]);
    controller.queueFollowUp(item('q'));
    const ended = controller.turnEnded();
    expect(ended.dispatch?.ids).toEqual(['q']);
    expect(ended.items.map((entry) => entry.id)).toEqual(['q']);
  });

  it('retires a late steer acceptance even when another turn is already running', () => {
    const controller = new FollowUpController({ capabilities: steerCaps, turnRunning: true });
    controller.steerFollowUp({ id: 'old', text: 'first turn' });
    controller.queueFollowUp(item('next'));
    expect(controller.turnEnded().dispatch?.ids).toEqual(['next']);
    controller.turnStarted();
    controller.steerFollowUp({ id: 'new', text: 'second turn' });

    const late = controller.steerAccepted('old');
    expect(states(late.items)).toEqual(['new:waiting']);
    expect(late.dispatch).toBeNull();
    expect(controller.steerFailed('old').updates).toEqual([]);
    expect(states(controller.steerAccepted('new').items)).toEqual(['new:in-turn']);
  });

  it('queues a steer when the CLI cannot steer or no turn runs', () => {
    const queueOnly = new FollowUpController({ turnRunning: true });
    const step = queueOnly.steerFollowUp({ id: 's', text: 'x' });
    expect(step.steer).toBeNull();
    expect(states(step.items)).toEqual(['s:queued']);

    const idle = new FollowUpController({ capabilities: steerCaps });
    expect(idle.steerFollowUp({ id: 't', text: 'y' }).dispatch?.ids).toEqual(['t']);
  });

  it('queues a refused steer for the next turn', () => {
    const controller = new FollowUpController({ capabilities: steerCaps, turnRunning: true });
    controller.steerFollowUp({ id: 's', text: 'x' });
    const failed = controller.steerFailed('s', 'turn is finishing');
    expect(failed.updates).toEqual([{ id: 's', delivery: 'queued' }]);
    expect(controller.turnEnded().dispatch?.ids).toEqual(['s']);
  });

  it('marks a refused steer not delivered when the CLI cannot queue', () => {
    const controller = new FollowUpController({
      capabilities: { steer: true, queue: false },
      turnRunning: true,
    });
    controller.steerFollowUp({ id: 's', text: 'x' });
    const failed = controller.steerFailed('s', 'session closed');
    expect(failed.updates).toEqual([
      { id: 's', delivery: 'not-delivered', reason: 'session closed' },
    ]);
  });

  it('a refused steer after the turn ended goes out as the next turn', () => {
    const controller = new FollowUpController({ capabilities: steerCaps, turnRunning: true });
    controller.steerFollowUp({ id: 's', text: 'x' });
    expect(controller.turnEnded().dispatch).toBeNull();
    expect(controller.steerFailed('s').dispatch?.ids).toEqual(['s']);
  });

  it('Send now steers a queued follow-up when the CLI can steer', () => {
    const controller = new FollowUpController({ capabilities: steerCaps, turnRunning: true });
    controller.queueFollowUp(item('a'));
    controller.queueFollowUp(item('b'));
    const step = controller.sendNow('b');
    expect(step.steer?.id).toBe('b');
    expect(states(step.items)).toEqual(['a:queued', 'b:waiting']);
  });

  it('Send now without steer moves the item to the front and asks to interrupt', () => {
    const controller = new FollowUpController({
      capabilities: { interrupt: true },
      turnRunning: true,
    });
    controller.queueFollowUp(item('a'));
    controller.queueFollowUp(item('b'));
    const step = controller.sendNow('b');
    expect(step.interrupt).toBe(true);
    expect(step.items.map((entry) => entry.id)).toEqual(['b', 'a']);
    expect(controller.turnEnded().dispatch?.ids).toEqual(['b', 'a']);
  });

  it('Send now without steer or interrupt keeps the item waiting', () => {
    const controller = new FollowUpController({ turnRunning: true });
    controller.queueFollowUp(item('a'));
    const step = controller.sendNow('a');
    expect(step.interrupt).toBe(false);
    expect(step.steer).toBeNull();
    expect(states(step.items)).toEqual(['a:queued']);
  });
});

describe('FollowUpController not-delivered path', () => {
  it('marks a failed merge not delivered and sends it again on retry', () => {
    const controller = new FollowUpController({ turnRunning: true });
    controller.queueFollowUp(item('a'));
    controller.queueFollowUp(item('b'));
    controller.turnEnded();

    const failed = controller.deliveryFailed('runner offline');
    expect(failed.updates).toEqual([
      { id: 'a', delivery: 'not-delivered', reason: 'runner offline' },
      { id: 'b', delivery: 'not-delivered', reason: 'runner offline' },
    ]);
    expect(failed.dispatch).toBeNull();
    expect(controller.turnRunning).toBe(false);
    expect(failed.items.every((entry) => entry.reason === 'runner offline')).toBe(true);

    // Not-delivered items can be edited; Send again dispatches them.
    controller.edit({ id: 'b', text: 'b, fixed' });
    const retry = controller.retry('b');
    expect(retry.dispatch).toEqual({ ids: ['b'], text: 'b, fixed', attachments: [] });
    expect(states(retry.items)).toEqual(['a:not-delivered', 'b:sent']);
    expect(retry.items[1].reason).toBeUndefined();

    expect(states(controller.turnStarted().items)).toEqual(['a:not-delivered']);
  });

  it('sends follow-ups queued during a failed dispatch as the next turn', () => {
    const controller = new FollowUpController();
    controller.queueFollowUp(item('a'));
    controller.queueFollowUp(item('b'));
    const failed = controller.deliveryFailed();
    expect(failed.dispatch?.ids).toEqual(['b']);
    expect(states(failed.items)).toEqual(['a:not-delivered', 'b:sent']);
  });

  it('ignores retry, edit and delivery failure outside their states', () => {
    const controller = new FollowUpController({ turnRunning: true });
    controller.queueFollowUp(item('a'));
    expect(controller.retry('a').updates).toEqual([]);
    expect(controller.deliveryFailed('x').updates).toEqual([]);
    controller.turnEnded();
    // A sent follow-up cannot be edited any more.
    expect(controller.edit({ id: 'a', text: 'changed' }).items[0].text).toBe('text a');
  });
});
