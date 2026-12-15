/**
 * Simulated host for the "Steer and queue while a turn runs" scenario.
 *
 * It wires `<cac-chat>`'s follow-up outputs to the library's
 * `FollowUpController` the way a host without a session runtime would, and
 * plays the runner with a short delay so every delivery state is visible:
 * steers are accepted (or refused), merged next turns start (or fail when
 * "Fail the next delivery" is on), and Stop / Send now interrupt the turn.
 */
import { computed, signal } from '@angular/core';
import {
  FollowUpController,
  type ChatFollowUpCapabilities,
  type ChatFollowUpEdit,
  type ChatFollowUpRef,
  type ChatFollowUpSteer,
  type ChatQueuedFollowUp,
  type FollowUpStep,
} from 'coding-agent-chat/core';

export type FollowUpLabMode = 'steer' | 'queue';

/** Capabilities per simulated CLI kind (see docs/follow-up-delivery.md). */
export const FOLLOW_UP_LAB_CAPABILITIES: Record<FollowUpLabMode, ChatFollowUpCapabilities> = {
  steer: { steer: true, queue: true, interrupt: true },
  queue: { steer: false, queue: true, interrupt: true },
};

export interface FollowUpLabHostOptions {
  /** Appends a user turn to the transcript (`steered` marks a steered message). */
  appendTurn: (text: string, steered: boolean) => void;
  /** Simulated runner latency in ms. */
  delayMs?: number;
}

export class FollowUpLabHost {
  readonly mode = signal<FollowUpLabMode>('steer');
  readonly capabilities = computed(() => FOLLOW_UP_LAB_CAPABILITIES[this.mode()]);
  readonly items = signal<readonly ChatQueuedFollowUp[]>([]);
  readonly turnRunning = signal(false);
  /** When on, the next steer or merged turn fails once. */
  readonly failNextDelivery = signal(false);
  /** What the simulated runner did, newest last. */
  readonly log = signal<readonly string[]>([]);

  private controller = new FollowUpController({ capabilities: FOLLOW_UP_LAB_CAPABILITIES.steer });
  private readonly delayMs: number;
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor(private readonly options: FollowUpLabHostOptions) {
    this.delayMs = options.delayMs ?? 700;
  }

  setMode(mode: FollowUpLabMode): void {
    this.mode.set(mode);
    this.controller.setCapabilities(FOLLOW_UP_LAB_CAPABILITIES[mode]);
  }

  /** Back to an idle host with an empty list (scenario switch). */
  reset(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
    this.controller = new FollowUpController({ capabilities: this.capabilities() });
    this.items.set([]);
    this.turnRunning.set(false);
    this.failNextDelivery.set(false);
    this.log.set([]);
  }

  /** Start the scenario with a turn that already runs (no new transcript turn). */
  startRunningTurn(): void {
    this.note('Turn running');
    this.apply(this.controller.turnStarted());
  }

  /** A normal Send while no turn runs: the message starts a turn. */
  submit(text: string): void {
    this.options.appendTurn(text, false);
    this.note('Turn started');
    this.apply(this.controller.turnStarted());
  }

  /** The simulated agent finishes the running turn. */
  endTurn(): void {
    if (!this.controller.turnRunning) return;
    this.note('Turn ended');
    this.apply(this.controller.turnEnded());
  }

  onSteer(item: ChatFollowUpSteer): void {
    this.apply(this.controller.steerFollowUp(item));
  }

  onQueued(item: ChatQueuedFollowUp): void {
    this.apply(this.controller.queueFollowUp(item));
  }

  onSendNow({ id }: ChatFollowUpRef): void {
    this.apply(this.controller.sendNow(id));
  }

  onRetry({ id }: ChatFollowUpRef): void {
    this.apply(this.controller.retry(id));
  }

  onEdited(edit: ChatFollowUpEdit): void {
    this.apply(this.controller.edit(edit));
  }

  onRemoved({ id }: ChatFollowUpRef): void {
    this.apply(this.controller.remove(id));
  }

  onStop(): void {
    this.note('Stop requested');
    this.endTurn();
  }

  private apply(step: FollowUpStep): void {
    this.items.set(step.items);
    this.turnRunning.set(this.controller.turnRunning);
    const steer = step.steer;
    if (steer) {
      this.later(() => {
        if (this.consumeFailure()) {
          this.note(`Steer refused: “${steer.text}”`);
          this.apply(this.controller.steerFailed(steer.id, 'the CLI refused the message'));
        } else {
          this.note(`Steered into the running turn: “${steer.text}”`);
          this.options.appendTurn(steer.text, true);
          this.apply(this.controller.steerAccepted(steer.id));
        }
      });
    }
    const dispatch = step.dispatch;
    if (dispatch) {
      this.later(() => {
        if (this.consumeFailure()) {
          this.note('Next turn failed: runner offline (simulated)');
          this.apply(this.controller.deliveryFailed('runner offline (simulated)'));
        } else {
          this.note(`Sent ${dispatch.ids.length} follow-up(s) as the next turn`);
          this.options.appendTurn(dispatch.text, false);
          this.apply(this.controller.turnStarted());
        }
      });
    }
    if (step.interrupt) {
      this.note('Interrupt requested by Send now');
      this.later(() => this.endTurn());
    }
  }

  private consumeFailure(): boolean {
    if (!this.failNextDelivery()) return false;
    this.failNextDelivery.set(false);
    return true;
  }

  private later(run: () => void): void {
    const timer = setTimeout(() => {
      this.timers = this.timers.filter((entry) => entry !== timer);
      run();
    }, this.delayMs);
    this.timers.push(timer);
  }

  private note(line: string): void {
    this.log.update((lines) => [...lines.slice(-7), line]);
  }
}
