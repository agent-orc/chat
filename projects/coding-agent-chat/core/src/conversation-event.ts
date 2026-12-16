/**
 * Pure data contract for the next-gen chat conversation grammar
 * (`Frontend:NextGenChat`).
 *
 * This module is the projection layer between raw evidence the app already
 * collects (CLI output lines, run timeline, screenshots, commits, token
 * usage, job metadata) and the renderer the chat hosts will consume. Every
 * type here must stay pure TypeScript: no Angular injection, no DOM types,
 * no localStorage reads, no service calls. Hosts pass the evidence in;
 * `ConversationEvent[]` comes out.
 *
 * The kind taxonomy is anchored in
 * `docs/mockups/chat-window-next-gen/activity-log-edge-cases.md` (the v6
 * edge-case taxonomy for tool burst, watchdog, orchestrator decision,
 * needs-input, capture-fail, parser warning, image evidence, token metric,
 * task and run markers, user / agent message) plus the v7 workbench events
 * (`workbench.summary`, `workbench.gitPreview`, `workbench.visualPreview`,
 * `metric.token`, `taskMarker`, `runMarker`, `traceLink`).
 *
 * Every event keeps a back-reference to the raw log range that produced it
 * so the Trace fallback stays one click away. The compact chat is allowed
 * to hide noise; it is not allowed to delete traceability.
 */
import type {
  TurnMetadata,
  TurnMetadataBinding,
  TurnMetadataBindingCapabilities,
} from './turn-metadata';
import type { ChatParticipant } from './chat-participant';

/**
 * Lanes a task can be in when a user types into the chat of a task that is no
 * longer being actively worked. These five literals mirror the host's
 * `TaskState` lane values exactly, inlined here so the wire contract has
 * ZERO host imports (the library owns its contract).
 */
export type ParentLane =
  '4-auto-review' | '5-human-review' | '5e-escalated' | '6-completed' | '7-archive';

/** 1-based, inclusive line range into the source CLI log. */
export interface RawLineRange {
  /** Logical key for the source log (e.g. job id or `cli-output.log`). */
  source: string;
  /** First line index, 1-based, inclusive. */
  start: number;
  /** Last line index, 1-based, inclusive. */
  end: number;
}

export interface TraceLink {
  /** Linked source range — the chat row's "open in Trace" target. */
  range: RawLineRange;
  /** Optional human label for the link ("Open run 4 in Trace"). */
  label?: string;
}

/** Tool families recognised by the projection. */
export type ToolFamily = 'read' | 'search' | 'command' | 'edit' | 'task' | 'todo' | 'other';

export type ToolBurstSamples = Readonly<Record<string, string | undefined>>;

export type ConversationEventSeverity = 'info' | 'warn' | 'error';

export interface ToolOutputHit {
  path: string;
  line: number;
  column?: number;
  text: string;
}

export interface ToolCommandExecution {
  command: string;
  status: 'running' | 'completed' | 'failed' | 'unknown';
  exitCode: number | null;
  output: string;
  outputLineCount: number;
  outputTruncated: boolean;
  hits?: readonly ToolOutputHit[];
}

/** Stable kind list. New kinds must be appended; existing values must not be reused. */
export type ConversationEventKind =
  // Message stream
  | 'message.user'
  | 'message.taskAgent'
  | 'message.orchestrator'
  | 'message.supervisor'
  | 'message.supportingAgent'
  // Activity-log edge cases (see activity-log-edge-cases.md)
  | 'toolBurst'
  | 'workPhase'
  | 'plan.update'
  | 'runtime.notice'
  | 'supervisor.wait'
  | 'decision.orchestrator'
  | 'agent.needsInput'
  | 'system.captureFail'
  | 'system.parserWarning'
  | 'system.status'
  | 'artifact.image'
  | 'metric.token'
  // V7 workbench events
  | 'workbench.summary'
  | 'workbench.gitPreview'
  | 'workbench.visualPreview'
  | 'workbench.debug'
  | 'taskMarker'
  | 'runMarker'
  | 'traceLink'
  // System / parser edge cases beyond the v6 baseline
  | 'system.schemaDrift'
  | 'system.unknownFrame'
  // Queued feedback on a closed / under-review task
  // (see feedback-queued-from-chat.md)
  | 'feedback.queued'
  // Interactive blocks (0.6.0): a proposed action awaiting a decision and a
  // question with option buttons. Both emit one typed answer per block.
  | 'approval.request'
  | 'question.options'
  // Participants (0.8.0): one participant hands the conversation to another.
  | 'conversation.handover'
  // Second opinion (0.9.0): two answers to one question, outcome and decision.
  | 'opinion.group';

