import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import {
  normalizeQuestionOptions,
  type QuestionAnswer,
  type QuestionOption,
  type QuestionOptionsEvent,
} from 'coding-agent-chat/core';

/** Output of an option question: either an option id or a free-text answer. */
export interface OptionChosenEvent {
  id: string;
  optionId?: string;
  text?: string;
}

let optionQuestionCounter = 0;

/**
 * Renders a `question.options` event: the question, 2 to 6 option buttons
 * (one may be marked recommended) and an optional free-text answer.
 *
 * The block emits {@link chosen} at most once. After that, or when the event
 * (or the {@link answer} input) already carries an answer, it shows the
 * choice read-only.
 */
@Component({
  selector: 'cac-option-question',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './option-question.component.html',
  styleUrl: './option-question.component.scss',
})
export class OptionQuestionComponent {
  readonly event = input.required<QuestionOptionsEvent>();
  /** An answer recorded outside the event, e.g. by the conversation view. The event's own `answer` wins over it. */
  readonly answer = input<QuestionAnswer | null>(null);
  readonly chosen = output<OptionChosenEvent>();

  readonly idPrefix = `cac-question-${++optionQuestionCounter}`;
  readonly freeText = signal('');
  private readonly localAnswer = signal<QuestionAnswer | null>(null);

  readonly options = computed<readonly QuestionOption[]>(() =>
    normalizeQuestionOptions(this.event().options),
  );
  readonly effectiveAnswer = computed<QuestionAnswer | null>(
    () => this.event().answer ?? this.answer() ?? this.localAnswer(),
  );
  readonly answered = computed(() => this.effectiveAnswer() !== null);

  /** Read-only text of the answer: the chosen option's label or the free text. */
  readonly answerLabel = computed<string | null>(() => {
    const answer = this.effectiveAnswer();
    if (!answer) return null;
    if (answer.optionId) {
      const option = this.event().options.find((o) => o.id === answer.optionId);
      return option?.label ?? answer.optionId;
    }
    return answer.text ?? '';
  });

  optionAriaLabel(option: QuestionOption): string {
    const parts = [option.label];
    if (option.recommended) parts.push('recommended');
    if (option.description) parts.push(option.description);
    return parts.join(', ');
  }

  choose(option: QuestionOption): void {
    if (this.answered()) return;
    this.localAnswer.set({ optionId: option.id });
    this.chosen.emit({ id: this.event().id, optionId: option.id });
  }

  onFreeTextInput(event: Event): void {
    this.freeText.set((event.target as HTMLInputElement).value);
  }

  submitFreeText(event?: Event): void {
    event?.preventDefault();
    if (this.answered() || !this.event().allowFreeText) return;
    const text = this.freeText().trim();
    if (!text) return;
    this.localAnswer.set({ text });
    this.chosen.emit({ id: this.event().id, text });
  }
}
