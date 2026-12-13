import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { MarkdownViewComponent } from 'coding-agent-chat/markdown';
import type {
  ApprovalDecision,
  ApprovalDecisionKind,
  ApprovalField,
  ApprovalRequestEvent,
  ApprovalRiskLevel,
} from 'coding-agent-chat/core';

/** Output of an approval block: one decision per block id. */
export interface ApprovalDecidedEvent {
  id: string;
  decision: ApprovalDecisionKind;
  /** Changed field values by field id; absent when nothing was edited. */
  editedFields?: Readonly<Record<string, string>>;
}

const RISK_LABELS: Record<ApprovalRiskLevel, string> = {
  low: 'Low risk',
  medium: 'Medium risk',
  high: 'High risk',
};

let approvalBlockCounter = 0;

/**
 * Renders an `approval.request` event: title, risk level, markdown summary
 * and a field list, with Approve, Edit and Reject. Edit turns the editable
 * fields into inputs; approving then reports only the fields that changed.
 *
 * The block emits {@link decided} at most once. After that, or when the
 * event (or the {@link decision} input) already carries a decision, it
 * renders read-only with the outcome.
 */
@Component({
  selector: 'cac-approval-block',
  standalone: true,
  imports: [MarkdownViewComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './approval-block.component.html',
  styleUrl: './approval-block.component.scss',
})
export class ApprovalBlockComponent {
  readonly event = input.required<ApprovalRequestEvent>();
  /** A decision recorded outside the event, e.g. by the conversation view. The event's own `decision` wins over it. */
  readonly decision = input<ApprovalDecision | null>(null);
  readonly decided = output<ApprovalDecidedEvent>();

  readonly idPrefix = `cac-approval-${++approvalBlockCounter}`;
  readonly editing = signal(false);
  readonly editValues = signal<Readonly<Record<string, string>>>({});
  private readonly localDecision = signal<ApprovalDecision | null>(null);

  /** The decision that makes the block read-only, if any. */
  readonly effectiveDecision = computed<ApprovalDecision | null>(
    () => this.event().decision ?? this.decision() ?? this.localDecision(),
  );
  readonly readOnly = computed(() => this.effectiveDecision() !== null);
  readonly riskLabel = computed(() => RISK_LABELS[this.event().risk] ?? RISK_LABELS.medium);
  readonly hasEditableFields = computed(() => this.event().fields.some((f) => isEditable(f)));

  readonly outcomeLabel = computed<string | null>(() => {
    const decision = this.effectiveDecision();
    if (!decision) return null;
    if (decision.decision === 'reject') return 'Rejected';
    return decision.editedFields && Object.keys(decision.editedFields).length
      ? 'Approved with changes'
      : 'Approved';
  });

  isEditable(field: ApprovalField): boolean {
    return isEditable(field);
  }

  fieldInputId(index: number): string {
    return `${this.idPrefix}-field-${index}`;
  }

  /** The value shown for a field: the decided edit, the live edit, or the proposal. */
  fieldValue(field: ApprovalField): string {
    const decided = this.effectiveDecision()?.editedFields?.[field.id];
    if (decided !== undefined) return decided;
    if (this.editing()) return this.editValues()[field.id] ?? field.value;
    return field.value;
  }

  fieldEdited(field: ApprovalField): boolean {
    return this.effectiveDecision()?.editedFields?.[field.id] !== undefined;
  }

  startEdit(): void {
    if (this.readOnly()) return;
    const values: Record<string, string> = {};
    for (const field of this.event().fields) values[field.id] = field.value;
    this.editValues.set(values);
    this.editing.set(true);
  }

  cancelEdit(): void {
    this.editing.set(false);
    this.editValues.set({});
  }

  onFieldInput(field: ApprovalField, event: Event): void {
    const value = (event.target as HTMLInputElement | HTMLTextAreaElement).value;
    this.editValues.update((values) => ({ ...values, [field.id]: value }));
  }

  approve(): void {
    this.decide('approve');
  }

  reject(): void {
    this.decide('reject');
  }

  private decide(kind: ApprovalDecisionKind): void {
    if (this.readOnly()) return;
    const edited = kind === 'approve' && this.editing() ? this.changedFields() : null;
    const decision: ApprovalDecision = edited
      ? { decision: kind, editedFields: edited }
      : { decision: kind };
    this.localDecision.set(decision);
    this.editing.set(false);
    const out: ApprovalDecidedEvent = { id: this.event().id, decision: kind };
    if (edited) out.editedFields = edited;
    this.decided.emit(out);
  }

  private changedFields(): Record<string, string> | null {
    const values = this.editValues();
    const changed: Record<string, string> = {};
    for (const field of this.event().fields) {
      if (!isEditable(field)) continue;
      const value = values[field.id];
      if (value !== undefined && value !== field.value) changed[field.id] = value;
    }
    return Object.keys(changed).length ? changed : null;
  }
}

function isEditable(field: ApprovalField): boolean {
  return field.editable !== false;
}
