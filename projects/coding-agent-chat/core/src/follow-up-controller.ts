/**
 * FollowUpController: follow-up delivery for hosts without a session runtime.
 *
 * `<cac-chat>` only emits intents (`followUpSteer`, `followUpQueued`, Send
 * now, Send again, Edit, Remove) and renders the list it gets back. This pure,
 * framework-free controller keeps that list for a host and decides what goes
 * out when:
 *
 *   - a steered message is handed to the running turn (`steer`), and the host
 *     reports whether the CLI took it (`steerAccepted` / `steerFailed`);
 *   - queued messages wait for the turn to end; `turnEnded()` merges them, in
 *     order, into one message (a separator line between them) to send as the
 *     next turn, and marks them `sent`;
 *   - `turnStarted()` confirms that turn and drops the `sent` items;
 *     `deliveryFailed()` marks them `not-delivered` so the user can Send again.
 *
 * Every call returns a {@link FollowUpStep}: the list to bind to
 * `queuedFollowUps`, the delivery-state changes, and at most one action for
 * the host (send a next turn, steer a message, or interrupt).
 */
import type { ChatDraftAttachment } from './chat-types';
import {
  canQueueFollowUp,
  editFollowUp,
  enqueueFollowUp,
  followUpDelivery,
  removeFollowUp,
  resolveFollowUpCapabilities,
  setFollowUpDelivery,
  takeFollowUp,
  type ChatFollowUpCapabilities,
  type ChatFollowUpDelivery,
  type ChatFollowUpEdit,
  type ChatFollowUpSteer,
  type ChatQueuedFollowUp,
} from './follow-up-queue';

/** Separator line between merged follow-ups (a Markdown thematic break). */
export const FOLLOW_UP_MERGE_SEPARATOR = '\n\n---\n\n';

/** One delivery-state change. */
export interface FollowUpDeliveryUpdate {
  id: string;
  delivery: ChatFollowUpDelivery;
  reason?: string;
}

/** Queued follow-ups merged into one message to send as the next turn. */
export interface FollowUpDispatch {
  /** Ids of the merged follow-ups, oldest first. */
  ids: readonly string[];
  /** The texts joined with the separator line. */
  text: string;
  /** All attachments of the merged follow-ups, in order. */
  attachments: readonly ChatDraftAttachment[];
}

/** Result of every controller call. */
export interface FollowUpStep {
  /** The list to bind to `<cac-chat [queuedFollowUps]>`. */
  items: readonly ChatQueuedFollowUp[];
  /** Delivery-state changes made by this call, in order. */
  updates: readonly FollowUpDeliveryUpdate[];
  /**
   * Send this as the next turn now, then call `turnStarted()` once the turn
   * runs or `deliveryFailed()` if it could not be sent.
   */
  dispatch: FollowUpDispatch | null;
  /**
   * Hand this message to the running turn now, then call `steerAccepted(id)`
   * or `steerFailed(id, reason)`.
   */
  steer: ChatQueuedFollowUp | null;
  /** Stop the running turn (Send now without steer); its end flushes the queue. */
  interrupt: boolean;
}

export interface FollowUpControllerOptions {
  /** What the host's CLI supports; missing fields use the 0.6.0 defaults. */
  capabilities?: Partial<ChatFollowUpCapabilities> | null;
  /** Text between merged follow-ups; defaults to {@link FOLLOW_UP_MERGE_SEPARATOR}. */
  separator?: string;
  /** True when the controller is created while a turn already runs. */
  turnRunning?: boolean;
}

/** `idle`: no turn; `starting`: a merged turn was dispatched; `running`: a turn runs. */
type TurnPhase = 'idle' | 'starting' | 'running';

export class FollowUpController {
  private queue: readonly ChatQueuedFollowUp[] = [];
  private phase: TurnPhase;
  private caps: ChatFollowUpCapabilities;
  private readonly separator: string;
  /** Ids of the dispatched merge, until `turnStarted` or `deliveryFailed`. */
  private inFlight: readonly string[] = [];
  /** A steer can be acknowledged after its turn has already ended. */
  private readonly endedSteers = new Set<string>();

  constructor(options: FollowUpControllerOptions = {}) {
    this.caps = resolveFollowUpCapabilities(options.capabilities);
    this.separator = options.separator ?? FOLLOW_UP_MERGE_SEPARATOR;
    this.phase = options.turnRunning ? 'running' : 'idle';
  }

