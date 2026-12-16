/**
 * Participants of a conversation: who wrote a message, who can be mentioned
 * with an `@handle`, and who receives the next message.
 *
 * The library treats every field as presentation data. What a participant
 * may do, which one answers, and how a handover is decided stay with the
 * host; the renderer only shows the name, role and avatar it is given and
 * reports the user's choices back.
 */

/** Whether a participant is a human, an agent (for example a team member), or the system. */
export type ChatParticipantKind = 'person' | 'agent' | 'system';

/** Index into the eight categorical avatar colours (`--cac-participant-1` … `-8`). */
export type ChatParticipantColorIndex = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** Number of categorical avatar colours. */
export const CHAT_PARTICIPANT_COLOR_COUNT = 8;

export interface ChatParticipantAvatar {
  /** One or two characters shown in the monogram. */
  initials: string;
  /** Categorical colour of the monogram, 1 to 8. */
  colorIndex: ChatParticipantColorIndex;
  /** Optional picture; the monogram is shown when absent. */
  imageUrl?: string;
}

export interface ChatParticipant {
  /** Stable id (person id, member instance id, …). */
  id: string;
  /** Display name. */
  name: string;
  /** Mention handle without the leading `@`. */
  handle?: string;
  /** Role shown in muted text next to the name (e.g. `Reviewer`). */
  role?: string;
  kind: ChatParticipantKind;
  /** Avatar; derived from {@link name} and {@link id} when omitted. */
  avatar?: ChatParticipantAvatar;
}

/** A participant offered in the composer's `@` list and recipient menu. */
export type ChatMentionCandidate = ChatParticipant & {
  /** When set, the candidate is shown with this reason and cannot be chosen. */
  disabledReason?: string;
};

/** Emitted once when the user completes an `@handle` in the composer. */
export interface ChatMentionInserted {
  participantId: string;
}

/** Emitted once per recipient change; `null` means the Studio chat (no participant). */
export interface ChatRecipientChange {
  participantId: string | null;
}

/** Monogram initials from a display name: first letters of the first and last word. */
export function participantInitials(name: string): string {
  const words = name
    .trim()
    .split(/[\s._-]+/)
    .filter((word) => word.length > 0);
  if (words.length === 0) return '?';
  const first = Array.from(words[0])[0] ?? '';
  if (words.length === 1) {
    const chars = Array.from(words[0]);
    return (chars[0] + (chars[1] ?? '')).toUpperCase();
  }
  const last = Array.from(words[words.length - 1])[0] ?? '';
  return (first + last).toUpperCase();
}

/** Stable categorical colour 1 to 8 for an id (FNV-1a hash). */
export function participantColorIndex(id: string): ChatParticipantColorIndex {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (((hash >>> 0) % CHAT_PARTICIPANT_COLOR_COUNT) + 1) as ChatParticipantColorIndex;
}

/**
 * The avatar a renderer shows: the participant's own avatar with its colour
 * clamped to 1 to 8, or a monogram derived from the name and id.
 */
export function resolveParticipantAvatar(participant: ChatParticipant): ChatParticipantAvatar {
  const own = participant.avatar;
  const initials = own?.initials?.trim() || participantInitials(participant.name);
  const index = Math.trunc(Number(own?.colorIndex));
  const colorIndex =
    index >= 1 && index <= CHAT_PARTICIPANT_COLOR_COUNT
      ? (index as ChatParticipantColorIndex)
      : participantColorIndex(participant.id);
  const avatar: ChatParticipantAvatar = { initials, colorIndex };
  if (own?.imageUrl) avatar.imageUrl = own.imageUrl;
  return avatar;
}

/** `@handle`, or the name when the participant has no handle. */
export function participantMention(participant: ChatParticipant): string {
  const handle = participant.handle?.trim().replace(/^@/, '');
  return handle ? `@${handle}` : participant.name;
}

/** True when both are the same participant (by id); two absent authors are equal. */
export function sameParticipant(
  a: ChatParticipant | null | undefined,
  b: ChatParticipant | null | undefined,
): boolean {
  return (a?.id ?? null) === (b?.id ?? null);
}

/** An `@` query being typed in a draft. */
export interface MentionQuery {
  /** Index of the `@` in the draft. */
  start: number;
  /** Text typed after the `@`, up to the caret. */
  query: string;
}

/**
 * The `@` query that ends at the caret, or null. The `@` must start the draft
 * or follow whitespace or an opening bracket, so e-mail addresses do not
 * open the list.
 */
export function findMentionQuery(text: string, caret: number): MentionQuery | null {
  const end = Math.max(0, Math.min(caret, text.length));
  for (let i = end - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === '@') {
      const before = i === 0 ? '' : text[i - 1];
      if (i > 0 && !/[\s([{]/.test(before)) return null;
      return { start: i, query: text.slice(i + 1, end) };
    }
    if (/\s/.test(ch)) return null;
  }
  return null;
}

/**
 * Candidates whose handle, name or role contain the query (case-insensitive).
 * Handle and name prefix matches come first; the input order is kept otherwise.
 */
export function filterMentionCandidates<T extends ChatParticipant>(
  candidates: readonly T[],
  query: string,
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...candidates];
  const ranked: { candidate: T; rank: number; index: number }[] = [];
  candidates.forEach((candidate, index) => {
    const handle = (candidate.handle ?? '').toLowerCase();
    const name = candidate.name.toLowerCase();
    const role = (candidate.role ?? '').toLowerCase();
    let rank = -1;
    if (handle.startsWith(q) || name.startsWith(q)) rank = 0;
    else if (handle.includes(q) || name.includes(q)) rank = 1;
    else if (role.includes(q)) rank = 2;
    if (rank >= 0) ranked.push({ candidate, rank, index });
  });
  ranked.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return ranked.map((entry) => entry.candidate);
}

/**
 * Replace the `@query` that starts at `start` and ends at `caret` with the
 * participant's mention token and one trailing space. Returns the new draft
 * and the caret position after the token.
 */
export function insertMention(
  text: string,
  start: number,
  caret: number,
  participant: ChatParticipant,
): { text: string; caret: number } {
  const token = `${participantMention(participant)} `;
  const rest = text.slice(caret).replace(/^ /, '');
  const next = text.slice(0, start) + token + rest;
  return { text: next, caret: start + token.length };
}