interface ConversationEventBase {
  /** Stable id, deterministic per source range so renderers can dedupe. */
  id: string;
  kind: ConversationEventKind;
  /** ISO timestamp from the originating evidence row. */
  timestamp: string;
  /** Optional severity for renderers that style by level. */
  severity?: ConversationEventSeverity;
  /** Run index from the run timeline, when known. */
  runId?: number;
  /**
   * Model that generated this output, when it can be attributed in-band.
   * Sourced from the per-run `[taskboard] Started ... model=` marker in
   * cli-output.log, so it tracks model switches between runs (a continue /
   * recovery run on a different model carries that run's model, not a single
   * global task model). Left undefined for outputs whose model is not
   * recoverable from the log (user turns, orchestrator decisions, aspect
   * reviews — those run on a separate decision/fast model the log does not
   * record per line).
   */
  model?: string | null;
  /**
   * Thinking level the run was started with (e.g. `high`), when the per-run
   * `[taskboard] Started ... thinkingLevel=` marker names one. Same
   * attribution lifecycle as {@link model}: per run, tracks mid-task
   * switches, undefined when the log does not record it.
   */
  thinkingLevel?: string | null;
  /** Job id when the host has cross-task context (project side sheet). */
  jobId?: string;
  /** Back-reference to raw log lines. Required so Trace stays one click away. */
  rawRange: RawLineRange;
  /**
   * Hint to the renderer that the event should start collapsed even though
   * its body may be long. Tool bursts and parser warnings default to true.
   */
  collapsedByDefault?: boolean;
  /**
   * Participant the event is attributed to (0.8.0). Message rows show its
   * avatar, name and role in the header and group consecutive messages of
   * the same author; without it the header shows the actor as before.
   */
  author?: ChatParticipant | null;
}

export interface MessageEvent extends ConversationEventBase {
  kind:
    | 'message.user'
    | 'message.taskAgent'
    | 'message.orchestrator'
    | 'message.supervisor'
    | 'message.supportingAgent';
  /** Plain or markdown text. The renderer decides how to format. */
  body: string;
  /** Optional capability-filtered usage and execution facts for this assistant turn. */
  turnMetadata?: TurnMetadata | null;
  /**
   * Flat per-turn metadata binding (model, effort, tokens, cost, queue and
   * run durations). Used when {@link turnMetadata} is absent; its
   * capabilities come from {@link metadataCapabilities} instead of the
   * host's per-mode options.
   */
  metadata?: TurnMetadataBinding | null;
  /** Facts the host can report for {@link metadata}; derived from present values when omitted. */
  metadataCapabilities?: TurnMetadataBindingCapabilities | null;
  /**
   * True while this reply is still streaming. Hosts re-emit the event with
   * the same id and a longer {@link body}; the renderer updates the item in
   * place, marks it busy and keeps following the bottom.
   */
  pending?: boolean;
  /**
   * Renderer-safe semantic content derived from {@link body}. Only
   * `markdown` payloads may enter a Markdown parser; source files, diffs,
   * HTML, JSON, and raw logs must be rendered by their typed surface.
   *
   * Optional for backwards wire compatibility with archived events. New
   * projections always populate it.
   */
  content?: readonly import('./message-content').MessageContentPayload[];
  /** Display name for the actor (e.g. `Orchestrator`, `Agent`, `You`). */
  actor: string;
  /** Optional target chip ("→ task: foo") used by user steering messages. */
  target?: string;
  /** Attachment paths or URIs the host already resolved. */
  attachments?: readonly string[];
  /** Raw transport evidence retained for a per-turn diagnostics/details view. */
  diagnostics?: {
    rawBody: string;
    strippedEnvelopes: readonly string[];
  };
}

