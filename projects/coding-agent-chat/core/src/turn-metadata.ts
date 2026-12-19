/** Facts supplied by the host for one assistant turn. Omitted facts stay unknown. */
export interface TurnMetadata {
  provider?: string;
  model?: string;
  /** Host-defined mode key, such as `codex-exec` or `chat-session`. */
  mode?: string;
  thinkingLevel?: string;
  tokens?: {
    input?: number;
    cachedInput?: number;
    output?: number;
    reasoning?: number;
  };
  cost?: { amount?: number; currency?: string; priceSource?: string };
  durations?: {
    queuedAt?: string;
    startedAt?: string;
    firstTokenAt?: string;
    finishedAt?: string;
    /** Measured elapsed time supplied by the host, in milliseconds. */
    totalMs?: number;
    /** Measured time the turn waited in a queue before it started, in milliseconds. */
    queueMs?: number;
    /** Time from the start of the run to its first output of any kind, in milliseconds. */
    firstOutputMs?: number;
    /** Time from the start of the run to its first visible answer text, in milliseconds. */
    firstTextMs?: number;
  };
  sessionId?: string;
  threadId?: string;
  host?: string;
  seat?: string;
}

export type TurnMetadataField =
  | 'provider'
  | 'model'
  | 'mode'
  | 'thinkingLevel'
  | 'tokens.input'
  | 'tokens.cachedInput'
  | 'tokens.output'
  | 'tokens.reasoning'
  | 'cost.amount'
  | 'cost.currency'
  | 'cost.priceSource'
  | 'durations.queuedAt'
  | 'durations.startedAt'
  | 'durations.firstTokenAt'
  | 'durations.finishedAt'
  | 'durations.totalMs'
  | 'durations.queueMs'
  | 'durations.firstOutputMs'
  | 'durations.firstTextMs'
  | 'sessionId'
  | 'threadId'
  | 'host'
  | 'seat';

/** The fields a particular host mode can actually report. */
export interface TurnMetadataCapabilities {
  fields: readonly TurnMetadataField[];
}

/** Options for metadata rendering. No capabilities means no new metadata UI. */
export interface TurnMetadataOptions {
  enabled?: boolean;
  fields?: readonly TurnMetadataField[];
  capabilities?: Readonly<Record<string, TurnMetadataCapabilities>>;
}

export interface TurnMetadataChip {
  label: string;
  value: string;
  title: string;
}

function allowed(
  field: TurnMetadataField,
  metadata: TurnMetadata,
  options: TurnMetadataOptions,
): boolean {
  if (options.enabled === false) return false;
  const capable =
    options.capabilities?.[metadata.mode ?? '']?.fields ?? options.capabilities?.['*']?.fields;
  return (
    !!capable?.includes(field) && (options.fields === undefined || options.fields.includes(field))
  );
}

