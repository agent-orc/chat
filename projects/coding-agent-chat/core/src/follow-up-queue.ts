/**
 * Queued follow-ups: messages the user typed while a turn was still running.
 *
 * The host owns the queue (it decides when the running turn ends and which
 * follow-up goes next); the composer only renders it and emits typed intents.
 * These pure helpers give every host the same order semantics:
 *
 *   - new follow-ups append at the end (FIFO);
 *   - Edit changes the text in place and keeps the position;
 *   - Remove and Send now take the item out and keep the others in order;
 *   - when a turn ends, the host sends {@link nextFollowUp} and dequeues it.
 */
import type { ChatDraftAttachment } from './chat-types';

/** One message waiting for the running turn to end. */
export interface ChatQueuedFollowUp {
  /** Stable id; every follow-up output carries it. */
  id: string;
  text: string;
  /** Staged attachments travel with the queued message. */
  attachments?: readonly ChatDraftAttachment[];
  /** ISO timestamp of when the user queued it. */
  queuedAt?: string;
}

/** Payload of `followUpEdited`: the new text of a queued follow-up. */
export interface ChatFollowUpEdit {
  id: string;
  text: string;
}

/** Payload of `followUpSendNow` and `followUpRemoved`. */
export interface ChatFollowUpRef {
  id: string;
}

/** Append a follow-up at the end. A follow-up whose id is already queued is ignored. */
export function enqueueFollowUp(
  queue: readonly ChatQueuedFollowUp[],
  item: ChatQueuedFollowUp,
): readonly ChatQueuedFollowUp[] {
  if (queue.some((entry) => entry.id === item.id)) return queue;
  return [...queue, item];
}

/** Replace the text of one follow-up, keeping its position. Empty text is ignored. */
export function editFollowUp(
  queue: readonly ChatQueuedFollowUp[],
  edit: ChatFollowUpEdit,
): readonly ChatQueuedFollowUp[] {
  const text = edit.text.trim();
  if (!text) return queue;
  let changed = false;
  const next = queue.map((entry) => {
    if (entry.id !== edit.id || entry.text === text) return entry;
    changed = true;
    return { ...entry, text };
  });
  return changed ? next : queue;
}

/** Remove one follow-up; the others keep their order. */
export function removeFollowUp(
  queue: readonly ChatQueuedFollowUp[],
  id: string,
): readonly ChatQueuedFollowUp[] {
  const next = queue.filter((entry) => entry.id !== id);
  return next.length === queue.length ? queue : next;
}

/**
 * Take one follow-up out to send it now (the host interrupts or appends to the
 * running turn). Returns the item, or null when the id is not queued.
 */
export function takeFollowUp(
  queue: readonly ChatQueuedFollowUp[],
  id: string,
): { item: ChatQueuedFollowUp | null; queue: readonly ChatQueuedFollowUp[] } {
  const item = queue.find((entry) => entry.id === id) ?? null;
  return { item, queue: item ? removeFollowUp(queue, id) : queue };
}

/** The follow-up to send when the running turn ends (the oldest one), or null. */
export function nextFollowUp(queue: readonly ChatQueuedFollowUp[]): ChatQueuedFollowUp | null {
  return queue[0] ?? null;
}

let followUpCounter = 0;

/** A process-unique id for a new follow-up (`fu-<time>-<n>`). */
export function createFollowUpId(now: number = Date.now()): string {
  followUpCounter += 1;
  return `fu-${now.toString(36)}-${followUpCounter}`;
}