/** Live state of a tool burst reported by a streaming host. */
export type ToolBurstStatus = 'running' | 'done' | 'failed';

export interface ToolBurstEvent extends ConversationEventBase {
  kind: 'toolBurst';
  /**
   * Live state for hosts that stream steps. A host re-emits the burst with
   * the same id while it runs; the renderer updates the row in place. Once
   * the turn has ended, consecutive bursts with a terminal status fold into
   * one summary row. Omit for projected, already-finished transcripts.
   */
  status?: ToolBurstStatus;
  /** Total number of tool calls across families. */
  count: number;
  /** Per-family counts. Missing families are treated as zero. */
  families: Partial<Record<ToolFamily, number>>;
  /** Number of calls that ended in error. */
  failures: number;
  /** Wall-clock span in milliseconds, from first to last call. */
  durationMs: number;
  /** Files touched (edit / write / delete). */
  files?: readonly string[];
  /** Test commands and final pass/fail status, when detected. */
  tests?: readonly { command: string; status: 'pass' | 'fail' | 'unknown' }[];
  /** Artifact paths produced (screenshots, reports, etc.). */
  artifacts?: readonly string[];
  /** Representative example per family for the collapsed badge. */
  samples?: ToolBurstSamples;
  /** Shell / PowerShell executions with compact output previews. */
  commands?: readonly ToolCommandExecution[];
}

/**
 * One continuous burst of runtime work between conversational turns.
 *
 * Codex emits structured `item.*` lifecycle frames around the command groups
 * that already make up a tool burst. A work phase absorbs those surrounding
 * frames, folds file-change metadata into the aggregate, and preserves one
 * collapsed row instead of exposing every lifecycle transition separately.
 */
export interface WorkPhaseEvent extends Omit<ToolBurstEvent, 'kind'> {
  kind: 'workPhase';
  /** Tool clusters joined by structured runtime metadata inside this phase. */
  segmentCount: number;
  /** Structured frames folded into the phase and retained in the raw trace. */
  runtimeFrameCount: number;
}

/** Status of a single plan / todo item, normalised across CLIs. */
export type PlanItemStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';

/** One entry in an agent task plan (Claude `TodoWrite`, Codex `update_plan`). */
export interface PlanItem {
  /** Stable id derived from the title, so an item keeps identity across snapshots. */
  id: string;
  title: string;
  status: PlanItemStatus;
}

/**
 * A snapshot of the agent's own task plan / todo list. The agent re-emits the
 * WHOLE list each time it updates a status, so every `plan.update` is a full
 * snapshot — the renderer coalesces consecutive snapshots of one run into a
 * single live-updating checklist rather than stacking them.
 */
export interface PlanUpdateEvent extends ConversationEventBase {
  kind: 'plan.update';
  items: readonly PlanItem[];
}

/**
 * Compact fallback for actionable structured runtime metadata that cannot be
 * attached to a work phase. No-action lifecycle frames never use this kind;
 * they remain trace-only.
 */
export interface RuntimeNoticeEvent extends ConversationEventBase {
  kind: 'runtime.notice';
  category: 'file-change' | 'runtime-error';
  label: string;
  detail: string;
  frameType: string;
  status?: string;
  files?: readonly string[];
}

export interface SupervisorWaitEvent extends ConversationEventBase {
  kind: 'supervisor.wait';
  /** `quiet` for ongoing silence, `resumed` after the agent talked again, `killed` on watchdog kill. */
  state: 'quiet' | 'resumed' | 'killed';
  quietSeconds: number;
  /** Configured silence budget when the source names it; absent for legacy watchdog lines. */
  budgetSeconds?: number;
  /** Last raw output line range before the wait window started. */
  lastOutputRange?: RawLineRange;
  /** Reason the watchdog gave when emitting the line. */
  reason?: string;
}