function number(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** Filter both unsupported and absent facts before they reach a renderer. */
export function visibleTurnMetadata(
  metadata: TurnMetadata | null | undefined,
  options: TurnMetadataOptions,
): TurnMetadata | null {
  if (!metadata) return null;
  const text = (field: TurnMetadataField, value: string | undefined) =>
    allowed(field, metadata, options) && value?.trim() ? value.trim() : undefined;
  const numeric = (field: TurnMetadataField, value: number | undefined) =>
    allowed(field, metadata, options) ? number(value) : undefined;
  const tokens = {
    input: numeric('tokens.input', metadata.tokens?.input),
    cachedInput: numeric('tokens.cachedInput', metadata.tokens?.cachedInput),
    output: numeric('tokens.output', metadata.tokens?.output),
    reasoning: numeric('tokens.reasoning', metadata.tokens?.reasoning),
  };
  const amount = numeric('cost.amount', metadata.cost?.amount);
  const currency = text('cost.currency', metadata.cost?.currency);
  const durations = {
    queuedAt: text('durations.queuedAt', metadata.durations?.queuedAt),
    startedAt: text('durations.startedAt', metadata.durations?.startedAt),
    firstTokenAt: text('durations.firstTokenAt', metadata.durations?.firstTokenAt),
    finishedAt: text('durations.finishedAt', metadata.durations?.finishedAt),
    totalMs: numeric('durations.totalMs', metadata.durations?.totalMs),
    queueMs: numeric('durations.queueMs', metadata.durations?.queueMs),
    firstOutputMs: numeric('durations.firstOutputMs', metadata.durations?.firstOutputMs),
    firstTextMs: numeric('durations.firstTextMs', metadata.durations?.firstTextMs),
  };
  const result: TurnMetadata = {
    provider: text('provider', metadata.provider),
    model: text('model', metadata.model),
    mode: text('mode', metadata.mode),
    thinkingLevel: text('thinkingLevel', metadata.thinkingLevel),
    tokens: Object.values(tokens).some((v) => v !== undefined) ? tokens : undefined,
    cost:
      amount !== undefined && currency
        ? { amount, currency, priceSource: text('cost.priceSource', metadata.cost?.priceSource) }
        : undefined,
    durations: Object.values(durations).some((v) => v !== undefined) ? durations : undefined,
    sessionId: text('sessionId', metadata.sessionId),
    threadId: text('threadId', metadata.threadId),
    host: text('host', metadata.host),
    seat: text('seat', metadata.seat),
  };
  return Object.values(result).some((v) => v !== undefined) ? result : null;
}

function formatMs(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function durationMs(durations: TurnMetadata['durations']): number | undefined {
  if (durations?.totalMs !== undefined) return durations.totalMs;
  if (!durations?.startedAt || !durations.finishedAt) return undefined;
  const elapsed = Date.parse(durations.finishedAt) - Date.parse(durations.startedAt);
  return Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : undefined;
}

/**
 * "First text 1.6 s" with both first-output facts in the tooltip. Falls back
 * to "First output" when the run reported output but no text yet.
 */
function firstOutputChip(durations: TurnMetadata['durations']): TurnMetadataChip | null {
  const text = durations?.firstTextMs;
  const output = durations?.firstOutputMs;
  if (text === undefined && output === undefined) return null;
  const details = [
    text !== undefined ? `first text after ${text} milliseconds` : null,
    output !== undefined ? `first output after ${output} milliseconds` : null,
  ]
    .filter(Boolean)
    .join(', ');
  const title = `${details.charAt(0).toUpperCase()}${details.slice(1)}, measured from the start of the run`;
  return text !== undefined
    ? { label: 'First text', value: formatMs(text), title }
    : { label: 'First output', value: formatMs(output!), title };
}

export function turnMetadataChips(
  metadata: TurnMetadata | null | undefined,
  options: TurnMetadataOptions,
): readonly TurnMetadataChip[] {
  const m = visibleTurnMetadata(metadata, options);
  if (!m) return [];
  const chips: TurnMetadataChip[] = [];
  const add = (label: string, value: string | undefined): void => {
    if (value) chips.push({ label, value, title: `${label} ${value}` });
  };
  if (m.model) chips.push({ label: 'Model', value: m.model, title: `Model ${m.model}` });
  add('Provider', m.provider);
  add('Mode', m.mode);
  add('Think', m.thinkingLevel);
  const tokenCount = (m.tokens?.input ?? 0) + (m.tokens?.output ?? 0);
  if (m.tokens?.input !== undefined || m.tokens?.output !== undefined) {
    const details = [
      m.tokens?.input !== undefined ? `input ${m.tokens.input}` : null,
      m.tokens?.cachedInput !== undefined ? `cached input ${m.tokens.cachedInput}` : null,
      m.tokens?.output !== undefined ? `output ${m.tokens.output}` : null,
      m.tokens?.reasoning !== undefined ? `reasoning ${m.tokens.reasoning}` : null,
    ]
      .filter(Boolean)
      .join(', ');
    const value =
      m.tokens.input !== undefined && m.tokens.output !== undefined
        ? tokenCount.toLocaleString('en-US')
        : m.tokens.input !== undefined
          ? `input ${m.tokens.input.toLocaleString('en-US')}`
          : `output ${m.tokens.output!.toLocaleString('en-US')}`;
    chips.push({ label: 'Tokens', value, title: `Tokens: ${details}` });
  } else if (m.tokens?.cachedInput !== undefined || m.tokens?.reasoning !== undefined) {
    const details = [
      m.tokens.cachedInput !== undefined ? `cached input ${m.tokens.cachedInput}` : null,
      m.tokens.reasoning !== undefined ? `reasoning ${m.tokens.reasoning}` : null,
    ]
      .filter(Boolean)
      .join(', ');
    chips.push({ label: 'Tokens', value: details, title: `Tokens: ${details}` });
  }
  if (m.cost?.amount !== undefined && m.cost.currency) {
    const value = `${m.cost.amount.toLocaleString('en-US', { maximumFractionDigits: 6 })} ${m.cost.currency}`;
    chips.push({
      label: 'Cost',
      value,
      title: `Cost ${value}${m.cost.priceSource ? `, source ${m.cost.priceSource}` : ''}`,
    });
  }
  const ms = durationMs(m.durations);
  if (ms !== undefined)
    chips.push({
      label: 'Duration',
      value: formatMs(ms),
      title: `Duration ${ms} milliseconds`,
    });
  const firstOutput = firstOutputChip(m.durations);
  if (firstOutput) chips.push(firstOutput);
  const queueMs = m.durations?.queueMs;
  if (queueMs !== undefined)
    chips.push({
      label: 'Queue',
      value: formatMs(queueMs),
      title: `Queued for ${queueMs} milliseconds before the run started`,
    });
  add('Queued', m.durations?.queuedAt);
  add('Started', m.durations?.startedAt);
  add('First token', m.durations?.firstTokenAt);
  add('Finished', m.durations?.finishedAt);
  add('Session', m.sessionId);
  add('Thread', m.threadId);
  add('Host', m.host);
  add('Seat', m.seat);
  return chips;
}

export interface TurnMetadataSummary {
  turns: number;
  tokens?: number;
  costs: readonly { currency: string; amount: number }[];
  averageLatencyMs?: number;
}

/** Summarise visible facts only; cached and reasoning tokens are subsets. */
export function summarizeTurnMetadata(
  turns: readonly (TurnMetadata | null | undefined)[],
  options: TurnMetadataOptions,
): TurnMetadataSummary | null {
  return summarizeVisible(
    turns.map((turn) => visibleTurnMetadata(turn, options)),
    turns.length,
  );
}

/**
 * Summarise turns that each carry their own metadata source, such as message
 * events using the flat {@link TurnMetadataBinding}. Capabilities resolve per
 * turn, so a binding's own capability flags apply to that turn only.
 */
export function summarizeTurnMetadataSources(
  turns: readonly TurnMetadataSource[],
  options: TurnMetadataOptions,
): TurnMetadataSummary | null {
  return summarizeVisible(
    turns.map((turn) => {
      const resolved = resolveTurnMetadata(turn, options);
      return resolved ? visibleTurnMetadata(resolved.metadata, resolved.options) : null;
    }),
    turns.length,
  );
}

function summarizeVisible(
  candidates: readonly (TurnMetadata | null)[],
  turnCount: number,
): TurnMetadataSummary | null {
  const visible = candidates.filter((turn): turn is TurnMetadata => turn !== null);
  if (!visible.length) return null;
  let tokens = 0;
  let tokenReports = 0;
  let latency = 0;
  let latencyReports = 0;
  const costs = new Map<string, number>();
  for (const turn of visible) {
    if (turn.tokens?.input !== undefined || turn.tokens?.output !== undefined) {
      tokens += (turn.tokens.input ?? 0) + (turn.tokens.output ?? 0);
      tokenReports++;
    }
    if (turn.cost?.amount !== undefined && turn.cost.currency)
      costs.set(turn.cost.currency, (costs.get(turn.cost.currency) ?? 0) + turn.cost.amount);
    const ms = durationMs(turn.durations);
    if (ms !== undefined) {
      latency += ms;
      latencyReports++;
    }
  }
  return {
    turns: turnCount,
    tokens: tokenReports ? tokens : undefined,
    costs: [...costs].map(([currency, amount]) => ({ currency, amount })),
    averageLatencyMs: latencyReports ? latency / latencyReports : undefined,
  };
}

export function turnMetadataSummaryLabel(summary: TurnMetadataSummary | null): string | null {
  if (!summary) return null;
  const parts = [`${summary.turns} ${summary.turns === 1 ? 'turn' : 'turns'}`];
  if (summary.tokens !== undefined)
    parts.push(`${summary.tokens.toLocaleString('en-US')} reported tokens`);
  for (const cost of summary.costs) {
    parts.push(
      `${cost.amount.toLocaleString('en-US', { maximumFractionDigits: 6 })} ${cost.currency}`,
    );
  }
  if (summary.averageLatencyMs !== undefined) {
    parts.push(`average latency ${(summary.averageLatencyMs / 1000).toFixed(1)} s`);
  }
  return parts.join(' · ');
}

/**
 * Flat per-turn metadata binding a host can attach to a message instead of
 * the nested {@link TurnMetadata}. It mirrors the shape the Agent Studio
 * orchestrator chat produces from its persisted turns (model, effort, tokens,
 * cost, queue and run durations). Omitted facts stay unknown.
 */
export interface TurnMetadataBinding {
  model?: string;
  /** Reasoning effort / thinking level the turn ran with. */
  effort?: string;
  /** Provider-side thread or session id of the turn. */
  providerThreadId?: string;
  /** Execution host (runner) name. */
  host?: string;
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  /** Cost amount in {@link currency}. Shown only together with a currency. */
  cost?: number;
  currency?: string;
  /** Price catalogue the cost was computed from, shown in the cost tooltip. */
  priceCatalogueVersion?: string;
  /** Time between queueing and start of the run, in milliseconds. */
  queueDurationMs?: number;
  /** Time between start and finish of the run, in milliseconds. */
  runDurationMs?: number;
  /** Time from the start of the run to its first output of any kind, in milliseconds. */
  firstOutputMs?: number;
  /** Time from the start of the run to its first visible answer text, in milliseconds. */
  firstTextMs?: number;
}

/**
 * Which optional facts of a {@link TurnMetadataBinding} the host can report
 * for this turn. Model, effort and host are shown whenever present.
 */
export interface TurnMetadataBindingCapabilities {
  tokens: boolean;
  cost: boolean;
  reasoningTokens: boolean;
  queueDuration: boolean;
  runDuration: boolean;
  providerThreadId: boolean;
  /**
   * The host records when the first output and the first text of the run
   * appeared ({@link TurnMetadataBinding.firstOutputMs} and
   * {@link TurnMetadataBinding.firstTextMs}). Optional so existing capability
   * objects keep compiling; absent means off.
   */
  firstOutput?: boolean;
}

/** Map a flat binding onto the nested metadata and the field capabilities it implies. */
export function turnMetadataFromBinding(
  binding: TurnMetadataBinding,
  capabilities?: TurnMetadataBindingCapabilities | null,
): { metadata: TurnMetadata; capabilities: TurnMetadataCapabilities } {
  const can = capabilities ?? {
    tokens: binding.inputTokens !== undefined || binding.outputTokens !== undefined,
    cost: binding.cost !== undefined,
    reasoningTokens: binding.reasoningTokens !== undefined,
    queueDuration: binding.queueDurationMs !== undefined,
    runDuration: binding.runDurationMs !== undefined,
    providerThreadId: !!binding.providerThreadId,
    firstOutput: binding.firstOutputMs !== undefined || binding.firstTextMs !== undefined,
  };
  const fields: TurnMetadataField[] = ['model', 'thinkingLevel', 'host'];
  if (can.tokens) fields.push('tokens.input', 'tokens.cachedInput', 'tokens.output');
  if (can.reasoningTokens) fields.push('tokens.reasoning');
  if (can.cost) fields.push('cost.amount', 'cost.currency', 'cost.priceSource');
  if (can.queueDuration) fields.push('durations.queueMs');
  if (can.runDuration) fields.push('durations.totalMs');
  if (can.providerThreadId) fields.push('threadId');
  if (can.firstOutput) fields.push('durations.firstOutputMs', 'durations.firstTextMs');
  const hasTokens =
    binding.inputTokens !== undefined ||
    binding.cachedInputTokens !== undefined ||
    binding.outputTokens !== undefined ||
    binding.reasoningTokens !== undefined;
  const hasCost =
    binding.cost !== undefined ||
    binding.currency !== undefined ||
    binding.priceCatalogueVersion !== undefined;
  const hasDurations =
    binding.queueDurationMs !== undefined ||
    binding.runDurationMs !== undefined ||
    binding.firstOutputMs !== undefined ||
    binding.firstTextMs !== undefined;
  const metadata: TurnMetadata = {
    model: binding.model,
    thinkingLevel: binding.effort,
    host: binding.host,
    threadId: binding.providerThreadId,
    tokens: hasTokens
      ? {
          input: binding.inputTokens,
          cachedInput: binding.cachedInputTokens,
          output: binding.outputTokens,
          reasoning: binding.reasoningTokens,
        }
      : undefined,
    cost: hasCost
      ? {
          amount: binding.cost,
          currency: binding.currency,
          priceSource: binding.priceCatalogueVersion,
        }
      : undefined,
    durations: hasDurations
      ? {
          queueMs: binding.queueDurationMs,
          totalMs: binding.runDurationMs,
          ...(binding.firstOutputMs !== undefined ? { firstOutputMs: binding.firstOutputMs } : {}),
          ...(binding.firstTextMs !== undefined ? { firstTextMs: binding.firstTextMs } : {}),
        }
      : undefined,
  };
  return { metadata, capabilities: { fields } };
}

/**
 * Anything that can carry turn metadata: the nested `turnMetadata` (filtered
 * by the host's mode capabilities) or the flat `metadata` binding with its
 * own per-turn `metadataCapabilities`. `turnMetadata` wins when both are set.
 */
export interface TurnMetadataSource {
  turnMetadata?: TurnMetadata | null;
  metadata?: TurnMetadataBinding | null;
  metadataCapabilities?: TurnMetadataBindingCapabilities | null;
}

/** Resolve a source to nested metadata plus the options its capabilities imply. */
export function resolveTurnMetadata(
  source: TurnMetadataSource,
  options: TurnMetadataOptions,
): { metadata: TurnMetadata; options: TurnMetadataOptions } | null {
  if (source.turnMetadata) return { metadata: source.turnMetadata, options };
  if (!source.metadata) return null;
  const bound = turnMetadataFromBinding(source.metadata, source.metadataCapabilities);
  // A binding carries no mode, so its capabilities register under the
  // empty mode key that visibleTurnMetadata looks up first. The host's
  // enabled flag and field allow-list still apply.
  return {
    metadata: bound.metadata,
    options: { ...options, capabilities: { '': bound.capabilities } },
  };
}

/** Chips for any {@link TurnMetadataSource}. */
export function turnMetadataSourceChips(
  source: TurnMetadataSource,
  options: TurnMetadataOptions,
): readonly TurnMetadataChip[] {
  const resolved = resolveTurnMetadata(source, options);
  return resolved ? turnMetadataChips(resolved.metadata, resolved.options) : [];
}