  /** The current list, oldest first. */
  get items(): readonly ChatQueuedFollowUp[] {
    return this.queue;
  }

  /** True from `turnStarted()` (or a dispatch) until `turnEnded()`. */
  get turnRunning(): boolean {
    return this.phase !== 'idle';
  }

  get capabilities(): ChatFollowUpCapabilities {
    return this.caps;
  }

  /** Change the capabilities, e.g. when the user switches the CLI. */
  setCapabilities(capabilities: Partial<ChatFollowUpCapabilities> | null): void {
    this.caps = resolveFollowUpCapabilities(capabilities);
  }

  /**
   * A follow-up to send after the running turn (`followUpQueued`). When no
   * turn runs it goes out at once as the next turn.
   */
  queueFollowUp(item: ChatQueuedFollowUp): FollowUpStep {
    const step = this.begin();
    if (this.has(item.id)) return this.finish(step);
    const { reason: _reason, ...rest } = item;
    this.queue = enqueueFollowUp(this.queue, { ...rest, delivery: 'queued' });
    this.record(step, item.id, 'queued');
    this.flush(step);
    return this.finish(step);
  }

  /**
   * A follow-up to fold into the running turn (`followUpSteer`). Without
   * steer support, or when no turn runs, it is queued instead.
   */
  steerFollowUp(item: ChatFollowUpSteer): FollowUpStep {
    if (!this.caps.steer || this.phase !== 'running') return this.queueFollowUp(item);
    const step = this.begin();
    if (this.has(item.id)) return this.finish(step);
    this.queue = enqueueFollowUp(this.queue, {
      id: item.id,
      text: item.text,
      ...(item.attachments ? { attachments: item.attachments } : {}),
      queuedAt: new Date().toISOString(),
      delivery: 'waiting',
    });
    this.record(step, item.id, 'waiting');
    step.steer = this.find(item.id);
    return this.finish(step);
  }

  /** The CLI took the steered message into the running turn. */
  steerAccepted(id: string): FollowUpStep {
    const step = this.begin();
    if (this.stateOf(id) === 'waiting') {
      this.set(step, id, 'in-turn');
      if (this.endedSteers.delete(id)) this.queue = removeFollowUp(this.queue, id);
    }
    return this.finish(step);
  }

  /**
   * The CLI refused the steered message (or the turn ended first). It is
   * queued for the next turn when queueing is possible, else not delivered.
   */
  steerFailed(id: string, reason?: string): FollowUpStep {
    const step = this.begin();
    if (this.stateOf(id) !== 'waiting') return this.finish(step);
    this.endedSteers.delete(id);
    if (canQueueFollowUp(this.caps)) {
      this.set(step, id, 'queued');
      this.flush(step);
    } else {
      this.set(step, id, 'not-delivered', reason);
    }
    return this.finish(step);
  }

  /** New text for a queued or not-delivered follow-up (`followUpEdited`). */
  edit(edit: ChatFollowUpEdit): FollowUpStep {
    const step = this.begin();
    const state = this.stateOf(edit.id);
    if (state === 'queued' || state === 'not-delivered') {
      this.queue = editFollowUp(this.queue, edit);
    }
    return this.finish(step);
  }

  /** Drop a follow-up without sending it (`followUpRemoved`). */
  remove(id: string): FollowUpStep {
    const step = this.begin();
    this.endedSteers.delete(id);
    this.queue = removeFollowUp(this.queue, id);
    return this.finish(step);
  }

  /**
   * Send a queued follow-up now (`followUpSendNow`): steer it when the CLI
   * can, send it as the next turn when no turn runs, otherwise move it to the
   * front and ask the host to interrupt when it can. Without any of these the
   * follow-up keeps waiting for the turn to end.
   */
  sendNow(id: string): FollowUpStep {
    const step = this.begin();
    if (this.stateOf(id) !== 'queued') return this.finish(step);
    if (this.phase === 'running' && this.caps.steer) {
      this.set(step, id, 'waiting');
      step.steer = this.find(id);
    } else if (this.phase === 'idle') {
      this.moveToFront(id);
      this.flush(step);
    } else if (this.phase === 'running' && this.caps.interrupt) {
      this.moveToFront(id);
      step.interrupt = true;
    }
    return this.finish(step);
  }