export interface OrchestratorDecisionEvent extends ConversationEventBase {
  kind: 'decision.orchestrator';
  /** `decision`, `reissue`, `heuristic`, `giveup`. */
  decisionType: string;
  reason: string;
  /** Short evidence snippet (a sentence or two). */
  evidence?: string;
  /** Action the orchestrator took next: `continue`, `reissue`, `escalate`, `complete`. */
  action?: string;
  /** Retry budget remaining for this lane / loop. */
  retryBudget?: { used: number; max: number };
  /** Token usage attributed to the decision call. */
  tokenUsage?: { inputTokens: number; outputTokens: number };
}

export interface AgentNeedsInputEvent extends ConversationEventBase {
  kind: 'agent.needsInput';
  question: string;
  loopIndex: number;
  loopLimit: number;
  /** `auto-orchestrator`, `human`, or null when no answer source resolved yet. */
  answerSource?: string | null;
  /** What happens next: `await-human`, `auto-answer`, `circuit-break`. */
  nextAction?: string;
}

export interface SystemCaptureFailEvent extends ConversationEventBase {
  kind: 'system.captureFail';
  cliType: string;
  sessionName?: string | null;
  /** Fallback action chosen ("rebuild from disk on next follow-up"). */
  fallback?: string;
}

export interface SystemParserWarningEvent extends ConversationEventBase {
  kind: 'system.parserWarning';
  /** What the parser was looking for (sentinel name, schema kind, etc.). */
  expectedKind: string;
  message: string;
  /** Key used to dedupe identical warnings within a single chat. */
  dedupeKey: string;
}

export interface SystemStatusEvent extends ConversationEventBase {
  kind: 'system.status';
  category: string;
  label: string;
  explanation: string;
  nextStep?: string;
}

/**
 * A syntactically valid CLI protocol frame whose kind is not in the captured
 * compatibility manifest. This is intentionally distinct from a generic
 * parser warning: hosts can alert on protocol drift without text matching.
 */
export interface SystemUnknownFrameEvent extends ConversationEventBase {
  kind: 'system.unknownFrame';
  /** Unknown top-level or nested frame kind (`item.completed/new_payload`). */
  frameKind: string;
  /** CLI protocol family that emitted the frame. */
  cli: string;
  /** Exact emitting CLI version, or `unknown` when legacy input omitted it. */
  cliVersion: string;
  /** Transport name supplied by the host (`jsonl`, `stream-json`, ...). */
  transport?: string;
  /** Stable host-facing summary; raw payload remains available through rawRange. */
  message: string;
}

export interface ArtifactImageEvent extends ConversationEventBase {
  kind: 'artifact.image';
  caption: string;
  /**
   * Renderable source for the image — a served URL or an inline `data:` URI
   * the host resolved from the artifact. When present the renderer shows the
   * actual image (click-to-enlarge); when absent it falls back to naming the
   * path, since the raw file paths below are not loadable from the browser.
   */
  url?: string | null;
  /** Scratch path the agent first emitted (Playwright temp, /tmp, etc.). */
  sourcePath: string;
  /** Durable copy under `results/` after the host curated it; null if not copied. */
  durablePath?: string | null;
  /** Tool that produced the image (`playwright`, `screenshot`, `agent`). */
  sourceTool?: string;
  /** Linked task id for cross-task referencing. */
  taskLink?: string;
}

export interface MetricTokenEvent extends ConversationEventBase {
  kind: 'metric.token';
  /** `run`, `task`, `project`, `orchestrator`, `supporting-agent`. */
  scope: string;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens?: number;
  /** Cost in USD when the host has model pricing; otherwise omit. */
  cost?: number;
  /** Window label (`five_hour`, `weekly`, `month-to-date`). */
  window?: string;
}

