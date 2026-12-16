import { describe, expect, it } from 'vitest';

import {
  filterMentionCandidates,
  findMentionQuery,
  insertMention,
  participantColorIndex,
  participantInitials,
  participantMention,
  resolveParticipantAvatar,
  sameParticipant,
  type ChatParticipant,
} from './chat-participant';
import { CONVERSATION_EVENT_KINDS } from './conversation-event';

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
const rita: ChatParticipant = {
  id: 'member-rita',
  name: 'Rita Adams',
  handle: 'rita',
  role: 'Adapter author',
  kind: 'agent',
};

describe('participant avatar', () => {
  it('derives initials from the first and last word of the name', () => {
    expect(participantInitials('Ada Lovelace')).toBe('AL');
    expect(participantInitials('ada king lovelace')).toBe('AL');
    expect(participantInitials('Planner')).toBe('PL');
    expect(participantInitials('  ')).toBe('?');
  });

  it('keeps a stable colour from 1 to 8 per id', () => {
    const index = participantColorIndex('member-ada');
    expect(index).toBe(participantColorIndex('member-ada'));
    expect(index).toBeGreaterThanOrEqual(1);
    expect(index).toBeLessThanOrEqual(8);
    const seen = new Set(Array.from({ length: 64 }, (_, i) => participantColorIndex(`id-${i}`)));
    expect(seen.size).toBeGreaterThan(4);
  });

  it('uses the given avatar and falls back to a monogram', () => {
    expect(resolveParticipantAvatar(ada)).toEqual({
      initials: 'AL',
      colorIndex: participantColorIndex('member-ada'),
    });
    expect(
      resolveParticipantAvatar({
        ...ada,
        avatar: { initials: 'Q', colorIndex: 3, imageUrl: 'a.png' },
      }),
    ).toEqual({ initials: 'Q', colorIndex: 3, imageUrl: 'a.png' });
    const outOfRange = resolveParticipantAvatar({
      ...ada,
      avatar: { initials: 'Q', colorIndex: 12 as never },
    });
    expect(outOfRange.colorIndex).toBe(participantColorIndex('member-ada'));
  });

  it('formats a mention and compares participants by id', () => {
    expect(participantMention(ada)).toBe('@ada');
    expect(participantMention({ id: 'x', name: 'Studio', kind: 'system' })).toBe('Studio');
    expect(sameParticipant(ada, { ...ada, name: 'Renamed' })).toBe(true);
    expect(sameParticipant(ada, bo)).toBe(false);
    expect(sameParticipant(undefined, null)).toBe(true);
  });
});

describe('mention query', () => {
  it('finds the @ query that ends at the caret', () => {
    expect(findMentionQuery('@', 1)).toEqual({ start: 0, query: '' });
    expect(findMentionQuery('ask @ad', 7)).toEqual({ start: 4, query: 'ad' });
    expect(findMentionQuery('(@bo', 4)).toEqual({ start: 1, query: 'bo' });
  });

  it('ignores e-mail addresses, finished mentions and text without @', () => {
    expect(findMentionQuery('mail a@b', 8)).toBeNull();
    expect(findMentionQuery('@ada please', 11)).toBeNull();
    expect(findMentionQuery('hello', 5)).toBeNull();
  });

  it('filters by handle, name and role with prefix matches first', () => {
    const list = [rita, bo, ada];
    expect(filterMentionCandidates(list, '')).toEqual(list);
    expect(filterMentionCandidates(list, 'ad')).toEqual([ada, rita]);
    expect(filterMentionCandidates(list, 'plan')).toEqual([bo]);
    expect(filterMentionCandidates(list, 'REVIEW')).toEqual([ada]);
    expect(filterMentionCandidates(list, 'zzz')).toEqual([]);
  });

  it('replaces the query with the mention token and a space', () => {
    expect(insertMention('ask @ad now', 4, 7, ada)).toEqual({ text: 'ask @ada now', caret: 9 });
    expect(insertMention('@', 0, 1, bo)).toEqual({ text: '@bo ', caret: 4 });
  });
});

describe('handover kind', () => {
  it('is advertised in CONVERSATION_EVENT_KINDS', () => {
    expect(CONVERSATION_EVENT_KINDS).toContain('conversation.handover');
  });
});