  /** Send a not-delivered follow-up again (`followUpRetry`). */
  retry(id: string): FollowUpStep {
    const step = this.begin();
    if (this.stateOf(id) !== 'not-delivered') return this.finish(step);
    this.set(step, id, 'queued');
    this.flush(step);
    return this.finish(step);
  }

  /**
   * A turn runs: either the dispatched merge or a message the host sent
   * itself. Sent follow-ups leave the list.
   */
  turnStarted(): FollowUpStep {
    const step = this.begin();
    this.phase = 'running';
    const sent = new Set(this.inFlight);
    this.inFlight = [];
    this.queue = this.queue.filter(
      (entry) => !(sent.has(entry.id) && followUpDelivery(entry) === 'sent'),
    );
    return this.finish(step);
  }

  /**
   * The running turn ended. Steered follow-ups that reached it leave the
   * list, and all queued follow-ups go out merged as the next turn.
   */
  turnEnded(): FollowUpStep {
    const step = this.begin();
    // A dispatched merge waits for turnStarted() or deliveryFailed(); a stale
    // end must not drop it or send a second turn beside it.
    if (this.phase === 'starting') return this.finish(step);
    this.phase = 'idle';
    for (const entry of this.queue) {
      if (followUpDelivery(entry) === 'waiting') this.endedSteers.add(entry.id);
    }
    this.queue = this.queue.filter((entry) => followUpDelivery(entry) !== 'in-turn');
    this.flush(step);
    return this.finish(step);
  }

  /**
   * The dispatched merge could not be sent. Its follow-ups are marked
   * `not-delivered`; other queued follow-ups go out as the next turn.
   */
  deliveryFailed(reason?: string): FollowUpStep {
    const step = this.begin();
    if (this.phase !== 'starting') return this.finish(step);
    for (const id of this.inFlight) {
      if (this.stateOf(id) === 'sent') this.set(step, id, 'not-delivered', reason);
    }
    this.inFlight = [];
    this.phase = 'idle';
    this.flush(step);
    return this.finish(step);
  }

  // ── internals ────────────────────────────────────────────────────────────

  /** Send every queued follow-up as one merged turn when no turn runs. */
  private flush(step: MutableStep): void {
    if (this.phase !== 'idle') return;
    const batch = this.queue.filter((entry) => followUpDelivery(entry) === 'queued');
    if (batch.length === 0) return;
    for (const entry of batch) this.set(step, entry.id, 'sent');
    this.phase = 'starting';
    this.inFlight = batch.map((entry) => entry.id);
    step.dispatch = {
      ids: this.inFlight,
      text: batch.map((entry) => entry.text).join(this.separator),
      attachments: batch.flatMap((entry) => entry.attachments ?? []),
    };
  }

  private moveToFront(id: string): void {
    const { item, queue } = takeFollowUp(this.queue, id);
    if (item) this.queue = [item, ...queue];
  }

  private set(
    step: MutableStep,
    id: string,
    delivery: ChatFollowUpDelivery,
    reason?: string,
  ): void {
    const next = setFollowUpDelivery(this.queue, id, delivery, reason);
    if (next === this.queue) return;
    this.queue = next;
    this.record(
      step,
      id,
      delivery,
      delivery === 'not-delivered' ? this.find(id)?.reason : undefined,
    );
  }

  private record(
    step: MutableStep,
    id: string,
    delivery: ChatFollowUpDelivery,
    reason?: string,
  ): void {
    step.updates.push(reason === undefined ? { id, delivery } : { id, delivery, reason });
  }

  private has(id: string): boolean {
    return this.queue.some((entry) => entry.id === id);
  }

  private find(id: string): ChatQueuedFollowUp | null {
    return this.queue.find((entry) => entry.id === id) ?? null;
  }

  private stateOf(id: string): ChatFollowUpDelivery | null {
    const entry = this.find(id);
    return entry ? followUpDelivery(entry) : null;
  }

  private begin(): MutableStep {
    return { updates: [], dispatch: null, steer: null, interrupt: false };
  }

  private finish(step: MutableStep): FollowUpStep {
    return { items: this.queue, ...step };
  }
}

interface MutableStep {
  updates: FollowUpDeliveryUpdate[];
  dispatch: FollowUpDispatch | null;
  steer: ChatQueuedFollowUp | null;
  interrupt: boolean;
}