/**
 * Aggregate snapshot the v7 summary strip renders without re-parsing UI text.
 * The renderer should treat every field as optional: a host can populate the
 * subset it has cheap access to (e.g. tokens may be unknown when the token
 * summary call has not landed yet).
 *
 * The taxonomy here mirrors `docs/mockups/chat-window-next-gen/README.md` v7
 * summary strip - state/run, tokens, commits, changed files, screenshots,
 * retry/parser warnings, duration, latest result.
 */
export interface WorkbenchSummaryAggregate {
  /** Job lane / state ("3-progress", "4-auto-review", ...). */
  state?: string;
  /** Total runs and the latest run's outcome (`completed` / `failed` / ...). */
  runCount?: number;
  latestRunStatus?: string;
  latestRunIntent?: string;
  /** Total wall-clock duration across runs in seconds, when known. */
  totalDurationSeconds?: number;
  /** Aggregated token usage for the whole task. */
  totalInputTokens?: number;
  totalOutputTokens?: number;
  /** Number of distinct tool calls aggregated from `toolBurst` events. */
  toolCallCount?: number;
  /** Tool failures aggregated from `toolBurst` events. */
  toolFailureCount?: number;
  /** Number of commits attached to the task (or its runs). */
  commitCount?: number;
  /** Number of files changed across the attached commits. */
  filesChanged?: number;
  /** Number of screenshot artefacts. */
  screenshotCount?: number;
  /** Retry / parser / capture-fail warnings raised during the task. */
  retryWarningCount?: number;
  /** True when the watchdog killed at least one run. */
  watchdogKilled?: boolean;
  /** Latest result string (sentinel name + heuristic flag), when known. */
  latestResult?: string;
}

export interface WorkbenchSummaryEvent extends ConversationEventBase {
  kind: 'workbench.summary';
  /** Headline shown in the summary strip ("12 reads · 3 edits · tests passing"). */
  headline: string;
  /** Optional bullets the strip can expand into. */
  bullets?: readonly string[];
  /** Linked drill-down events the right pane can open. */
  drillDowns?: readonly TraceLink[];
  /** Typed aggregate so renderers don't need to scan the event list themselves. */
  aggregate?: WorkbenchSummaryAggregate;
}

export interface WorkbenchGitPreviewEvent extends ConversationEventBase {
  kind: 'workbench.gitPreview';
  /** Files touched within the run that anchors this preview. */
  files: readonly { status: string; path: string; added: number; removed: number }[];
  /** SHA range that the Git split should default to. */
  headShaBefore?: string | null;
  headShaAfter?: string | null;
}

export interface WorkbenchVisualPreviewEvent extends ConversationEventBase {
  kind: 'workbench.visualPreview';
  /** Image set the preview pane should show by default. */
  images: readonly { caption: string; path: string }[];
  /** Optional caption above the strip. */
  groupCaption?: string;
}

/**
 * Read-only debug aggregate that backs the Verbose Debug pane and the
 * status-bar Debug split. The renderer composes these counts into tabs
 * (Overview, Actors, Tools, Tokens, Trace) without re-walking the raw log.
 */
export interface WorkbenchDebugEvent extends ConversationEventBase {
  kind: 'workbench.debug';
  /** Per-actor message counts. */
  actorCounts: {
    user: number;
    taskAgent: number;
    orchestrator: number;
    supervisor: number;
    supportingAgent: number;
  };
  /** Per-family tool call counts plus failures. */
  toolDensity: {
    total: number;
    failures: number;
    families: Partial<Record<ToolFamily, number>>;
  };
  /** Counts of supervisor and parser-warning rows. */
  warningCounts: {
    supervisorAdvisories: number;
    parserWarnings: number;
    captureFails: number;
    schemaDrifts: number;
    needsInputLoops: number;
    watchdogQuiet: number;
    watchdogKills: number;
  };
  /** Token rollup mirroring `metric.token` events the host emitted. */
  tokenTotals: {
    inputTokens: number;
    outputTokens: number;
    reasoningTokens: number;
    cost?: number;
  };
  /** Number of runs in the timeline, plus the count that finished cleanly. */
  runStats: {
    runCount: number;
    completedCount: number;
    failedCount: number;
    cancelledCount: number;
  };
  /** Trace ranges exposed for the "Trace" tab. */
  traceLinks: readonly TraceLink[];
}

