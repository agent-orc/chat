/**
 * Pure helpers for the `opinion.group` event (0.9.0): the visible labels of
 * the outcome badge, the verdict line and the column status, and the width
 * rule that puts the two answers side by side. No Angular, no DOM.
 */
import type {
  ConversationOpinion,
  OpinionOutcome,
  OpinionStance,
  OpinionStatus,
  OpinionVerdict,
} from './conversation-event';

/** Narrowest group width (px) at which the opinions sit side by side. */
export const OPINION_GROUP_SIDE_BY_SIDE_MIN_WIDTH = 720;

/** How the opinion columns are laid out. */
export type OpinionGroupLayout = 'side-by-side' | 'stacked';

/** Label shown on a blind opinion. */
export const OPINION_BLIND_LABEL = 'did not see the first answer';

/** Label shown next to the author of the decision. */
export const OPINION_DECIDES_LABEL = 'decides';

const OUTCOME_LABELS: Record<OpinionOutcome, string> = {
  pending: 'Pending',
  agree: 'Agree',
  dissent: 'Dissent',
};

const STANCE_LABELS: Record<OpinionStance, string> = {
  yes: 'Yes',
  no: 'No',
  conditional: 'Conditional',
};

const STATUS_LABELS: Record<OpinionStatus, string> = {
  running: 'Answering…',
  done: 'Answered',
  failed: 'Failed',
};

/**
 * Side by side from {@link OPINION_GROUP_SIDE_BY_SIDE_MIN_WIDTH} on, stacked
 * below it. An unknown width (not measured yet, server rendering) stacks,
 * which is readable at every width.
 */
export function opinionGroupLayout(widthPx: number | null | undefined): OpinionGroupLayout {
  return typeof widthPx === 'number' && widthPx >= OPINION_GROUP_SIDE_BY_SIDE_MIN_WIDTH
    ? 'side-by-side'
    : 'stacked';
}

/** Badge text of an outcome; an unknown value reads `Pending`. */
export function opinionOutcomeLabel(outcome: OpinionOutcome): string {
  return OUTCOME_LABELS[outcome] ?? OUTCOME_LABELS.pending;
}

/** Visible stance word of a verdict; an unknown value reads `Conditional`. */
export function opinionStanceLabel(stance: OpinionStance): string {
  return STANCE_LABELS[stance] ?? STANCE_LABELS.conditional;
}

/** Status text of an opinion column; an unknown value reads as running. */
export function opinionStatusLabel(status: OpinionStatus): string {
  return STATUS_LABELS[status] ?? STATUS_LABELS.running;
}

/**
 * The verdict line under an answer, e.g. `Verdict: Yes · Ship it (option b)`.
 * Null when there is no verdict.
 */
export function opinionVerdictLine(verdict: OpinionVerdict | null | undefined): string | null {
  if (!verdict) return null;
  const position = verdict.position?.trim();
  let line = `Verdict: ${opinionStanceLabel(verdict.stance)}`;
  if (position) line += ` · ${position}`;
  const option = verdict.optionId?.trim();
  if (option) line += ` (option ${option})`;
  return line;
}

/** True while any opinion of the group is still streaming. */
export function opinionGroupRunning(opinions: readonly ConversationOpinion[]): boolean {
  return opinions.some((opinion) => opinion.status === 'running');
}
