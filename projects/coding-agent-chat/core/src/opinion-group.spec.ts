import { describe, expect, it } from 'vitest';

import { CONVERSATION_EVENT_KINDS } from './conversation-event';
import {
  OPINION_GROUP_SIDE_BY_SIDE_MIN_WIDTH,
  opinionGroupLayout,
  opinionGroupRunning,
  opinionOutcomeLabel,
  opinionStanceLabel,
  opinionStatusLabel,
  opinionVerdictLine,
} from './opinion-group';

describe('opinion group helpers', () => {
  it('registers the opinion.group kind', () => {
    expect(CONVERSATION_EVENT_KINDS).toContain('opinion.group');
  });

  it('puts opinions side by side from 720 px and stacks below', () => {
    expect(OPINION_GROUP_SIDE_BY_SIDE_MIN_WIDTH).toBe(720);
    expect(opinionGroupLayout(720)).toBe('side-by-side');
    expect(opinionGroupLayout(1200)).toBe('side-by-side');
    expect(opinionGroupLayout(719.5)).toBe('stacked');
    expect(opinionGroupLayout(0)).toBe('stacked');
    expect(opinionGroupLayout(null)).toBe('stacked');
    expect(opinionGroupLayout(undefined)).toBe('stacked');
  });

  it('labels outcomes, stances and statuses with text', () => {
    expect(opinionOutcomeLabel('agree')).toBe('Agree');
    expect(opinionOutcomeLabel('dissent')).toBe('Dissent');
    expect(opinionOutcomeLabel('pending')).toBe('Pending');
    expect(opinionOutcomeLabel('other' as never)).toBe('Pending');
    expect(opinionStanceLabel('yes')).toBe('Yes');
    expect(opinionStanceLabel('no')).toBe('No');
    expect(opinionStanceLabel('conditional')).toBe('Conditional');
    expect(opinionStatusLabel('running')).toBe('Answering…');
    expect(opinionStatusLabel('failed')).toBe('Failed');
  });

  it('builds the verdict line', () => {
    expect(opinionVerdictLine(null)).toBeNull();
    expect(opinionVerdictLine({ stance: 'yes', position: 'Ship it' })).toBe(
      'Verdict: Yes · Ship it',
    );
    expect(opinionVerdictLine({ stance: 'no', position: ' Wait ', optionId: 'b' })).toBe(
      'Verdict: No · Wait (option b)',
    );
    expect(opinionVerdictLine({ stance: 'conditional', position: '' })).toBe(
      'Verdict: Conditional',
    );
  });

  it('reports a running group while any opinion streams', () => {
    const author = { id: 'a', name: 'A', kind: 'agent' as const };
    expect(
      opinionGroupRunning([
        { author, text: '', status: 'done', blind: false },
        { author, text: '', status: 'running', blind: true },
      ]),
    ).toBe(true);
    expect(opinionGroupRunning([{ author, text: '', status: 'failed', blind: false }])).toBe(false);
  });
});
