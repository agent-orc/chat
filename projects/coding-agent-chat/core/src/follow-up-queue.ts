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
 *
 * Hosts without a session runtime can use `FollowUpController`
 * (`follow-up-controller.ts`), which builds on these helpers and also sends
 * the queued messages as the next turn by itself.
 */
import type { ChatDraftAttachment } from './chat-types';

/**
 * Where a follow-up is on its way to the agent. The composer renders one
 * state per item; an item without `delivery` renders as in 0.6.0 (queued,
 * no state label).
 *
 *   - `waiting`: handed to the host, no answer yet (sending);
 *   - `in-turn`: the CLI took it into the running turn (steered);
 *   - `queued`: waits for the running turn to end;
 *   - `sent`: went out as (part of) the next turn; the host drops it next;
 *   - `not-delivered`: the host could not deliver it (see `reason`).
 */
export type ChatFollowUpDelivery = 'waiting' | 'in-turn' | 'queued' | 'sent' | 'not-delivered';

/** All delivery states, in the order a follow-up usually passes them. */
export const CHAT_FOLLOW_UP_DELIVERY_STATES: readonly ChatFollowUpDelivery[] = [
  'waiting',
  'in-turn',
  'queued',
  'sent',
  'not-delivered',
];

/** One message typed while a turn was running. */
export interface ChatQueuedFollowUp {
  /** Stable id; every follow-up output carries it. */
  id: string;
  text: string;
  /** Staged attachments travel with the queued message. */
  attachments?: readonly ChatDraftAttachment[];
  /** ISO timestamp of when the user queued it. */
  queuedAt?: string;
  /** Delivery state; absent means queued without a state label (0.6.0). */
  delivery?: ChatFollowUpDelivery;
  /** Why the follow-up was not delivered; shown next to `not-delivered`. */
  reason?: string;
}

/**
 * What the host's CLI can do with a message typed during a running turn.
 *
 *   - `steer`: fold the message into the running turn (Enter does this);
 *   - `queue`: hold the message and send it as the next turn (Tab, Queue);
 *   - `interrupt`: stop the running turn (Stop, Esc).
 */
export interface ChatFollowUpCapabilities {
  steer: boolean;
  queue: boolean;
  interrupt: boolean;
}

/** Payload of `followUpSteer`: a draft to hand into the running turn. */
export interface ChatFollowUpSteer {
  id: string;
  text: string;
  /** Staged attachments of the draft, if any. */
  attachments?: readonly ChatDraftAttachment[];
}

/**
 * Fill in the capabilities a host left out. The defaults keep 0.6.0
 * behaviour: no steer, queue on, interrupt as the host's `stoppable` flag.
 */
export function resolveFollowUpCapabilities(
  capabilities: Partial<ChatFollowUpCapabilities> | null | undefined,
  stoppable = false,
): ChatFollowUpCapabilities {
  return {
    steer: capabilities?.steer ?? false,
    queue: capabilities?.queue ?? true,
    interrupt: capabilities?.interrupt ?? stoppable,
  };
}

/**
 * Whether a follow-up can wait for the next turn. Queueing is the fallback
 * when the CLI cannot steer, so `queue: false` only takes effect together
 * with `steer: true`; otherwise a typed message would have no way to go out.
 */
export function canQueueFollowUp(capabilities: ChatFollowUpCapabilities): boolean {
  return capabilities.queue || !capabilities.steer;
}

/** The effective delivery state: an item without one counts as queued. */
export function followUpDelivery(item: ChatQueuedFollowUp): ChatFollowUpDelivery {
  return item.delivery ?? 'queued';
}

/**
 * Set the delivery state (and reason) of one follow-up, keeping its position.
 * The reason is kept only for `not-delivered`.
 */
export function setFollowUpDelivery(
  queue: readonly ChatQueuedFollowUp[],
  id: string,
  delivery: ChatFollowUpDelivery,
  reason?: string,
): readonly ChatQueuedFollowUp[] {
  const nextReason = delivery === 'not-delivered' ? reason?.trim() || undefined : undefined;
  let changed = false;
  const next = queue.map((entry) => {
    if (entry.id !== id) return entry;
    if (entry.delivery === delivery && entry.reason === nextReason) return entry;
    changed = true;
    const { reason: _previous, ...rest } = entry;
    return nextReason === undefined
      ? { ...rest, delivery }
      : { ...rest, delivery, reason: nextReason };
  });
  return changed ? next : queue;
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