/**
 * A schema-drift row is raised when a structured Markdown / JSON report the
 * orchestrator expected (a meta-cycle report, summary template, etc.) cannot
 * be parsed cleanly. Renderers show a human-friendly "Report is unstructured"
 * row with a recovery link.
 */
export interface SystemSchemaDriftEvent extends ConversationEventBase {
  kind: 'system.schemaDrift';
  /** What the parser was expecting (`MetaCycleReport`, `summary-template`, ...). */
  expectedSchema: string;
  /** Short reason from the parser. */
  message: string;
  /** Suggested recovery action ("regenerate report", "open raw"). */
  recovery?: string;
  /** Trace link to the raw blob the parser tried to consume. */
  rawLink?: TraceLink;
}

/**
 * A `feedback.queued` row is the compact marker the user sees after typing
 * into the chat of a task that is no longer being actively worked
 * (`4-auto-review`, `5-human-review`, `5e-escalated`, `6-completed`,
 * `7-archive`). It does
 * not restart the task; it records what the composer decided to do with the
 * comment. The grammar is specified in
 * `docs/mockups/chat-window-next-gen/feedback-queued-from-chat.md`.
 *
 * `Ask` answered the comment read-only (no source mutation); `Defer` queued a
 * follow-up task; `Promote` re-opened the closed task into `3-progress`. The
 * row stays low-emphasis: raw queue routing metadata lives behind Trace, not
 * in the compact body.
 */
export interface FeedbackQueuedEvent extends ConversationEventBase {
  kind: 'feedback.queued';
  /** Which composer mode produced this row. */
  mode: 'ask' | 'defer' | 'promote';
  /** Lane the parent task was in when the user pressed Send. */
  parentLane: ParentLane;
  /**
   * Human-readable marker copy ("I'll get to this when there's bandwidth",
   * "answered inline · no code changes", "merged into follow-up #98"). Plain
   * English — not a sentinel the parser depends on.
   */
  label: string;
  /** For Defer/Promote, the slug of the follow-up (or re-opened) task. */
  followUpJobId?: string | null;
  /** For Ask, true once an inline answer landed. */
  answered?: boolean;
}

export interface TaskMarkerEvent extends ConversationEventBase {
  kind: 'taskMarker';
  /** `start`, `complete`, `review`, `archived`, `noop`, `blocked`, `needs-input`. */
  marker: string;
  jobId: string;
  /** Lane id (`3-progress`, `4-review`, ...). */
  lane?: string;
  title: string;
  /** Total run duration aggregated for the task, when finalised. */
  durationSeconds?: number;
  tokens?: { inputTokens: number; outputTokens: number };
  evidenceLinks?: readonly TraceLink[];
}

export interface RunMarkerEvent extends ConversationEventBase {
  kind: 'runMarker';
  /** `start`, `continue`, `recovery`, `restart`, `complete`, `failed`, `cancelled`. */
  marker: string;
  cli?: string | null;
  model?: string | null;
  /** Thinking level selected for this run, when the start marker names one. */
  thinkingLevel?: string | null;
  sessionId?: string | null;
  durationSeconds?: number | null;
  exitCode?: number | null;
  /** Aggregated token use for the run. */
  tokens?: { inputTokens: number; outputTokens: number };
  /** Trace range that scopes this run for the activity log. */
  traceRange?: RawLineRange;
}

export interface TraceLinkEvent extends ConversationEventBase {
  kind: 'traceLink';
  /** What the row is linking to: `raw-log`, `verbose-debug`, `run`, `screenshots`, `commits`. */
  target: string;
  label: string;
  /** Range or anchor the host should jump to. */
  link: TraceLink;
}

/** How risky the host rates a proposed action. Drives emphasis only. */
export type ApprovalRiskLevel = 'low' | 'medium' | 'high';

