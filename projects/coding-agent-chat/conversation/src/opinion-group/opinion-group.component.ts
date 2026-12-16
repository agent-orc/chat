import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { MarkdownViewComponent } from 'coding-agent-chat/markdown';
import { ParticipantAvatarComponent } from 'coding-agent-chat/shared';
import {
  OPINION_BLIND_LABEL,
  OPINION_DECIDES_LABEL,
  opinionGroupLayout,
  opinionGroupRunning,
  opinionOutcomeLabel,
  opinionStatusLabel,
  opinionVerdictLine,
  type ConversationOpinion,
  type OpinionGroupEvent,
  type OpinionGroupLayout,
  type OpinionOutcome,
} from 'coding-agent-chat/core';

const OUTCOME_GLYPHS: Record<OpinionOutcome, string> = {
  pending: '…',
  agree: '✓',
  dissent: '≠',
};

/**
 * Renders an `opinion.group` event (0.9.0): the question, the answers side
 * by side (stacked when the group is narrower than 720 px), each with the
 * author header, a `did not see the first answer` label on a blind answer
 * and its verdict line; an outcome badge with text; and the deciding
 * participant's answer below with a `decides` label.
 *
 * The layout follows the group's own width, measured with a
 * `ResizeObserver`, so an embedded chat pane stacks even on a wide screen.
 * A host re-emits the event with longer texts while the answers stream;
 * each column updates in place.
 */
@Component({
  selector: 'cac-opinion-group',
  standalone: true,
  imports: [MarkdownViewComponent, ParticipantAvatarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './opinion-group.component.html',
  styleUrl: './opinion-group.component.scss',
})
export class OpinionGroupComponent {
  readonly event = input.required<OpinionGroupEvent>();

  readonly blindLabel = OPINION_BLIND_LABEL;
  readonly decidesLabel = OPINION_DECIDES_LABEL;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Measured width of the group in px; null until measured. */
  readonly width = signal<number | null>(null);
  readonly layout = computed<OpinionGroupLayout>(() => opinionGroupLayout(this.width()));

  readonly outcome = computed<OpinionOutcome>(() => {
    const value = this.event().outcome;
    return value in OUTCOME_GLYPHS ? value : 'pending';
  });
  readonly outcomeLabel = computed(() => opinionOutcomeLabel(this.outcome()));
  readonly outcomeGlyph = computed(() => OUTCOME_GLYPHS[this.outcome()]);
  readonly running = computed(() => opinionGroupRunning(this.event().opinions ?? []));
  readonly decision = computed(() => {
    const decision = this.event().decision;
    return decision && decision.author ? decision : null;
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.host.nativeElement;
      this.width.set(el.getBoundingClientRect().width || null);
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver((entries) => {
        const entry = entries[entries.length - 1];
        if (entry) this.width.set(entry.contentRect.width);
      });
      observer.observe(el);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  statusLabel(opinion: ConversationOpinion): string {
    return opinionStatusLabel(opinion.status);
  }

  verdictLine(opinion: ConversationOpinion): string | null {
    return opinionVerdictLine(opinion.verdict);
  }

  /** Column label for screen readers, e.g. `Answer 2 of 2 by Bo Chen`. */
  columnLabel(opinion: ConversationOpinion, index: number, total: number): string {
    return `Answer ${index + 1} of ${total} by ${opinion.author.name}`;
  }
}
