import { describe, expect, it } from 'vitest';
import {
  resolveTurnMetadata,
  summarizeTurnMetadata,
  summarizeTurnMetadataSources,
  turnMetadataChips,
  turnMetadataFromBinding,
  turnMetadataSourceChips,
  visibleTurnMetadata,
  type TurnMetadata,
  type TurnMetadataOptions,
} from './turn-metadata';

const turn: TurnMetadata = {
  mode: 'codex-exec',
  provider: 'OpenAI',
  model: 'gpt-example',
  tokens: { input: 100, cachedInput: 25, output: 40, reasoning: 12 },
  cost: { amount: 0.007, currency: 'USD', priceSource: 'catalog-2026' },
  durations: { startedAt: '2026-09-26T10:00:00Z', finishedAt: '2026-09-26T10:00:02Z' },
  sessionId: 'session-1',
};

const options: TurnMetadataOptions = {
  capabilities: {
    'codex-exec': {
      fields: [
        'model',
        'tokens.input',
        'tokens.cachedInput',
        'tokens.output',
        'cost.amount',
        'cost.currency',
        'durations.startedAt',
        'durations.finishedAt',
        'durations.totalMs',
      ],
    },
  },
};

describe('turn metadata capabilities', () => {
  it('keeps only capable, present fields and never promotes a missing cost currency', () => {
    expect(visibleTurnMetadata(turn, options)).toMatchObject({
      model: 'gpt-example',
      tokens: { input: 100, cachedInput: 25, output: 40 },
      cost: { amount: 0.007, currency: 'USD' },
    });
    expect(visibleTurnMetadata(turn, options)?.provider).toBeUndefined();
    expect(visibleTurnMetadata(turn, options)?.sessionId).toBeUndefined();
    expect(visibleTurnMetadata(turn, options)?.tokens?.reasoning).toBeUndefined();
    expect(visibleTurnMetadata(turn, { capabilities: {} })).toBeNull();
    expect(visibleTurnMetadata(turn, { ...options, enabled: false })).toBeNull();
    expect(visibleTurnMetadata(turn, { ...options, fields: ['model'] })?.tokens).toBeUndefined();
    expect(
      visibleTurnMetadata(
        { ...turn, cost: { amount: 1, currency: 'USD' } },
        {
          capabilities: { 'codex-exec': { fields: ['cost.amount'] } },
        },
      ),
    ).toBeNull();
  });

  it('renders partial tokens without claiming an unknown total', () => {
    const chips = turnMetadataChips({ mode: 'codex-exec', tokens: { cachedInput: 25 } }, options);
    expect(chips).toEqual([
      { label: 'Tokens', value: 'cached input 25', title: 'Tokens: cached input 25' },
    ]);
    expect(turnMetadataChips(turn, options).map((chip) => chip.label)).toEqual([
      'Model',
      'Tokens',
      'Cost',
      'Duration',
      'Started',
      'Finished',
    ]);
  });

  it('sums input and output once, keeps currencies separate, and averages reported latency', () => {
    expect(
      summarizeTurnMetadata(
        [
          turn,
          {
            ...turn,
            tokens: { input: 10, output: 5 },
            cost: { amount: 0.003, currency: 'EUR' },
            durations: { totalMs: 1000 },
          },
        ],
        options,
      ),
    ).toEqual({
      turns: 2,
      tokens: 155,
      costs: [
        { currency: 'USD', amount: 0.007 },
        { currency: 'EUR', amount: 0.003 },
      ],
      averageLatencyMs: 1500,
    });
  });

  it('counts assistant turns without metadata but does not fabricate their usage', () => {
    expect(summarizeTurnMetadata([turn, undefined], options)).toMatchObject({
      turns: 2,
      tokens: 140,
      averageLatencyMs: 2000,
    });
  });
});

describe('turn metadata binding', () => {
  const binding = {
    model: 'gpt-6-astra',
    effort: 'medium',
    providerThreadId: 'thread-1',
    host: 'runner-01',
    inputTokens: 10,
    cachedInputTokens: 20,
    outputTokens: 5,
    reasoningTokens: 2,
    cost: 0.0001,
    currency: 'USD',
    priceCatalogueVersion: 'TokenEconomy/0.3.5',
    queueDurationMs: 3000,
    runDurationMs: 4000,
  };
  const all = {
    tokens: true,
    cost: true,
    reasoningTokens: true,
    queueDuration: true,
    runDuration: true,
    providerThreadId: true,
  };

  it('maps the Studio adapter shape onto nested metadata and capabilities', () => {
    const { metadata, capabilities } = turnMetadataFromBinding(binding, all);
    expect(metadata).toEqual({
      model: 'gpt-6-astra',
      thinkingLevel: 'medium',
      host: 'runner-01',
      threadId: 'thread-1',
      tokens: { input: 10, cachedInput: 20, output: 5, reasoning: 2 },
      cost: { amount: 0.0001, currency: 'USD', priceSource: 'TokenEconomy/0.3.5' },
      durations: { queueMs: 3000, totalMs: 4000 },
    });
    expect(capabilities.fields).toContain('durations.queueMs');
    expect(capabilities.fields).toContain('threadId');
  });

  it('shows only the facts the binding capabilities allow', () => {
    const chips = turnMetadataSourceChips(
      {
        metadata: binding,
        metadataCapabilities: { ...all, cost: false, reasoningTokens: false, queueDuration: false },
      },
      {},
    );
    const labels = chips.map((chip) => chip.label);
    expect(labels).toEqual(['Model', 'Think', 'Tokens', 'Duration', 'Thread', 'Host']);
    expect(chips.find((chip) => chip.label === 'Tokens')?.title).not.toContain('reasoning');
  });

  it('derives capabilities from present facts and still honours the host opt-out', () => {
    const chips = turnMetadataSourceChips({ metadata: { queueDurationMs: 250 } }, {});
    expect(chips).toEqual([expect.objectContaining({ label: 'Queue', value: '250 ms' })]);
    expect(turnMetadataSourceChips({ metadata: binding }, { enabled: false })).toEqual([]);
    expect(turnMetadataSourceChips({ metadata: binding }, { fields: ['model'] })).toEqual([
      expect.objectContaining({ label: 'Model' }),
    ]);
  });

  it('prefers nested turnMetadata and summarises mixed sources per turn', () => {
    expect(resolveTurnMetadata({}, {})).toBeNull();
    const nested = { mode: 'm', model: 'nested' };
    expect(resolveTurnMetadata({ turnMetadata: nested, metadata: binding }, {})?.metadata).toBe(
      nested,
    );
    const summary = summarizeTurnMetadataSources(
      [{ metadata: binding, metadataCapabilities: all }, { turnMetadata: nested }, {}],
      { capabilities: { m: { fields: ['model'] } } },
    );
    expect(summary).toEqual({
      turns: 3,
      tokens: 15,
      costs: [{ currency: 'USD', amount: 0.0001 }],
      averageLatencyMs: 4000,
    });
  });
});