/** One field of a proposed action, shown as a label/value row. */
export interface ApprovalField {
  /** Stable key; `editedFields` of the decision is keyed by it. */
  id: string;
  label: string;
  value: string;
  /** False keeps the field read-only in Edit mode. Defaults to true. */
  editable?: boolean;
  /** Render the value as multi-line text (textarea in Edit mode). */
  multiline?: boolean;
}

export type ApprovalDecisionKind = 'approve' | 'reject';

/** The decision recorded for an approval block (host replay or local choice). */
export interface ApprovalDecision {
  decision: ApprovalDecisionKind;
  /** Changed field values by {@link ApprovalField.id}; only fields that differ. */
  editedFields?: Readonly<Record<string, string>>;
  /** ISO timestamp of the decision, when the host recorded one. */
  decidedAt?: string;
}

/**
 * A proposed action the user must confirm before the host runs it. The
 * renderer shows Approve, Edit and Reject, emits exactly one decision per
 * block and then renders the block read-only. A host replaying a transcript
 * sets {@link decision} so an already-decided block never asks again.
 */
export interface ApprovalRequestEvent extends ConversationEventBase {
  kind: 'approval.request';
  title: string;
  /** Short markdown summary of what will happen. */
  summary: string;
  fields: readonly ApprovalField[];
  risk: ApprovalRiskLevel;
  /** Present once decided; the block is read-only. */
  decision?: ApprovalDecision | null;
}

/** One answer button of a {@link QuestionOptionsEvent}. */
export interface QuestionOption {
  id: string;
  label: string;
  /** Optional one-line explanation under the label. */
  description?: string;
  /** Marks the recommended option; only the first recommended one counts. */
  recommended?: boolean;
}

/** The answer recorded for an option question. */
export interface QuestionAnswer {
  /** Chosen option, absent when the user answered with free text. */
  optionId?: string;
  /** Free-text answer, absent when an option was chosen. */
  text?: string;
  answeredAt?: string;
}

/**
 * A question the agent asks with 2 to 6 option buttons, one of which may be
 * recommended, plus an optional free-text answer. Supersedes the
 * display-only {@link AgentNeedsInputEvent} for hosts that can deliver the
 * answer; `agent.needsInput` stays for loop-guard transcripts.
 */
export interface QuestionOptionsEvent extends ConversationEventBase {
  kind: 'question.options';
  question: string;
  /** 2 to 6 options; the renderer shows at most {@link QUESTION_OPTIONS_MAX}. */
  options: readonly QuestionOption[];
  /** Offer a free-text answer next to the options. */
  allowFreeText?: boolean;
  /** Placeholder of the free-text field. */
  freeTextPlaceholder?: string;
  /** Present once answered; the block shows the choice read-only. */
  answer?: QuestionAnswer | null;
}

/**
 * One participant hands the conversation to another (0.8.0). Renders as a
 * full-width divider `@from handed over to @to: reason`; the optional
 * summary is collapsible under it.
 */
export interface ConversationHandoverEvent extends ConversationEventBase {
  kind: 'conversation.handover';
  from: ChatParticipant;
  to: ChatParticipant;
  /** Why the conversation moves on. Plain text. */
  reason: string;
  /** Optional markdown summary handed to the next participant. */
  summary?: string;
}

/** Live state of one answer in an {@link OpinionGroupEvent}. */
export type OpinionStatus = 'running' | 'done' | 'failed';

/** Stance of an opinion's verdict on the question. */
export type OpinionStance = 'yes' | 'no' | 'conditional';

/** The verdict line shown under an answer. */
export interface OpinionVerdict {
  /** The position in one short sentence. Plain text. */
  position: string;
  /** Option the verdict picks, when the question offered options. */
  optionId?: string;
  stance: OpinionStance;
}

/** One answer of an {@link OpinionGroupEvent}. */
export interface ConversationOpinion {
  author: ChatParticipant;
  /** Markdown answer; grows while {@link status} is `running`. */
  text: string;
  status: OpinionStatus;
  /** True when the author answered without seeing the first answer. */
  blind: boolean;
  verdict?: OpinionVerdict | null;
}

