import { describe, expect, it } from 'vitest';

import {
  createFollowUpId,
  editFollowUp,
  enqueueFollowUp,
  nextFollowUp,
  removeFollowUp,
  takeFollowUp,
  type ChatQueuedFollowUp,
} from './follow-up-queue';
import {
  CONVERSATION_EVENT_KINDS,
  normalizeQuestionOptions,
  QUESTION_OPTIONS_MAX,
} from './conversation-event';

const item = (id: string, text = id): ChatQueuedFollowUp => ({ id, text });
const ids = (queue: readonly ChatQueuedFollowUp[]): string[] => queue.map((entry) => entry.id);

describe('follow-up queue order', () => {
  it('appends in FIFO order and sends the oldest next', () => {
    let queue: readonly ChatQueuedFollowUp[] = [];
    queue = enqueueFollowUp(queue, item('a'));
    queue = enqueueFollowUp(queue, item('b'));
    queue = enqueueFollowUp(queue, item('c'));
    expect(ids(queue)).toEqual(['a', 'b', 'c']);
    expect(nextFollowUp(queue)?.id).toBe('a');
  });

  it('ignores a duplicate id instead of queueing it twice', () => {
    const queue = enqueueFollowUp([item('a'), item('b')], item('a', 'again'));
    expect(ids(queue)).toEqual(['a', 'b']);
    expect(queue[0].text).toBe('a');
  });

  it('edits in place without moving the item', () => {
    const queue = editFollowUp([item('a'), item('b'), item('c')], { id: 'b', text: '  new  ' });
    expect(ids(queue)).toEqual(['a', 'b', 'c']);
    expect(queue[1].text).toBe('new');
  });

  it('ignores an edit to empty text or an unknown id', () => {
    const queue = [item('a')];
    expect(editFollowUp(queue, { id: 'a', text: '   ' })).toBe(queue);
    expect(editFollowUp(queue, { id: 'x', text: 'y' })).toBe(queue);
  });

  it('removes one item and keeps the rest in order', () => {
    const queue = removeFollowUp([item('a'), item('b'), item('c')], 'b');
    expect(ids(queue)).toEqual(['a', 'c']);
  });

  it('takes an item out for Send now and keeps the rest in order', () => {
    const { item: taken, queue } = takeFollowUp([item('a'), item('b'), item('c')], 'c');
    expect(taken?.id).toBe('c');
    expect(ids(queue)).toEqual(['a', 'b']);
    expect(nextFollowUp(queue)?.id).toBe('a');
  });

  it('returns null and the same queue when Send now names an unknown id', () => {
    const queue = [item('a')];
    const result = takeFollowUp(queue, 'x');
    expect(result.item).toBeNull();
    expect(result.queue).toBe(queue);
  });

  it('creates distinct ids', () => {
    expect(createFollowUpId(1)).not.toBe(createFollowUpId(1));
  });
});

describe('option question normalisation', () => {
  it('keeps at most six options and only the first recommended flag', () => {
    const options = Array.from({ length: 8 }, (_, i) => ({
      id: `o${i}`,
      label: `Option ${i}`,
      recommended: i === 1 || i === 2,
    }));
    const normalized = normalizeQuestionOptions(options);
    expect(normalized).toHaveLength(QUESTION_OPTIONS_MAX);
    expect(normalized.filter((option) => option.recommended).map((o) => o.id)).toEqual(['o1']);
  });

  it('drops options without an id and duplicate ids', () => {
    const normalized = normalizeQuestionOptions([
      { id: 'a', label: 'A' },
      { id: '', label: 'none' },
      { id: 'a', label: 'A again' },
      { id: 'b', label: 'B' },
    ]);
    expect(normalized.map((option) => option.label)).toEqual(['A', 'B']);
  });

  it('advertises the interactive kinds', () => {
    expect(CONVERSATION_EVENT_KINDS).toContain('approval.request');
    expect(CONVERSATION_EVENT_KINDS).toContain('question.options');
  });
});