/** Whether the two verdicts agree. `pending` until both are in. */
export type OpinionOutcome = 'pending' | 'agree' | 'dissent';

/** The deciding member's answer, shown below the opinions. */
export interface OpinionDecision {
  author: ChatParticipant;
  /** Markdown text of the decision. */
  text: string;
}

/**
 * Two answers to one question side by side (0.9.0): a first answer and a
 * second opinion given blind, an outcome badge (`Agree`, `Dissent`,
 * `Pending`) and an optional decision by a third participant. A streaming
 * host re-emits the event with the same id and longer opinion texts; the
 * renderer updates both columns in place. The host decides the outcome; the
 * renderer does not compare verdicts.
 */
export interface OpinionGroupEvent extends ConversationEventBase {
  kind: 'opinion.group';
  /** The question both participants answered. Plain text. */
  question: string;
  /** The answers in order; the first answer comes first. */
  opinions: readonly ConversationOpinion[];
  outcome: OpinionOutcome;
  decision?: OpinionDecision | null;
}

/** Fewest options a {@link QuestionOptionsEvent} is meant to carry. */
export const QUESTION_OPTIONS_MIN = 2;
/** Most options a {@link QuestionOptionsEvent} renders; extra options are dropped. */
export const QUESTION_OPTIONS_MAX = 6;

/**
 * Options as the renderer shows them: at most {@link QUESTION_OPTIONS_MAX},
 * options with an empty id or a duplicate id dropped, and only the first
 * `recommended` flag kept.
 */
export function normalizeQuestionOptions(
  options: readonly QuestionOption[],
): readonly QuestionOption[] {
  const seen = new Set<string>();
  let recommendedSeen = false;
  const out: QuestionOption[] = [];
  for (const option of options) {
    if (out.length >= QUESTION_OPTIONS_MAX) break;
    if (!option.id || seen.has(option.id)) continue;
    seen.add(option.id);
    const recommended = !!option.recommended && !recommendedSeen;
    if (recommended) recommendedSeen = true;
    out.push({ ...option, recommended });
  }
  return out;
}

export type ConversationEvent =
  | MessageEvent
  | ApprovalRequestEvent
  | QuestionOptionsEvent
  | ConversationHandoverEvent
  | OpinionGroupEvent
  | ToolBurstEvent
  | WorkPhaseEvent
  | PlanUpdateEvent
  | RuntimeNoticeEvent
  | SupervisorWaitEvent
  | OrchestratorDecisionEvent
  | AgentNeedsInputEvent
  | SystemCaptureFailEvent
  | SystemParserWarningEvent
  | SystemStatusEvent
  | SystemUnknownFrameEvent
  | SystemSchemaDriftEvent
  | FeedbackQueuedEvent
  | ArtifactImageEvent
  | MetricTokenEvent
  | WorkbenchSummaryEvent
  | WorkbenchGitPreviewEvent
  | WorkbenchVisualPreviewEvent
  | WorkbenchDebugEvent
  | TaskMarkerEvent
  | RunMarkerEvent
  | TraceLinkEvent;

/** Stable list of all known kinds — used by tests to assert exhaustiveness. */
export const CONVERSATION_EVENT_KINDS: readonly ConversationEventKind[] = [
  'message.user',
  'message.taskAgent',
  'message.orchestrator',
  'message.supervisor',
  'message.supportingAgent',
  'toolBurst',
  'workPhase',
  'plan.update',
  'runtime.notice',
  'supervisor.wait',
  'decision.orchestrator',
  'agent.needsInput',
  'system.captureFail',
  'system.parserWarning',
  'system.status',
  'system.unknownFrame',
  'system.schemaDrift',
  'feedback.queued',
  'approval.request',
  'question.options',
  'conversation.handover',
  'opinion.group',
  'artifact.image',
  'metric.token',
  'workbench.summary',
  'workbench.gitPreview',
  'workbench.visualPreview',
  'workbench.debug',
  'taskMarker',
  'runMarker',
  'traceLink',
];
